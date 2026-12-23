-- El tope de una cuota (mensual, semanal, por actividad) limita ESA cuota, no un bono comprado aparte.
-- Y una cuota con baja programada solo paga clases hasta su último día, mirado con la fecha de la CLASE.
--
-- El bono de respaldo se descuenta en un trigger de `reservas`, dentro de la misma transacción que confirma la plaza:
-- así todos los caminos (reserva, aprobación, lista de espera) quedan cubiertos y no hay plaza sin cobrar.
-- Los límites del estudio (aforo, máximo por día, pausa, impago, autorización) no cambian.

set lock_timeout = '5s';

-- El bono con saldo que cubre la clase. Mismo orden que `elegir_bono_consumible`, sin ceder ante la cuota.
create or replace function public.bono_de_respaldo(p_studio_id text, p_socio_id text, p_tipo_clase_id text)
returns text
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select s.id
    from public.suscripciones as s
    join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
   where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
     and p_tipo_clase_id is not null
     and s.sesiones_restantes is not null and s.sesiones_restantes > 0
     and p.tipo in ('BONO', 'PUNTUAL')
     and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
     and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
   order by case when exists (
              select 1 from public.plan_tipos_clase as ptc where ptc.plan_id = p.id and ptc.studio_id = s.studio_id
            ) then 0 else 1 end,
            coalesce(s.fecha_fin, '9999-12-31'::date),
            s.id collate "C"
   limit 1;
$function$;

-- Hay cuotas que cubren la actividad, pero todas tienen la baja programada antes del día de la clase.
create or replace function public.cuota_de_baja_ese_dia(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_inicio timestamptz)
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(bool_and(coalesce(s.baja_al_vencer, false) and s.fecha_fin < (p_inicio at time zone 'Europe/Madrid')::date), false)
    from public.suscripciones as s
    join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
   where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
     and p.tipo = 'MENSUAL'
     and p_tipo_clase_id is not null
     and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
     and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id);
$function$;

-- Hay una cuota que cubre la actividad y no puede pagar ESTA clase.
create or replace function public.cuota_no_puede_pagar(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_inicio timestamptz)
returns boolean
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_total boolean;
  v_tipo boolean;
begin
  if not exists (
    select 1 from public.suscripciones as s
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
     where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
       and p.tipo = 'MENSUAL'
       and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
       and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
  ) then
    return false;
  end if;
  if public.cuota_de_baja_ese_dia(p_studio_id, p_socio_id, p_tipo_clase_id, p_inicio)
     or public.calcular_excede_limite_mensual(p_studio_id, p_socio_id, p_tipo_clase_id, p_inicio) then
    return true;
  end if;
  select ce.excede_total, ce.excede_tipo into v_total, v_tipo
    from public.calcular_excede_limite_semanal(p_studio_id, p_socio_id, p_tipo_clase_id, p_inicio) as ce;
  return coalesce(v_total, false) or coalesce(v_tipo, false);
end;
$function$;

