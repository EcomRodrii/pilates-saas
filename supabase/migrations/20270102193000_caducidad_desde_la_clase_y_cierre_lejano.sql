-- Dos fechas de caducidad que salían mal.
--
-- 1) UNA RECUPERACIÓN NACÍA CADUCANDO ANTES DE LA CLASE QUE COMPENSA. El plazo contaba desde el día en que se concede. Con
--    «al final del mes en curso», cancelar a finales de diciembre una clase de enero daba una recuperación que caducaba en
--    diciembre. Ahora cuenta desde el día de la clase que se pierde si aún no ha llegado; si ya pasó (o no hay clase), desde
--    hoy, como antes. Ninguna fecha sale antes que con la regla anterior. No cambia las recuperaciones ya concedidas.
--
-- 2) UN CIERRE LEJANO ALARGABA LO QUE CADUCA ANTES. `prorrogar_por_cierre` sumaba los días a todo lo vivo HOY: dar de alta en
--    enero un festivo de agosto regalaba un día a una recuperación que caducaba en enero. Ahora solo alarga lo que sigue en
--    vigor el primer día del cierre, más lo que ese cierre devuelve por cancelar las clases donde se gastó. El botón
--    «Ampliar caducidad» del panel sigue sumando a todo lo vivo.
--
-- Límite asumido: si un cierre se amplía hacia atrás, o se dan de alta dos seguidos en orden inverso, lo que caducaba
-- justo antes del primero que se guardó no recibe los días de aquel. Apuntarlo por bono no compensa hoy.
--
-- `ampliar_caducidades` gana una firma con la fecha; la de siempre delega en ella (el mismo patrón que `crear_recuperacion`).

set lock_timeout = '5s';

create or replace function public.crear_recuperacion(p_id text, p_studio_id text, p_socio_id text, p_origen_reserva_id text, p_motivo text, p_caduca_el date)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_tipo text;
  v_dias int;
  v_max int;
  v_vivas int;
  v_caduca date;
  v_hoy date := public.hoy_estudio();
  v_clase date;
begin
  perform public.validar_studio_mismatch(p_studio_id);
  perform public.validar_socio_del_studio(p_socio_id, p_studio_id);

  if not public.es_llamada_servicio() and not public.puede_gestionar_clientas() then
    raise exception 'NO_AUTORIZADO';
  end if;

  if p_caduca_el is not null and p_caduca_el < v_hoy then
    raise exception 'CADUCIDAD_EN_PASADO';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':recuperaciones:' || p_socio_id));

  if p_origen_reserva_id is not null and exists (
    select 1 from recuperaciones
     where studio_id = p_studio_id and socio_id = p_socio_id
       and origen_reserva_id = p_origen_reserva_id
  ) then
    return 'YA_EXISTE';
  end if;

  select recuperacion_caducidad_tipo, recuperacion_caducidad_dias, recuperacion_max_vivas
    into v_tipo, v_dias, v_max
    from studios where id = p_studio_id;

  select count(*) into v_vivas
    from recuperaciones
   where socio_id = p_socio_id and studio_id = p_studio_id
     and estado = 'DISPONIBLE' and caduca_el >= v_hoy;
  if v_vivas >= coalesce(v_max, 4) then
    return 'TOPE';
  end if;

  -- El plazo cuenta desde el día de la clase que pierde, si aún no ha llegado: quien cancela en diciembre una de enero no
  -- puede quedarse con una recuperación que caduca en diciembre. Con la clase ya pasada (o sin clase) cuenta desde hoy, así
  -- que la fecha nunca es anterior a la que salía antes. La reserva tiene que ser de esta socia y de este estudio.
  select (ses.inicio at time zone 'Europe/Madrid')::date into v_clase
    from reservas r
    join sesiones ses on ses.id = r.sesion_id and ses.studio_id = r.studio_id
   where r.id = p_origen_reserva_id and r.studio_id = p_studio_id and r.socio_id = p_socio_id;

  v_caduca := coalesce(
    p_caduca_el,
    calcular_caduca_recuperacion(greatest(v_hoy, v_clase), coalesce(v_tipo, 'FIN_MES_SIGUIENTE'), v_dias)
  );

  insert into recuperaciones (id, studio_id, socio_id, origen_reserva_id, motivo, caduca_el, estado)
    values (p_id, p_studio_id, p_socio_id, p_origen_reserva_id, p_motivo, v_caduca, 'DISPONIBLE');
  return 'CREADA';
end;
$function$;

