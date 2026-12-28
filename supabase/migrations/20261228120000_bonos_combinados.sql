-- Bonos combinados: un bono de pago único que reparte sus sesiones por actividad («2 de Reformer y 2 de Yoga o Fuerza»).
-- Cada compra guarda una FOTO de sus bolsas (`suscripciones.bolsas`) con lo que le queda a cada una. Se hace al insertar
-- la suscripción, así que vale para todos los canales de venta sin tocar ninguno.
--
-- Con `bolsas` a NULL (todos los bonos y cuotas que existen) nada cambia: cada función conserva su camino de siempre.
-- Lo único propio del bono combinado es que la clase tiene que caer dentro de su caducidad; los demás bonos siguen
-- mirando solo el día de hoy.
--
-- Nace APAGADO (`studios.bonos_combinados_activo`), y solo lo enciende el servidor. Marcha atrás sin perder compras:
-- apagarlo y archivar esas tarifas; lo ya comprado se sigue pudiendo gastar y devolver.
-- ⚠️ ORDEN: se aplica ANTES de desplegar el código, que pide `suscripciones.bolsas` por su nombre.
set lock_timeout = '5s';

-- ── 1. Las bolsas: funciones puras ───────────────────────────────────────────

create function public.bolsas_total(p_bolsas jsonb, p_campo text default 'sesiones')
returns int language sql immutable set search_path to '' as $$
  select sum((g ->> p_campo)::int)::int from jsonb_array_elements(p_bolsas) as g;
$$;
comment on function public.bolsas_total(jsonb, text) is 'Suma de las sesiones compradas (o de las que quedan, con `restantes`) de todas las bolsas. NULL sin bolsas.';

-- Las bolsas recién compradas (llenas) o vaciadas, a partir de un reparto o de otras bolsas. Conserva el orden.
create function public.bolsas_desde(p_reparto jsonb, p_llenas boolean)
returns jsonb language sql immutable set search_path to '' as $$
  select jsonb_agg(jsonb_build_object(
           'id', g -> 'id', 'sesiones', g -> 'sesiones', 'tipos', g -> 'tipos',
           'restantes', case when p_llenas then g -> 'sesiones' else to_jsonb(0) end) order by n)
    from jsonb_array_elements(p_reparto) with ordinality as t(g, n);
$$;

create function public.bolsas_validas(p_bolsas jsonb)
returns boolean language plpgsql immutable set search_path to '' as $$
declare
  g jsonb;
begin
  if p_bolsas is null then return true; end if;
  if not public.reparto_sesiones_valido(p_bolsas) then return false; end if;
  for g in select * from jsonb_array_elements(p_bolsas) loop
    if coalesce(jsonb_typeof(g -> 'restantes'), '') <> 'number' or (g ->> 'restantes') !~ '^[0-9]{1,3}$'
       or (g ->> 'restantes')::int > (g ->> 'sesiones')::int then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

-- La bolsa que paga una actividad. Una actividad está en una bolsa como mucho, así que nunca hay que elegir.
create function public.bolsa_de_actividad(p_bolsas jsonb, p_tipo_clase_id text)
returns text language sql immutable set search_path to '' as $$
  select g ->> 'id' from jsonb_array_elements(p_bolsas) as g where (g -> 'tipos') ? p_tipo_clase_id limit 1;
$$;

-- ¿Se puede mover 1 sesión (−1 gastar, +1 devolver) en esa bolsa sin pasarse de 0 ni de lo comprado?
create function public.bolsa_admite(p_bolsas jsonb, p_bolsa_id text, p_delta int)
returns boolean language sql immutable set search_path to '' as $$
  select exists (
    select 1 from jsonb_array_elements(p_bolsas) as g
     where g ->> 'id' = p_bolsa_id
       and (g ->> 'restantes')::int + p_delta between 0 and (g ->> 'sesiones')::int);
$$;

create function public.bolsas_mover(p_bolsas jsonb, p_bolsa_id text, p_delta int)
returns jsonb language sql immutable set search_path to '' as $$
  select jsonb_agg(case when g ->> 'id' = p_bolsa_id
                        then jsonb_set(g, '{restantes}', to_jsonb((g ->> 'restantes')::int + p_delta)) else g end order by n)
    from jsonb_array_elements(p_bolsas) with ordinality as t(g, n);
$$;

-- Qué bolsas se movieron y cuánto, para el libro de movimientos: {"g1": -1}.
create function public.bolsas_movidas(p_antes jsonb, p_despues jsonb)
returns jsonb language sql immutable set search_path to '' as $$
  select jsonb_object_agg(d ->> 'id', (d ->> 'restantes')::int - coalesce((a ->> 'restantes')::int, 0))
    from jsonb_array_elements(p_despues) as d
    left join jsonb_array_elements(p_antes) as a on a ->> 'id' = d ->> 'id'
   where (d ->> 'restantes')::int <> coalesce((a ->> 'restantes')::int, 0);
$$;

-- ── 2. Columnas ──────────────────────────────────────────────────────────────