revoke all on function public.bono_de_respaldo(text, text, text) from public, anon, authenticated;
revoke all on function public.cuota_de_baja_ese_dia(text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.cuota_no_puede_pagar(text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.bono_de_respaldo(text, text, text) to service_role;
grant execute on function public.cuota_de_baja_ese_dia(text, text, text, timestamptz) to service_role;
grant execute on function public.cuota_no_puede_pagar(text, text, text, timestamptz) to service_role;

create or replace function public.pagar_con_bono_de_respaldo()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_tipo text;
  v_inicio timestamptz;
  v_bono text;
  v_saldo int;
begin
  -- `bono_consumo_rastreado = false` son las plazas fijas y el importador: no se les cobra aquí.
  if new.estado not in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or new.socio_id is null
     or new.bono_consumo_rastreado is not true or new.bono_decidido_en is not null
     or new.bono_suscripcion_id is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') then
    return new;
  end if;
  -- Un `on conflict do nothing` (restaurar una copia) pasa por aquí sin llegar a insertar: no se cobra.
  if tg_op = 'INSERT' and exists (select 1 from public.reservas as r where r.id = new.id) then
    return new;
  end if;

  select ss.tipo_clase_id, ss.inicio into v_tipo, v_inicio
    from public.sesiones as ss where ss.id = new.sesion_id and ss.studio_id = new.studio_id;
  if v_tipo is null or v_inicio < now() - interval '1 day' then
    return new;
  end if;
  if exists (
    select 1 from public.recuperaciones as rc
     where rc.studio_id = new.studio_id and rc.usada_en_reserva_id = new.id and rc.estado = 'USADA'
  ) then
    return new;
  end if;

  -- Sin candado propio: los caminos que confirman ya tienen el de la alumna, y el descuento de abajo es atómico.
  -- Una bolsa de la cuota repartida ya asignada paga ella, salvo que la cuota acabe antes de la clase.
  if new.cuota_suscripcion_id is not null then
    if not public.cuota_de_baja_ese_dia(new.studio_id, new.socio_id, v_tipo, v_inicio) then
      return new;
    end if;
  elsif not public.cuota_no_puede_pagar(new.studio_id, new.socio_id, v_tipo, v_inicio) then
    return new;
  end if;

  -- Si la reserva viene de un pago recién entregado (clase suelta, bono), se gasta ESE y no otro más antiguo.
  select s.id into v_bono
    from public.suscripciones as s
    join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
   where s.id = nullif(current_setting('tentare.consumir_suscripcion', true), '')
     and s.studio_id = new.studio_id and s.socio_id = new.socio_id and s.estado = 'ACTIVA'
     and s.sesiones_restantes > 0 and p.tipo in ('BONO', 'PUNTUAL')
     and public.plan_cubre_tipo_clase(p.id, v_tipo);
  v_bono := coalesce(v_bono, public.bono_de_respaldo(new.studio_id, new.socio_id, v_tipo));
  if v_bono is null then
    return new;
  end if;

  perform set_config('tentare.ledger',
    jsonb_build_object('tipo', 'CONSUMO_BONO', 'reserva_id', new.id, 'actor_tipo', 'sistema')::text, true);
  update public.suscripciones as s
     set sesiones_restantes = s.sesiones_restantes - 1
   where s.id = v_bono and s.studio_id = new.studio_id and s.sesiones_restantes > 0
  returning s.sesiones_restantes into v_saldo;
  perform set_config('tentare.ledger', '', true);
  if v_saldo is null then
    -- Se gastó entre elegirlo y descontarlo: sin saldo no hay plaza.
    raise exception 'SIN_ENTITLEMENT';
  end if;

  new.bono_suscripcion_id := v_bono;
  new.bono_decidido_en := now();
  new.cuota_suscripcion_id := null;
  new.cuota_grupo_id := null;
  return new;
end;
$function$;
revoke all on function public.pagar_con_bono_de_respaldo() from public, anon, authenticated;

-- El nombre importa: los triggers corren por orden alfabético y este va DESPUÉS de `trg_vincular_cuota_reparto`.
drop trigger if exists trg_zz_pagar_con_bono_de_respaldo on public.reservas;
create trigger trg_zz_pagar_con_bono_de_respaldo
  before insert or update of estado, sesion_id, socio_id on public.reservas
  for each row execute function public.pagar_con_bono_de_respaldo();

-- Cambios puntuales sobre las definiciones vigentes (varias son el resultado de parches anteriores).
do $mig$
declare
  c record;
  v_def text;
  v_veces int;
begin
  for c in
    select * from (values
      -- Los recuentos de la cuota no cuentan lo que pagó un bono.
      (1, 'public.calcular_excede_limite_mensual(text,text,text,timestamp with time zone)',
          $a$r.cuota_suscripcion_id is null and (r.estado in ($a$,
          $n$r.cuota_suscripcion_id is null and r.bono_suscripcion_id is null and (r.estado in ($n$, 1),
      (2, 'public.calcular_excede_limite_semanal(text,text,text,timestamp with time zone)',
          $a$r.cuota_suscripcion_id is null and (r.estado in ($a$,
          $n$r.cuota_suscripcion_id is null and r.bono_suscripcion_id is null and (r.estado in ($n$, 2),
      -- Una cancelada tarde sigue gastando la clase aunque se vuelva a la misma sesión pagando con bono.
      (17, 'public.calcular_excede_limite_mensual(text,text,text,timestamp with time zone)',
          $a$otra.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')$a$,
          $n$(otra.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') and otra.bono_suscripcion_id is null)$n$, 1),
      (18, 'public.calcular_excede_limite_semanal(text,text,text,timestamp with time zone)',
          $a$otra.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')$a$,
          $n$(otra.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') and otra.bono_suscripcion_id is null)$n$, 2),
      -- Con el mes agotado y bono, el semanal no aplica (ni gasta una recuperación).
      (3, 'public.calcular_excede_limite_semanal(text,text,text,timestamp with time zone)',
          $a$  v_semana_ini := date_trunc('week', p_inicio at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';$a$,
          $n$  if public.calcular_excede_limite_mensual(p_studio_id, p_socio_id, p_tipo_clase_id, p_inicio)
     and public.bono_de_respaldo(p_studio_id, p_socio_id, p_tipo_clase_id) is not null then
    return query select false, false;
    return;
  end if;
  v_semana_ini := date_trunc('week', p_inicio at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';$n$, 1),
      (4, 'public.cancelacion_gasta_clase_de_cuota(text,text,text,text)',
          $a$and p.cancelacion_tardia_gasta_clase$a$,
          $n$and p.cancelacion_tardia_gasta_clase and res.bono_suscripcion_id is null$n$, 1),
      (5, 'public.vincular_cuota_reparto()',
          $a$raise exception 'LIMITE_MENSUAL';$a$,
          -- Una reserva con el cobro ya decidido (movida, fusionada o reactivada) no la paga el trigger de después.
          $n$if new.bono_consumo_rastreado is not true or new.bono_decidido_en is not null
       or public.bono_de_respaldo(new.studio_id, new.socio_id, v_tipo) is null then
      raise exception 'LIMITE_MENSUAL';
    end if;
    new.cuota_suscripcion_id := null;
    new.cuota_grupo_id := null;$n$, 1),

      (19, 'public.vincular_cuota_reparto()',
          $a$if tg_op = 'INSERT' and new.id like 'res-pf-%' then$a$,
          $n$if new.bono_suscripcion_id is not null and new.bono_devuelto_en is null then
    new.cuota_suscripcion_id := null;
    new.cuota_grupo_id := null;
    return new;
  end if;
  if tg_op = 'INSERT' and new.id like 'res-pf-%' then$n$, 1),

      -- Baja antes del día de la clase = sin plan para esa clase: entra en la misma puerta que «sin plan», con las
      -- mismas excepciones (recuperación, `exigir_entitlement`, clases que no exigen plan).
      (20, 'public.evaluar_reserva(text,text,text,jsonb)',
          $a$if not public.socio_tiene_entitlement_activo(p_studio_id, p_socio_id, v_tipo_clase_id, public.hoy_estudio()) then$a$,
          $n$if not public.socio_tiene_entitlement_activo(p_studio_id, p_socio_id, v_tipo_clase_id, public.hoy_estudio())
       or (public.cuota_de_baja_ese_dia(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio)
           and public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id) is null) then$n$, 1),
      -- Recepción apunta sin exigir plan, pero eso no autoriza a confirmar contra una cuota que ya habrá acabado: esa
      -- clase la paga un bono o una recuperación, o no se confirma. Quien no tiene cuota de baja sigue como estaba.
      (22, 'public.evaluar_reserva(text,text,text,jsonb)',
          $a$if v_exigir_entitlement and v_tipo_clase_id is not null then$a$,
          $n$if v_tipo_clase_id is not null and (v_exigir_entitlement or (
       public.reserva_exige_plan(p_studio_id, v_tipo_clase_id)
       and public.cuota_de_baja_ese_dia(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio)
       and public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id) is null)) then$n$, 1),
      (6, 'public.evaluar_reserva(text,text,text,jsonb)',
          $a$    if public.calcular_excede_limite_mensual(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio) then$a$,
          $n$    if public.calcular_excede_limite_mensual(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio)
       and public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id) is null then$n$, 1),
      (7, 'public.evaluar_reserva(text,text,text,jsonb)',
          $a$      if v_recuperacion is null then$a$,
          $n$      if v_recuperacion is null and public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id) is null then$n$, 1),
      (8, 'public.evaluar_reserva(text,text,text,jsonb)',
          $a$v_pagador := jsonb_build_object('origen', 'recuperacion', 'recuperacion_id', v_recuperacion);$a$,
          $n$v_pagador := case when v_recuperacion is null
        then jsonb_build_object('origen', 'bono', 'suscripcion_id', public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id))
        else jsonb_build_object('origen', 'recuperacion', 'recuperacion_id', v_recuperacion) end;$n$, 1),
      (9, 'public.evaluar_reserva(text,text,text,jsonb)',
          $a$v_bono := public.elegir_bono_consumible(p_studio_id, p_socio_id, v_tipo_clase_id);$a$,
          $n$v_bono := coalesce(
        public.elegir_bono_consumible(p_studio_id, p_socio_id, v_tipo_clase_id),
        case when public.cuota_no_puede_pagar(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio)
          then public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id) end);$n$, 1),

      (10, 'public.resolver_reserva_pendiente(text,text,boolean)',
          $a$if public.calcular_excede_limite_mensual(p_studio_id, v_socio_id, v_tipo_clase_id, v_inicio) then$a$,
          $n$if public.reserva_exige_plan(p_studio_id, v_tipo_clase_id)
       and public.cuota_de_baja_ese_dia(p_studio_id, v_socio_id, v_tipo_clase_id, v_inicio)
       and public.bono_de_respaldo(p_studio_id, v_socio_id, v_tipo_clase_id) is null then
      raise exception 'SIN_ENTITLEMENT';
    end if;
    if public.calcular_excede_limite_mensual(p_studio_id, v_socio_id, v_tipo_clase_id, v_inicio)
       and public.bono_de_respaldo(p_studio_id, v_socio_id, v_tipo_clase_id) is null then$n$, 1),
      (11, 'public.resolver_reserva_pendiente(text,text,boolean)',
          $a$if not public.intentar_consumir_recuperacion_semanal(p_studio_id, v_socio_id, p_reserva_id) then$a$,
          $n$if not public.intentar_consumir_recuperacion_semanal(p_studio_id, v_socio_id, p_reserva_id)
         and public.bono_de_respaldo(p_studio_id, v_socio_id, v_tipo_clase_id) is null then$n$, 1),

      (12, 'public.promocionar_siguiente_espera(text,text,integer)',
          $a$if public.calcular_excede_limite_mensual(p_studio_id, v_cand.socio_id, v_tipo, v_inicio) then$a$,
          $n$if v_exige_plan
         and public.cuota_de_baja_ese_dia(p_studio_id, v_cand.socio_id, v_tipo, v_inicio)
         and public.bono_de_respaldo(p_studio_id, v_cand.socio_id, v_tipo) is null then
        continue;
      end if;
      if public.calcular_excede_limite_mensual(p_studio_id, v_cand.socio_id, v_tipo, v_inicio)
         and public.bono_de_respaldo(p_studio_id, v_cand.socio_id, v_tipo) is null then$n$, 1),
      (13, 'public.promocionar_siguiente_espera(text,text,integer)',
          $a$and not public.intentar_consumir_recuperacion_semanal(p_studio_id, v_cand.socio_id, v_cand.id) then$a$,
          $n$and not public.intentar_consumir_recuperacion_semanal(p_studio_id, v_cand.socio_id, v_cand.id)
         and public.bono_de_respaldo(p_studio_id, v_cand.socio_id, v_tipo) is null then$n$, 1),

      (14, 'public.aceptar_oferta_lista_espera(text,text,text)',
          $a$if public.calcular_excede_limite_mensual(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio) then$a$,
          $n$if public.reserva_exige_plan(p_studio_id, v_tipo_clase_id)
     and public.cuota_de_baja_ese_dia(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio)
     and public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id) is null then
    update reservas set estado='CANCELADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
    perform public.renumerar_lista_espera(v_sesion_id);
    return query select 'SIN_ENTITLEMENT'::text;
    return;
  end if;
  if public.calcular_excede_limite_mensual(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio)
     and public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id) is null then$n$, 1),
      (15, 'public.aceptar_oferta_lista_espera(text,text,text)',
          $a$and not public.intentar_consumir_recuperacion_semanal(p_studio_id, p_socio_id, p_reserva_id) then$a$,
          $n$and not public.intentar_consumir_recuperacion_semanal(p_studio_id, p_socio_id, p_reserva_id)
     and public.bono_de_respaldo(p_studio_id, p_socio_id, v_tipo_clase_id) is null then$n$, 1),

      (21, 'public.reservar_plaza(text,text,text,text,boolean,boolean,text,boolean,boolean,text,text)',
          $a$perform public.validar_studio_mismatch(p_studio_id);$a$,
          $n$perform public.validar_studio_mismatch(p_studio_id);
  perform set_config('tentare.consumir_suscripcion', coalesce(p_consumir_suscripcion_id, ''), true);$n$, 1),
      -- La reserva se acaba de insertar en esta llamada: un «ya consumida» solo puede venir del trigger, y la app
      -- necesita saber que se ha descontado AHORA (avisos, créditos y «bono agotado»).
      (16, 'public.reservar_plaza(text,text,text,text,boolean,boolean,text,boolean,boolean,text,text)',
          $a$  return query select v_estado, v_pos, v_bono_resultado, v_bono_saldo, v_bono_sus_id;$a$,
          $n$  if v_bono_resultado = 'YA_CONSUMIDA' then
    v_bono_resultado := 'CONSUMIDA';
  end if;
  return query select v_estado, v_pos, v_bono_resultado, v_bono_saldo, v_bono_sus_id;$n$, 1)
    ) as t(n, firma, antes, ahora, veces)
  loop
    v_def := pg_get_functiondef(c.firma::regprocedure);
    if position(c.ahora in v_def) > 0 then
      continue;
    end if;
    v_veces := (length(v_def) - length(replace(v_def, c.antes, ''))) / length(c.antes);
    if v_veces <> c.veces then
      raise exception 'parche % sobre %: esperaba % apariciones y hay %', c.n, c.firma, c.veces, v_veces;
    end if;
    execute replace(v_def, c.antes, c.ahora);
  end loop;
end
$mig$;

-- Reservas que se quedan sin quien las pague al hacerse efectiva una baja: futuras, para un día posterior al último de la
-- cuota, hechas mientras la cuota vivía y no pagadas con bono ni recuperación. Las de plaza fija (`res-pf-`) siguen la
-- política del estudio y las suelta `reservas_plaza_fija_sin_cuota`.
create or replace function public.reservas_sin_cuota_tras_baja(p_studio_id text default null)
returns table(studio_id text, reserva_id text)
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select r.studio_id, r.id
    from public.reservas as r
    join public.sesiones as se on se.id = r.sesion_id and se.studio_id = r.studio_id
   where r.estado = 'CONFIRMADA'
     and (p_studio_id is null or r.studio_id = p_studio_id)
     and r.id not like 'res-pf-%'
     and r.bono_consumo_rastreado is true
     and (r.bono_suscripcion_id is null or r.bono_devuelto_en is not null)
     and coalesce(se.cancelada, false) = false
     and se.inicio > now()
     and public.reserva_exige_plan(r.studio_id, se.tipo_clase_id)
     and not exists (
       select 1 from public.recuperaciones as rc
        where rc.studio_id = r.studio_id and rc.usada_en_reserva_id = r.id and rc.estado = 'USADA')
     and exists (
       select 1
         from public.suscripciones as s
         join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
        where s.studio_id = r.studio_id and s.socio_id = r.socio_id and s.estado = 'CANCELADA'
          and s.baja_al_vencer is true and p.tipo = 'MENSUAL'
          and s.fecha_fin < (se.inicio at time zone 'Europe/Madrid')::date
          and (r.creado_en at time zone 'Europe/Madrid')::date <= s.fecha_fin
          and public.plan_cubre_tipo_clase(p.id, se.tipo_clase_id))
     -- Otra cuota viva que cubra la clase (volvió a apuntarse) la mantiene.
     and not exists (
       select 1
         from public.suscripciones as s
         join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
        where s.studio_id = r.studio_id and s.socio_id = r.socio_id and s.estado in ('ACTIVA', 'PAUSADA')
          and p.tipo = 'MENSUAL'
          -- Pendiente de renovar o en pausa también cuenta; solo no cuenta la que ya se sabe que acaba antes.
          and not (coalesce(s.baja_al_vencer, false) and s.fecha_fin is not null
                   and s.fecha_fin < (se.inicio at time zone 'Europe/Madrid')::date)
          and public.plan_cubre_tipo_clase(p.id, se.tipo_clase_id));
$function$;
revoke all on function public.reservas_sin_cuota_tras_baja(text) from public, anon, authenticated;
grant execute on function public.reservas_sin_cuota_tras_baja(text) to service_role;

-- Cancela UNA de esas reservas volviendo a mirar, ya con los candados, que sigue sin cobertura: entre la lista y la
-- cancelación la clienta puede haber reactivado o contratado otra cuota. `null` = ya no procede.
create or replace function public.cancelar_reserva_tras_baja(p_studio_id text, p_reserva_id text)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_socio text;
begin
  select r.socio_id into v_socio from public.reservas as r where r.id = p_reserva_id and r.studio_id = p_studio_id;
  if v_socio is null then
    return null;
  end if;
  -- El mismo candado por clienta que al reservar; su fila (una cuota nueva la referencia) y sus cuotas.
  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':' || v_socio));
  perform 1 from public.socios as so where so.id = v_socio and so.studio_id = p_studio_id for update;
  perform 1 from public.suscripciones as s where s.studio_id = p_studio_id and s.socio_id = v_socio for update;
  if not exists (
    select 1 from public.reservas_sin_cuota_tras_baja(p_studio_id) as f where f.reserva_id = p_reserva_id
  ) then
    return null;
  end if;
  return (select to_jsonb(c) from public.cancelar_reserva_plaza(p_studio_id, p_reserva_id, null, true) as c);
end;
$function$;
revoke all on function public.cancelar_reserva_tras_baja(text, text) from public, anon, authenticated;
grant execute on function public.cancelar_reserva_tras_baja(text, text) to service_role;