create or replace function public.ampliar_caducidades(p_studio_id text, p_socio_ids text[], p_dias integer, p_vigentes_el date)
 returns table (bonos_ampliados integer, recuperaciones_ampliadas integer)
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_bonos int := 0;
  v_recups int := 0;
  -- `greatest` ignora el null: sin fecha, «lo que está vivo hoy». Nunca resucita lo ya caducado.
  v_desde date := greatest(public.hoy_estudio(), p_vigentes_el);
begin
  if not public.es_llamada_servicio() and p_studio_id is distinct from public.current_studio_id() then
    raise exception 'STUDIO_MISMATCH';
  end if;

  if not public.es_llamada_servicio() and not public.puede_mover_dinero() then
    raise exception 'NO_AUTORIZADO';
  end if;

  if p_dias is null or p_dias < 1 or p_dias > 365 then
    raise exception 'DIAS_INVALIDOS';
  end if;

  if p_socio_ids is null or array_length(p_socio_ids, 1) is null then
    return query select 0, 0;
    return;
  end if;

  with ampliados as (
    update public.suscripciones sus
       set fecha_fin = sus.fecha_fin + p_dias
      from public.planes_tarifa pt
     where pt.id = sus.plan_id
       and pt.studio_id = p_studio_id
       and pt.tipo in ('BONO', 'PUNTUAL')
       and sus.studio_id = p_studio_id
       and sus.socio_id = any(p_socio_ids)
       and sus.estado = 'ACTIVA'
       and sus.fecha_fin is not null
       and sus.fecha_fin >= v_desde
    returning 1
  )
  select count(*)::int into v_bonos from ampliados;

  with ampliadas as (
    update public.recuperaciones rec
       set caduca_el = rec.caduca_el + p_dias
     where rec.studio_id = p_studio_id
       and rec.socio_id = any(p_socio_ids)
       and rec.estado = 'DISPONIBLE'
       and rec.caduca_el >= v_desde
    returning 1
  )
  select count(*)::int into v_recups from ampliadas;

  return query select v_bonos, v_recups;
end;
$function$;

comment on function public.ampliar_caducidades(text, text[], integer, date) is
  'Suma días a bonos vivos y recuperaciones DISPONIBLE que sigan en vigor en p_vigentes_el (null = hoy). La usa la prórroga de un cierre. Solo servidor y definer.';

create or replace function public.ampliar_caducidades(p_studio_id text, p_socio_ids text[], p_dias integer)
 returns table (bonos_ampliados integer, recuperaciones_ampliadas integer)
 language sql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select * from public.ampliar_caducidades(p_studio_id, p_socio_ids, p_dias, null::date);
$function$;

create or replace function public.prorrogar_por_cierre(
  p_studio_id text,
  p_cierre_id text
)
returns table (
  dias_prorrogados integer,
  dias_ya_prorrogados integer,
  bonos_prorrogados integer,
  recuperaciones_prorrogadas integer
)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_desde date;
  v_hasta date;
  v_total int;
  v_dias int;
  v_socios text[];
  v_bonos int := 0;
  v_recups int := 0;