alter table public.studios add column if not exists bonos_combinados_activo boolean not null default false;
comment on column public.studios.bonos_combinados_activo is 'Puede crear bonos que reparten sesiones por actividad. Apagado de serie; solo lo cambia el servidor. Apagarlo no toca lo ya comprado.';

alter table public.suscripciones add column if not exists bolsas jsonb;
comment on column public.suscripciones.bolsas is 'Bono combinado: foto de lo comprado, [{id, sesiones, tipos[], restantes}]. `sesiones_restantes` es siempre la suma de `restantes`. NULL = bono o cuota sin bolsas. [] = compra terminada (importada) cuyo saldo no se sabe de qué actividad es: no puede volver a estar viva con él.';
alter table public.suscripciones add constraint suscripciones_bolsas_check check (
  bolsas is null
  or (bolsas = '[]' and estado not in ('ACTIVA', 'PAUSADA'))
  or (public.bolsas_validas(bolsas) and coalesce(sesiones_restantes, -1) = public.bolsas_total(bolsas, 'restantes')));

alter table public.reservas add column if not exists bono_grupo_id text;
comment on column public.reservas.bono_grupo_id is 'De qué bolsa del bono (`suscripciones.bolsas`) salió la sesión de esta reserva. La devolución vuelve a esa misma. `ciclo-anterior`: la pagó una compra que después se reactivó con otro ciclo, y ya no devuelve.';

-- El navegador las lee; escribirlas, solo las funciones de la base.
grant select (bonos_combinados_activo) on public.studios to authenticated;
grant select (bolsas) on public.suscripciones to authenticated;
grant select (bono_grupo_id) on public.reservas to authenticated;

-- El reparto por actividad deja de ser solo de la cuota mensual. En un bono, el total es la suma de sus bolsas y tiene
-- caducidad: `coalesce` porque un CHECK que da NULL deja pasar la fila.
alter table public.planes_tarifa drop constraint planes_tarifa_reparto_sesiones_check;
alter table public.planes_tarifa add constraint planes_tarifa_reparto_sesiones_check check (
  reparto_sesiones is null
  or (public.reparto_sesiones_valido(reparto_sesiones) and limite_semanal is null and limite_mensual is null
      and ((tipo = 'MENSUAL' and coalesce(periodicidad_meses::int, 1) = 1)
        or (tipo = 'BONO' and not coalesce(es_prueba, false) and not coalesce(plaza_fija_con_reparto, false)
            and coalesce(validez_dias, 0) > 0
            and coalesce(sesiones, 0) = public.bolsas_total(reparto_sesiones)))));

-- ── 3. La tarifa: con el interruptor encendido, y sin dejar tirado a quien ya compró ─────────────────────────────

create function public.planes_tarifa_bono_combinado_trg()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.tipo = 'BONO' and new.reparto_sesiones is not null
     and not coalesce((select st.bonos_combinados_activo from public.studios as st where st.id = new.studio_id), false) then
    if tg_op = 'INSERT' and coalesce(auth.role(), '') not in ('authenticated', 'anon') then
      -- Restaurar una copia: entra archivada. Un error aquí tiraría la restauración entera del estudio.
      new.activo := false;
      new.venta_interna := false;
    elsif tg_op = 'INSERT' or old.tipo <> 'BONO' or old.reparto_sesiones is distinct from new.reparto_sesiones
          or ((new.activo or new.venta_interna) and not (old.activo or old.venta_interna)) then
      raise exception 'BONOS_COMBINADOS_NO_ACTIVO';
    end if;
  end if;
  -- Entrar o salir de «bono combinado» cambiando el TIPO de una tarifa con gente dentro dejaría esas compras sin cobertura.
  if tg_op = 'UPDATE' and new.tipo <> old.tipo
     and ((old.tipo = 'BONO' and old.reparto_sesiones is not null) or (new.tipo = 'BONO' and new.reparto_sesiones is not null))
     and exists (select 1 from public.suscripciones as s
                  where s.plan_id = new.id and s.studio_id = new.studio_id and s.estado in ('ACTIVA', 'PAUSADA')) then
    raise exception 'TARIFA_CON_CLIENTES';
  end if;
  -- Ni con una renovación a medio cobrar o entregar, aunque esa compra ya haya terminado: un bono combinado no se renueva,
  -- así que se cobraría sin darle nada.
  if tg_op = 'UPDATE' and new.tipo = 'BONO' and new.reparto_sesiones is not null
     and (old.tipo <> 'BONO' or old.reparto_sesiones is null)
     and exists (select 1 from public.suscripciones as s
                   join public.recibos as r on r.suscripcion_id = s.id and r.studio_id = s.studio_id
                  where s.plan_id = new.id and s.studio_id = new.studio_id
                    and r.es_renovacion and r.tras_cancelar_cuota is null
                    and ((r.estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO', 'DEVUELTO') and r.importe_devuelto < r.importe)
                      -- Recién cobrada y aún sin decidir qué entregó: el cobro y la entrega son dos pasos. Por el día y no por
                      -- `cobrado_en`, que en SEPA, transferencia y conciliador se queda sin poner.
                      or (r.estado = 'COBRADO' and (r.entrega_pendiente_desde is not null
                        or (r.entrega_tipo is null and r.fecha_cobro >= public.hoy_estudio() - 1))))) then
    raise exception 'TARIFA_CON_CLIENTES';
  end if;
  return new;
end;
$$;
create trigger trg_planes_tarifa_bono_combinado before insert or update of tipo, reparto_sesiones, activo, venta_interna
  on public.planes_tarifa for each row execute function public.planes_tarifa_bono_combinado_trg();

-- ── 4. La compra: la foto se hace sola, y nadie mueve el total sin decir de qué bolsa ────────────────────────────

create function public.suscripciones_bolsas_trg()
returns trigger language plpgsql set search_path to '' as $$
declare
  v_reparto jsonb;
  v_validez int;
  -- `current_user` y no el JWT: dentro de una función SECURITY DEFINER llamada por el personal, quien escribe es la base.
  v_navegador boolean := current_user in ('authenticated', 'anon');
  v_otra_foto boolean;
begin
  if tg_op = 'INSERT' then
    if v_navegador then new.bolsas := null; end if;
    -- Restaurar una copia trae las suyas: valen tal cual (el CHECK las valida).
    if new.bolsas is not null then return new; end if;
    select p.reparto_sesiones, p.validez_dias into v_reparto, v_validez
      from public.planes_tarifa as p
     where p.id = new.plan_id and p.studio_id = new.studio_id and p.tipo = 'BONO' and p.reparto_sesiones is not null;
    if v_reparto is null then return new; end if;
    -- Restaurar una copia vuelve a insertar lo que ya está (y no lo cambia).
    if exists (select 1 from public.suscripciones as s where s.id = new.id) then return new; end if;
    -- A una compra terminada no se le inventa el saldo: si no consta entero o a cero, se queda la cifra que trae y se
    -- marca que no se sabe de qué actividad es.
    if new.estado not in ('ACTIVA', 'PAUSADA') and coalesce(new.sesiones_restantes, -1) not in (0, public.bolsas_total(v_reparto)) then
      new.bolsas := '[]';
      return new;
    end if;
    if coalesce(new.sesiones_restantes, public.bolsas_total(v_reparto)) = public.bolsas_total(v_reparto) then
      new.bolsas := public.bolsas_desde(v_reparto, true);
    elsif new.sesiones_restantes = 0 then
      new.bolsas := public.bolsas_desde(v_reparto, false);
    else
      -- «Le quedan 3 de 4»: no se puede saber de cuál. Se rechaza en vez de inventarlo.
      raise exception 'BONO_COMBINADO_SALDO_PARCIAL';
    end if;
    new.sesiones_restantes := public.bolsas_total(new.bolsas, 'restantes');
    -- Sin fecha de fin sería un bono que no caduca nunca.
    new.fecha_fin := coalesce(new.fecha_fin, coalesce(new.fecha_inicio, public.hoy_estudio()) + v_validez);
    return new;
  end if;

  if v_navegador then new.bolsas := old.bolsas; end if;
  if old.bolsas is null and new.bolsas is null then return new; end if;
  -- Reactivar una cancelada empieza un ciclo nuevo: foto nueva, la de la tarifa de hoy, entera (si ya no reparte, sin
  -- bolsas y con las sesiones que da). Se reconoce por las bolsas o por la fecha: las de antes podían estar igual de llenas.
  if old.estado in ('CANCELADA', 'EXPIRADA') and new.estado = 'ACTIVA' then
    v_otra_foto := new.bolsas is distinct from old.bolsas or new.fecha_inicio is distinct from old.fecha_inicio;
    if v_otra_foto and not exists (select 1 from public.planes_tarifa as p
                    where p.id = new.plan_id and p.studio_id = new.studio_id
                      and new.bolsas is not distinct from case when p.tipo = 'BONO' then public.bolsas_desde(p.reparto_sesiones, true) end
                      and new.sesiones_restantes is not distinct from case when p.tipo <> 'MENSUAL' then p.sesiones end) then
      raise exception 'BONO_COMBINADO_FOTO_FIJA';
    end if;
    -- Cancelar lo que se reservó con la compra anterior no le suma a esta, sea de bolsas o normal: se marca, y ninguna
    -- admite esa marca. Con las bolsas llenas tampoco queda nada suyo por devolver.
    if v_otra_foto or coalesce(new.bolsas = public.bolsas_desde(new.bolsas, true), false) then
      update public.reservas as r set bono_grupo_id = 'ciclo-anterior'
       where r.bono_suscripcion_id = new.id and r.studio_id = new.studio_id and r.bono_devuelto_en is null;
    end if;
    if v_otra_foto then return new; end if;
  end if;
  if new.plan_id is distinct from old.plan_id then
    raise exception 'BONO_COMBINADO_NO_CAMBIA_DE_TARIFA';
  end if;
  -- Un saldo que no se sabe de qué actividad es no vuelve a estar vivo (valdría para todas), y su marca ni se pone ni se quita.
  if (old.bolsas is null) <> (new.bolsas is null) then raise exception 'BONO_COMBINADO_FOTO_FIJA'; end if;
  if '[]' in (old.bolsas, new.bolsas) then
    if new.bolsas <> old.bolsas then raise exception 'BONO_COMBINADO_FOTO_FIJA'; end if;
    if new.estado in ('ACTIVA', 'PAUSADA') then raise exception 'BONO_COMBINADO_SALDO_PARCIAL'; end if;
    return new;
  end if;
  if public.bolsas_desde(new.bolsas, false) is distinct from public.bolsas_desde(old.bolsas, false) then
    raise exception 'BONO_COMBINADO_FOTO_FIJA';
  end if;
  if new.bolsas is not distinct from old.bolsas and new.sesiones_restantes is distinct from old.sesiones_restantes then
    -- Un total suelto solo es inequívoco en los extremos: nada (reembolso, baja) o todo.
    if new.sesiones_restantes = 0 then
      new.bolsas := public.bolsas_desde(old.bolsas, false);
    elsif new.sesiones_restantes = public.bolsas_total(old.bolsas) then
      new.bolsas := public.bolsas_desde(old.bolsas, true);
    else
      raise exception 'BONO_COMBINADO_SIN_BOLSA';
    end if;
  end if;
  return new;
end;
$$;
create trigger trg_suscripciones_bolsas before insert or update of sesiones_restantes, bolsas, plan_id, estado
  on public.suscripciones for each row execute function public.suscripciones_bolsas_trg();

create function public.reservas_bolsa_solo_servidor_trg()
returns trigger language plpgsql set search_path to '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.bono_grupo_id := case when tg_op = 'UPDATE' then old.bono_grupo_id end;
  end if;
  return new;
end;
$$;
create trigger trg_reservas_bolsa_solo_servidor before insert or update of bono_grupo_id
  on public.reservas for each row execute function public.reservas_bolsa_solo_servidor_trg();

-- ── 5. ¿Qué bono paga esta clase? ────────────────────────────────────────────

-- La única regla de cobertura y vigencia. Sin bolsas, la de siempre: la cobertura de la tarifa y el día de HOY. Con
-- bolsas: la que lleva esa actividad tiene que tener saldo, y el bono seguir vivo el día de LA CLASE.
create function public.bono_paga_clase(
  p_bolsas jsonb, p_plan_id text, p_fecha_fin date, p_tipo_clase_id text, p_hoy date, p_dia_clase date)
returns boolean language sql stable set search_path to 'public', 'pg_temp' as $$
  select case when p_bolsas is null
    then public.plan_cubre_tipo_clase(p_plan_id, p_tipo_clase_id) and (p_fecha_fin is null or p_fecha_fin >= p_hoy)
    else coalesce(p_fecha_fin >= greatest(p_hoy, p_dia_clase), true)
         and public.bolsa_admite(p_bolsas, public.bolsa_de_actividad(p_bolsas, p_tipo_clase_id), -1)
  end;
$$;

-- Las tres ganan un parámetro opcional, el día de la clase. Se borran y se crean (con `create or replace` quedarían dos
-- versiones y la llamada de tres argumentos sería ambigua), y se repiten sus permisos.
drop function public.elegir_bono_consumible(text, text, text, date);
create function public.elegir_bono_consumible(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_hoy date default public.hoy_estudio(), p_dia_clase date default null)
returns text language sql stable set search_path to 'public', 'pg_temp' as $$
  select case
    -- La mensual gana, y solo ante una clase concreta: sin saber de qué clase
    -- se habla no se afirma que la cuota la cubra (sería regalar la clase).
    when p_tipo_clase_id is not null and exists (
      select 1
        from public.suscripciones as s
        join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
       where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
         and p.tipo = 'MENSUAL'
         and (s.fecha_fin is null or s.fecha_fin >= p_hoy)
         and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
    ) then null
    else (
      select s.id
        from public.suscripciones as s
        join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
       where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
         and s.sesiones_restantes is not null and s.sesiones_restantes > 0
         and p.tipo in ('BONO', 'PUNTUAL')
         and public.bono_paga_clase(s.bolsas, p.id, s.fecha_fin, p_tipo_clase_id, p_hoy, p_dia_clase)
       -- Primero el bono ACOTADO a tipos de clase (el más específico), después el general; a
       -- igualdad, el que caduca antes; a igualdad, el id (determinista).
       order by case when s.bolsas is not null or exists (
                  select 1 from public.plan_tipos_clase as ptc
                   where ptc.plan_id = p.id and ptc.studio_id = s.studio_id
                ) then 0 else 1 end,
                coalesce(s.fecha_fin, '9999-12-31'::date),
                s.id collate "C"
       limit 1
    )
  end;
$$;

drop function public.bono_de_respaldo(text, text, text);
create function public.bono_de_respaldo(p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_dia_clase date default null)
returns text language sql stable set search_path to 'public', 'pg_temp' as $$
  select s.id
    from public.suscripciones as s
    join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
   where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
     and p_tipo_clase_id is not null
     and s.sesiones_restantes is not null and s.sesiones_restantes > 0
     and p.tipo in ('BONO', 'PUNTUAL')
     and public.bono_paga_clase(s.bolsas, p.id, s.fecha_fin, p_tipo_clase_id, public.hoy_estudio(), p_dia_clase)
   order by case when s.bolsas is not null or exists (
              select 1 from public.plan_tipos_clase as ptc where ptc.plan_id = p.id and ptc.studio_id = s.studio_id
            ) then 0 else 1 end,
            coalesce(s.fecha_fin, '9999-12-31'::date),
            s.id collate "C"
   limit 1;
$$;

drop function public.socio_tiene_entitlement_activo(text, text, text, date);
create function public.socio_tiene_entitlement_activo(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_hoy date default public.hoy_estudio(), p_dia_clase date default null)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  return exists (
    select 1
    from suscripciones s
    join planes_tarifa p on p.id = s.plan_id
    where s.studio_id = p_studio_id
      and s.socio_id = p_socio_id
      and s.estado = 'ACTIVA'
      and (
        (p.tipo = 'MENSUAL' and (s.fecha_fin is null or s.fecha_fin >= p_hoy) and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id))
        or (p.tipo in ('BONO', 'PUNTUAL') and coalesce(s.sesiones_restantes, 0) > 0
            and case
              -- Sin una clase delante se responde por el bono entero: le queda algo y no ha caducado.
              when s.bolsas is not null and p_tipo_clase_id is null and p_dia_clase is null then coalesce(s.fecha_fin >= p_hoy, true)
              else public.bono_paga_clase(s.bolsas, p.id, s.fecha_fin, p_tipo_clase_id, p_hoy, p_dia_clase)
            end)
      )
  );