begin
  -- Suma días a los bonos de TODO el estudio: nunca desde el navegador. El rol
  -- lo comprueba la ruta (/api/cierres) antes de llamar con service_role.
  if not public.es_llamada_servicio() then
    raise exception 'NO_AUTORIZADO';
  end if;

  -- Dos cierres guardados a la vez en el mismo estudio: sin esto los dos
  -- contarían los mismos días como libres y los sumarían dos veces.
  perform pg_advisory_xact_lock(hashtext('prorroga_cierre:' || p_studio_id));

  select c.desde, c.hasta into v_desde, v_hasta
    from public.cierres_estudio c
   where c.id = p_cierre_id and c.studio_id = p_studio_id;
  if not found then
    raise exception 'CIERRE_NO_ENCONTRADO';
  end if;

  v_total := (v_hasta - v_desde) + 1;

  -- Reintento del mismo cierre: ya está hecho.
  if exists (select 1 from public.cierres_prorrogas p where p.cierre_id = p_cierre_id) then
    return query select 0, v_total, 0, 0;
    return;
  end if;

  -- Días de este cierre que ningún cierre del estudio había prorrogado ya,
  -- esté puesto o se haya quitado.
  select count(*)::int into v_dias
    from generate_series(0, v_hasta - v_desde) as g(n)
   where not exists (
     select 1 from public.cierres_prorrogas p
      where p.studio_id = p_studio_id
        and v_desde + g.n between p.desde and p.hasta
   );

  -- Mismo tope que `ampliar_caducidades`; la ruta ya no llama por encima.
  if v_dias > 365 then
    raise exception 'DIAS_INVALIDOS';
  end if;

  if v_dias >= 1 then
    select array_agg(s.id) into v_socios
      from public.socios s
     where s.studio_id = p_studio_id and s.borrado_en is null;

    -- Alias en todo: las columnas de `returns table` son variables aquí dentro
    -- (el 42702 que ya documenta migr 20260731132000).
    select a.bonos_ampliados, a.recuperaciones_ampliadas into v_bonos, v_recups
      from public.ampliar_caducidades(p_studio_id, v_socios, v_dias, v_desde) as a;

    -- Lo que este cierre acaba de devolver (se gastó en una clase que él mismo cancela) se alarga aunque caduque antes de
    -- que empiece: si no, volvería a la clienta casi caducado. `< v_desde` = lo que la llamada de arriba no ha tocado.
    with devueltas as (
      select r.id, r.bono_suscripcion_id, r.bono_devuelto_en
        from public.reservas r
        join public.sesiones ses on ses.id = r.sesion_id and ses.studio_id = r.studio_id
       where r.studio_id = p_studio_id and r.cancelada_motivo = 'cierre_centro'
         and (ses.inicio at time zone 'Europe/Madrid')::date between v_desde and v_hasta
    ), recups as (
      update public.recuperaciones rec
         set caduca_el = rec.caduca_el + v_dias
       where rec.studio_id = p_studio_id and rec.estado = 'DISPONIBLE'
         and rec.caduca_el >= public.hoy_estudio() and rec.caduca_el < v_desde
         and exists (
           select 1 from public.movimientos_derecho m
             join devueltas d on d.id = m.reserva_id
            where m.studio_id = p_studio_id and m.derecho_id = rec.id and m.tipo = 'RESTITUCION_RECUPERACION'
         )
      returning 1
    ), bonos as (
      update public.suscripciones sus
         set fecha_fin = sus.fecha_fin + v_dias
       where sus.studio_id = p_studio_id and sus.estado = 'ACTIVA'
         and sus.fecha_fin >= public.hoy_estudio() and sus.fecha_fin < v_desde
         and sus.id in (select d.bono_suscripcion_id from devueltas d where d.bono_devuelto_en is not null)
      returning 1
    )
    select v_bonos + (select count(*)::int from bonos), v_recups + (select count(*)::int from recups)
      into v_bonos, v_recups;
  end if;

  insert into public.cierres_prorrogas
    (cierre_id, studio_id, desde, hasta, dias, bonos_ampliados, recuperaciones_ampliadas)
  values
    (p_cierre_id, p_studio_id, v_desde, v_hasta, v_dias, coalesce(v_bonos, 0), coalesce(v_recups, 0));

  return query select v_dias, v_total - v_dias, coalesce(v_bonos, 0), coalesce(v_recups, 0);
end;
$function$;

-- Firma nueva: nace ejecutable por PUBLIC y, por el pg_default_acl del proyecto, directamente por anon y authenticated.
revoke all on function public.ampliar_caducidades(text, text[], integer, date) from public, anon, authenticated;
grant execute on function public.ampliar_caducidades(text, text[], integer, date) to service_role;

-- Las otras tres conservan firma y permisos; se dejan por escrito (la guardia de migraciones lo exige en toda SECURITY DEFINER).
revoke all on function public.ampliar_caducidades(text, text[], integer) from public, anon;
grant execute on function public.ampliar_caducidades(text, text[], integer) to authenticated, service_role;
revoke all on function public.crear_recuperacion(text, text, text, text, text, date) from public, anon;
grant execute on function public.crear_recuperacion(text, text, text, text, text, date) to authenticated, service_role;
revoke execute on function public.prorrogar_por_cierre(text, text) from public;
revoke execute on function public.prorrogar_por_cierre(text, text) from anon;
revoke execute on function public.prorrogar_por_cierre(text, text) from authenticated;
grant execute on function public.prorrogar_por_cierre(text, text) to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.ampliar_caducidades(text,text[],integer,date)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.ampliar_caducidades(text,text[],integer,date)', 'EXECUTE')
     or has_function_privilege('anon', 'public.ampliar_caducidades(text,text[],integer)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.ampliar_caducidades(text,text[],integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.crear_recuperacion(text,text,text,text,text,date)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.crear_recuperacion(text,text,text,text,text,date)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.prorrogar_por_cierre(text,text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.prorrogar_por_cierre(text,text)', 'EXECUTE') then
    raise exception 'caducidades: permisos inesperados';
  end if;
end $$;