end;
$$;

-- ── 6. Las funciones que reservan, gastan y devuelven ────────────────────────
-- Se parchean sus definiciones VIVAS (no se copian: se perdería lo que otra migración cambie). Cada texto tiene que estar
-- exactamente las veces esperadas; si no, falla y no se aplica nada.
do $mig$
declare
  v record;
  v_def text;
  v_n int;
  c_dia constant text := '(v_inicio at time zone ''Europe/Madrid'')::date';
begin
  for v in
    select * from (values
      -- El día de la clase, a quien elige bono. Con un bono sin bolsas ese dato no se usa.
      (101, 'public.evaluar_reserva(text,text,text,jsonb)', 'public\.bono_de_respaldo\(([^()]*)\)', 'public.bono_de_respaldo(\1, ' || c_dia || ')', 6),
      (102, 'public.evaluar_reserva(text,text,text,jsonb)', 'public\.elegir_bono_consumible\(([^()]*)\)', 'public.elegir_bono_consumible(\1, p_dia_clase => ' || c_dia || ')', 1),
      (103, 'public.evaluar_reserva(text,text,text,jsonb)', 'public\.socio_tiene_entitlement_activo\(([^()]*), public\.hoy_estudio\(\)\)', 'public.socio_tiene_entitlement_activo(\1, public.hoy_estudio(), ' || c_dia || ')', 1),
      (111, 'public.resolver_reserva_pendiente(text,text,boolean)', 'public\.bono_de_respaldo\(([^()]*)\)', 'public.bono_de_respaldo(\1, ' || c_dia || ')', 3),
      (112, 'public.resolver_reserva_pendiente(text,text,boolean)', 'public\.elegir_bono_consumible\(([^()]*)\)', 'public.elegir_bono_consumible(\1, p_dia_clase => ' || c_dia || ')', 1),
      (113, 'public.resolver_reserva_pendiente(text,text,boolean)', 'public\.socio_tiene_entitlement_activo\(([^()]*), public\.hoy_estudio\(\)\)', 'public.socio_tiene_entitlement_activo(\1, public.hoy_estudio(), ' || c_dia || ')', 1),
      (121, 'public.promocionar_siguiente_espera(text,text,integer)', 'public\.bono_de_respaldo\(([^()]*)\)', 'public.bono_de_respaldo(\1, ' || c_dia || ')', 4),
      (122, 'public.promocionar_siguiente_espera(text,text,integer)', 'public\.elegir_bono_consumible\(([^()]*)\)', 'public.elegir_bono_consumible(\1, p_dia_clase => ' || c_dia || ')', 1),
      (123, 'public.promocionar_siguiente_espera(text,text,integer)', 'public\.socio_tiene_entitlement_activo\(([^()]*), public\.hoy_estudio\(\)\)', 'public.socio_tiene_entitlement_activo(\1, public.hoy_estudio(), ' || c_dia || ')', 1),
      (131, 'public.aceptar_oferta_lista_espera(text,text,text)', 'public\.bono_de_respaldo\(([^()]*)\)', 'public.bono_de_respaldo(\1, ' || c_dia || ')', 3),
      (132, 'public.aceptar_oferta_lista_espera(text,text,text)', 'public\.elegir_bono_consumible\(([^()]*)\)', 'public.elegir_bono_consumible(\1, p_dia_clase => ' || c_dia || ')', 1),
      (133, 'public.aceptar_oferta_lista_espera(text,text,text)', 'public\.socio_tiene_entitlement_activo\(([^()]*), public\.hoy_estudio\(\)\)', 'public.socio_tiene_entitlement_activo(\1, public.hoy_estudio(), ' || c_dia || ')', 1),
      (141, 'public.calcular_excede_limite_semanal(text,text,text,timestamptz)', 'public\.bono_de_respaldo\(([^()]*)\)', 'public.bono_de_respaldo(\1, (p_inicio at time zone ''Europe/Madrid'')::date)', 1),
      (151, 'public.reservar_plaza(text,text,text,text,boolean,boolean,text,boolean,boolean,text,text)', 'public\.elegir_bono_consumible\(([^()]*)\)',
        'public.elegir_bono_consumible(\1, p_dia_clase => (select (ss.inicio at time zone ''Europe/Madrid'')::date from public.sesiones as ss where ss.id = p_sesion_id))', 1),

      -- Un bono con reparto NO es una cuota repartida: ni cuenta para el aforo de clases fijas ni tiene periodo mensual.
      (201, 'public.vincular_cuota_reparto()', 'public\.bono_de_respaldo\(([^()]*)\)', 'public.bono_de_respaldo(\1, ' || c_dia || ')', 1),
      (202, 'public.vincular_cuota_reparto()', 'and p\.reparto_sesiones is not null(\s+\) then)', 'and p.tipo = ''MENSUAL'' and p.reparto_sesiones is not null\1', 1),
      (203, 'public.capacidad_sesiones(text,date,date)', '(and s\.fecha_fin is not null)(\s+and exists \(select 1 from jsonb_array_elements\(p\.reparto_sesiones\))', '\1 and p.tipo = ''MENSUAL''\2', 1),
      (204, 'public.conservar_periodo_de_cuota()', 'and p\.reparto_sesiones is not null', 'and p.tipo = ''MENSUAL'' and p.reparto_sesiones is not null', 1),

      -- Gastar: de la bolsa de esa actividad. Si quien llama nombra un bono combinado que no paga esa clase, no hay plaza
      -- (`TE002`: los rechazos corrientes se tragan aguas arriba y la clase quedaría confirmada sin descontar).
      (301, 'public.consumir_bono_interno(text,text,text)', 'v_cuota text;\nbegin', E'v_cuota text;\n  v_bolsas jsonb;\n  v_bolsa text;\n  v_fin_bono date;\nbegin', 1),
      (302, 'public.consumir_bono_interno(text,text,text)', 'select s\.plan_id, s\.socio_id into v_plan_id, v_sus_socio_id', 'select s.plan_id, s.socio_id, s.bolsas, s.fecha_fin into v_plan_id, v_sus_socio_id, v_bolsas, v_fin_bono', 1),
      (303, 'public.consumir_bono_interno(text,text,text)', 'if v_acotado and v_tipo_clase_id is not null and not exists \(',
        E'if v_bolsas is not null then\n    v_bolsa := public.bolsa_de_actividad(v_bolsas, v_tipo_clase_id);\n    if v_bolsa is null or v_fin_bono < (select (ss.inicio at time zone ''Europe/Madrid'')::date from public.sesiones as ss where ss.id = v_sesion_id) then\n      raise exception ''SIN_ENTITLEMENT'' using errcode = ''TE002'';\n    end if;\n  elsif v_acotado and v_tipo_clase_id is not null and not exists (', 1),
      (304, 'public.consumir_bono_interno(text,text,text)', '(set sesiones_restantes = s\.sesiones_restantes - 1)(\s+where s\.id = p_suscripcion_id\s+and s\.studio_id = p_studio_id\s+and s\.sesiones_restantes > 0)',
        E'\\1,\n         bolsas = public.bolsas_mover(s.bolsas, v_bolsa, -1)\\2\n     and (s.bolsas is null or public.bolsa_admite(s.bolsas, v_bolsa, -1))', 1),
      (305, 'public.consumir_bono_interno(text,text,text)', '(set bono_suscripcion_id = p_suscripcion_id,)', E'\\1\n         bono_grupo_id = v_bolsa,', 1),
      (306, 'public.consumir_bono_interno(text,text,text)', 'if v_saldo is null then',
        E'if v_saldo is null then\n    if v_bolsas is not null then\n      raise exception ''SIN_ENTITLEMENT'' using errcode = ''TE002'';\n    end if;', 1),

      (311, 'public.pagar_con_bono_de_respaldo()', 'v_saldo int;\nbegin', E'v_saldo int;\n  v_bolsa text;\nbegin', 1),
      (312, 'public.pagar_con_bono_de_respaldo()', 'and public\.plan_cubre_tipo_clase\(p\.id, v_tipo\);',
        'and case when s.bolsas is null then public.plan_cubre_tipo_clase(p.id, v_tipo)' || E'\n          ' || 'else public.bono_paga_clase(s.bolsas, p.id, s.fecha_fin, v_tipo, public.hoy_estudio(), ' || c_dia || ') end;', 1),
      (313, 'public.pagar_con_bono_de_respaldo()', 'public\.bono_de_respaldo\(([^()]*)\)', 'public.bono_de_respaldo(\1, ' || c_dia || ')', 1),
      (314, 'public.pagar_con_bono_de_respaldo()', '(set sesiones_restantes = s\.sesiones_restantes - 1)(\s+where s\.id = v_bono and s\.studio_id = new\.studio_id and s\.sesiones_restantes > 0)(\s+returning s\.sesiones_restantes into v_saldo;)',
        E'\\1,\n         bolsas = public.bolsas_mover(s.bolsas, public.bolsa_de_actividad(s.bolsas, v_tipo), -1)\\2\n     and (s.bolsas is null or public.bolsa_admite(s.bolsas, public.bolsa_de_actividad(s.bolsas, v_tipo), -1))\n  returning s.sesiones_restantes, public.bolsa_de_actividad(s.bolsas, v_tipo) into v_saldo, v_bolsa;', 1),
      (315, 'public.pagar_con_bono_de_respaldo()', '(new\.bono_suscripcion_id := v_bono;)', E'\\1\n  new.bono_grupo_id := v_bolsa;', 1),

      -- Devolver: a la bolsa de la que salió, con el tope de lo COMPRADO (no el de la tarifa de hoy).
      (321, 'public.devolver_sesion_bono_por_reserva(text,text)', 'v_suscripcion_id text;', E'v_suscripcion_id text;\n  v_bolsa text;', 1),
      (322, 'public.devolver_sesion_bono_por_reserva(text,text)', 'returning r\.bono_suscripcion_id into v_suscripcion_id;', 'returning r.bono_suscripcion_id, r.bono_grupo_id into v_suscripcion_id, v_bolsa;', 1),
      (323, 'public.devolver_sesion_bono_por_reserva(text,text)', 'set sesiones_restantes = s\.sesiones_restantes \+ 1', E'set sesiones_restantes = s.sesiones_restantes + 1,\n         bolsas = public.bolsas_mover(s.bolsas, v_bolsa, 1)', 1),
      (324, 'public.devolver_sesion_bono_por_reserva(text,text)', 'and \(p\.sesiones is null or s\.sesiones_restantes < p\.sesiones\)',
        'and case when s.bolsas is null then v_bolsa is null and (p.sesiones is null or s.sesiones_restantes < p.sesiones) else public.bolsa_admite(s.bolsas, v_bolsa, 1) end', 1),
      -- Estas dos no saben de qué reserva (o de qué bolsa) viene la sesión: a un bono combinado no le suman nada.
      (331, 'public.devolver_sesion_bono(text,text)', 'and \(p\.sesiones is null or s\.sesiones_restantes < p\.sesiones\)', E'and s.bolsas is null\n     and (p.sesiones is null or s.sesiones_restantes < p.sesiones)', 1),
      (332, 'public.devolver_sesion_bono_legado_por_reserva(text,text,text)', 'and \(p\.sesiones is null or s\.sesiones_restantes < p\.sesiones\)', E'and s.bolsas is null\n     and (p.sesiones is null or s.sesiones_restantes < p.sesiones)', 1),

      -- No se renueva: es una compra única con su caducidad. Tampoco una terminada que no tiene bolsas (importada, o de antes
      -- de que la tarifa repartiera): volvería con sesiones que valen para todo.
      (341, 'public.renovar_bono_idempotente(text,text,integer)', 'if v_suscripcion_id is null then return null; end if;',
        E'if v_suscripcion_id is null then return null; end if;\n  if exists (select 1 from suscripciones as s left join planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id\n              where s.id = v_suscripcion_id and s.studio_id = p_studio_id\n                and (s.bolsas is not null or (p.tipo = ''BONO'' and p.reparto_sesiones is not null))) then\n    return null;\n  end if;', 1),
      -- Reactivar con ciclo nuevo es como comprarlo hoy: foto nueva de la tarifa.
      (342, 'public.reactivar_suscripcion(text,text,date,jsonb,text,boolean,boolean,numeric,jsonb)', '(sesiones_restantes = v_sesiones,)',
        E'\\1\n         bolsas = case when not v_ciclo_nuevo then bolsas\n                       when v_plan.tipo = ''BONO'' then public.bolsas_desde(v_plan.reparto_sesiones, true) end,', 1),
      -- Lo que le queda y no se sabe de qué actividad es no se recupera reactivando; sin nada vigente, es un ciclo nuevo.
      (345, 'public.reactivar_suscripcion(text,text,date,jsonb,text,boolean,boolean,numeric,jsonb)', 'and coalesce\(v_sus\.sesiones_restantes, 0\) > 0 end;',
        E'and coalesce(v_sus.sesiones_restantes, 0) > 0 end;\n  if v_vigente and v_sus.bolsas = ''[]''::jsonb then\n    raise exception ''BONO_COMBINADO_SALDO_PARCIAL'' using errcode = ''P0001'';\n  end if;', 1),
      -- «Sin empezar» se mide contra lo que se compró.
      (343, 'public.devolver_venta_pos(text,text,text,jsonb,text,text,uuid,text,boolean)', 'SELECT s\.sesiones_restantes, pt\.sesiones(\s+INTO v_sesiones, v_sesiones_plan)', 'SELECT s.sesiones_restantes, COALESCE(public.bolsas_total(s.bolsas), pt.sesiones)\1', 1),
      (344, 'public.revertir_compra_de_clase(text,text)', 'select s\.sesiones_restantes, s\.estado, p\.sesiones into', 'select s.sesiones_restantes, s.estado, coalesce(public.bolsas_total(s.bolsas), p.sesiones) into', 1),

      -- El libro de movimientos dice qué bolsa se movió.
      (351, 'public.ledger_suscripcion_saldo()', '(coalesce\(v_ctx - ''tipo'' - ''reserva_id'' - ''recibo_id'' - ''actor_tipo'' - ''actor_id'' - ''motivo'', ''\{\}''::jsonb\))\);',
        E'\\1\n         || case when new.bolsas is null then ''{}''::jsonb\n                 else jsonb_strip_nulls(jsonb_build_object(''bolsas'', public.bolsas_movidas(case when tg_op = ''UPDATE'' then old.bolsas end, new.bolsas))) end);', 1)
    ) as t(orden, firma, patron, nuevo, veces)
    order by orden
  loop
    v_def := pg_get_functiondef(v.firma::regprocedure);
    select count(*) into v_n from regexp_matches(v_def, v.patron, 'g');
    if v_n <> v.veces then
      raise exception 'bonos combinados, parche %: % no es la esperada (% veces, se esperaban %)', v.orden, v.firma, v_n, v.veces;
    end if;
    execute regexp_replace(v_def, v.patron, v.nuevo, 'g');
  end loop;
end
$mig$;

-- ── 7. Permisos ──────────────────────────────────────────────────────────────

-- Las usan el CHECK y el trigger cuando escribe el panel.
revoke all on function public.bolsas_total(jsonb, text), public.bolsas_desde(jsonb, boolean), public.bolsas_validas(jsonb)
  from public, anon, authenticated;
grant execute on function public.bolsas_total(jsonb, text), public.bolsas_desde(jsonb, boolean), public.bolsas_validas(jsonb)
  to authenticated, service_role;
revoke all on function public.bolsa_de_actividad(jsonb, text), public.bolsa_admite(jsonb, text, int),
  public.bolsas_mover(jsonb, text, int), public.bolsas_movidas(jsonb, jsonb),
  public.bono_paga_clase(jsonb, text, date, text, date, date),
  public.elegir_bono_consumible(text, text, text, date, date), public.bono_de_respaldo(text, text, text, date),
  public.socio_tiene_entitlement_activo(text, text, text, date, date),
  public.planes_tarifa_bono_combinado_trg(), public.suscripciones_bolsas_trg(), public.reservas_bolsa_solo_servidor_trg()
  from public, anon, authenticated;
grant execute on function public.bolsa_de_actividad(jsonb, text), public.bolsa_admite(jsonb, text, int),
  public.bolsas_mover(jsonb, text, int), public.bolsas_movidas(jsonb, jsonb),
  public.bono_paga_clase(jsonb, text, date, text, date, date),
  public.elegir_bono_consumible(text, text, text, date, date), public.bono_de_respaldo(text, text, text, date),
  public.socio_tiene_entitlement_activo(text, text, text, date, date)
  to service_role;

do $verificacion$
declare
  f text;
begin
  foreach f in array array[
    'public.elegir_bono_consumible(text,text,text,date,date)', 'public.bono_de_respaldo(text,text,text,date)',
    'public.socio_tiene_entitlement_activo(text,text,text,date,date)', 'public.bono_paga_clase(jsonb,text,date,text,date,date)',
    'public.bolsas_mover(jsonb,text,integer)'] loop
    if has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute')
       or not has_function_privilege('service_role', f, 'execute') then
      raise exception 'permisos inesperados en %', f;
    end if;
  end loop;
  if (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
       and proname in ('elegir_bono_consumible', 'bono_de_respaldo', 'socio_tiene_entitlement_activo')) <> 3 then
    raise exception 'queda una versión antigua de las funciones que eligen bono';
  end if;
  if has_column_privilege('authenticated', 'public.studios', 'bonos_combinados_activo', 'UPDATE') then
    raise exception 'el interruptor de bonos combinados no puede encenderlo el panel';
  end if;
end
$verificacion$;
