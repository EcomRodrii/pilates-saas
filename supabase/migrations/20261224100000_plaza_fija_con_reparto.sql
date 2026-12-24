-- I-016: clase fija con una cuota repartida por actividad. Apagado por defecto en cada tarifa: sin encenderlo, nada cambia
-- (las clases fijas ya guardadas no empiezan a gastar la bolsa). Requiere 20261223110000.
--
-- Encendido: cada fecha se apunta a la bolsa de su actividad, por orden de fecha; la que no tiene saldo NO se crea (no ocupa
-- aforo ni se anuncia como confirmada) y se vuelve a intentar en la siguiente pasada. Nunca gasta un bono.

set lock_timeout = '5s';

alter table public.planes_tarifa add column if not exists plaza_fija_con_reparto boolean not null default false;

comment on column public.planes_tarifa.plaza_fija_con_reparto is
  'Cuota con reparto: sus clientas pueden tener clase fija y cada fecha gasta de la bolsa de su actividad.';

-- La fecha no tiene saldo en la bolsa: el materializador no la ofrece, para que no ocupe el turno de otra clienta con
-- clase fija en una clase casi llena. La regla es la misma que aplica el disparador al insertar.
create or replace function public.plaza_fija_sin_saldo(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_inicio timestamptz)
returns boolean
language sql
set search_path to 'public', 'pg_temp'
as $function$
  select not exists (
      select 1 from public.suscripciones as s
        join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
       where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
         and p.tipo = 'MENSUAL' and p.reparto_sesiones is null
         and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
         and (not coalesce(s.baja_al_vencer, false) or s.fecha_fin >= (p_inicio at time zone 'Europe/Madrid')::date)
         and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id))
    and exists (
      select 1 from public.elegir_grupo_de_cuota(p_studio_id, p_socio_id, p_tipo_clase_id, p_inicio) as e
       where e.aplica and e.suscripcion_id is null);
$function$;

-- Para la vista previa: cuántas sesiones quedan en la bolsa de la actividad en el periodo de cada fecha. Sin filas cuando
-- no es la bolsa la que paga (hay una cuota normal que cubre, o no tiene cuota repartida con clase fija).
create or replace function public.plaza_fija_saldo_fechas(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_inicios timestamptz[])
returns table (inicio timestamptz, periodo date, libres integer)
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  with cuota as (
    select s.id, s.fecha_inicio::date as desde, s.fecha_fin::date as hasta, s.cuota_ventana_desde as v_desde,
           s.cuota_ventana_hasta as v_hasta, g.fila ->> 'id' as grupo, (g.fila ->> 'sesiones')::int as sesiones,
           p.plaza_fija_con_reparto as con_fija
      from public.suscripciones as s
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
      cross join lateral (
        select e as fila from jsonb_array_elements(p.reparto_sesiones) as e where (e -> 'tipos') ? p_tipo_clase_id limit 1
      ) as g
     where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
       and p.tipo = 'MENSUAL' and p.reparto_sesiones is not null
       and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
       and not exists (
         select 1 from public.suscripciones as o
           join public.planes_tarifa as po on po.id = o.plan_id and po.studio_id = o.studio_id
          where o.studio_id = p_studio_id and o.socio_id = p_socio_id and o.estado = 'ACTIVA'
            and po.tipo = 'MENSUAL' and po.reparto_sesiones is null
            and (o.fecha_fin is null or o.fecha_fin >= public.hoy_estudio())
            and not coalesce(o.baja_al_vencer, false)
            and public.plan_cubre_tipo_clase(po.id, p_tipo_clase_id))
     order by s.fecha_fin asc nulls last, s.id collate "C"
     limit 1
  )
  select f.inicio, d.periodo,
         case when c.desde is not null and (f.inicio at time zone 'Europe/Madrid')::date < c.desde then 0 else
         greatest(0, c.sesiones - (
           select count(distinct r.sesion_id)::int
             from public.reservas as r
             join public.sesiones as ss on ss.id = r.sesion_id
            where r.cuota_suscripcion_id = c.id and r.cuota_grupo_id = c.grupo
              and r.studio_id = p_studio_id and r.socio_id = p_socio_id
              and (r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or (r.estado = 'CANCELADA' and r.gasta_clase_cuota))
              and coalesce(ss.cancelada, false) = false
              and public.fin_periodo_de_cuota(c.desde, c.hasta, (ss.inicio at time zone 'Europe/Madrid')::date, c.v_desde, c.v_hasta) = d.periodo)) end
    from cuota as c
    cross join unnest(p_inicios) as f(inicio)
    cross join lateral (
      select public.fin_periodo_de_cuota(c.desde, c.hasta, (f.inicio at time zone 'Europe/Madrid')::date, c.v_desde, c.v_hasta) as periodo
    ) as d
   where c.con_fija;
$function$;

revoke all on function public.plaza_fija_sin_saldo(text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.plaza_fija_saldo_fechas(text, text, text, timestamptz[]) from public, anon, authenticated;
grant execute on function public.plaza_fija_sin_saldo(text, text, text, timestamptz) to service_role;
grant execute on function public.plaza_fija_saldo_fechas(text, text, text, timestamptz[]) to service_role;

-- Dos clases fijas que se solapan no se reservan las dos. El motor mira las reservas que ya existen, no las de su propia
-- operación; fila a fila sí se ven. Va por orden de fecha y antes del disparador del reparto (orden alfabético).
create or replace function public.saltar_plaza_fija_solapada()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
begin
  -- El mismo candado por clienta que al reservar: dos operaciones a la vez no se ven entre sí. Sin esperar (la pasada de
  -- cada noche ya tiene clases bloqueadas): si está ocupada, la fecha queda para la siguiente pasada.
  if not pg_try_advisory_xact_lock(hashtext(new.studio_id || ':' || new.socio_id)) then
    return null;
  end if;
  if exists (
    select 1 from public.sesiones as s
     where s.id = new.sesion_id and s.studio_id = new.studio_id
       and public.socio_tiene_conflicto_horario(new.studio_id, new.socio_id, s.id, s.inicio, s.fin))
  then
    return null;
  end if;
  return new;
end;
$function$;
revoke all on function public.saltar_plaza_fija_solapada() from public, anon, authenticated;

drop trigger if exists trg_plaza_fija_sin_solape on public.reservas;
create trigger trg_plaza_fija_sin_solape
  before insert on public.reservas
  for each row when (new.id like 'res-pf-%')
  execute function public.saltar_plaza_fija_solapada();

-- Reservar UNA clase fija de una bolsa reserva a la vez todas las de esa clienta: así el saldo se reparte por fecha y no lo
-- acapara la que se procesa primero. Sin bolsa no cambia nada.
create or replace function public.plaza_fija_mismo_reparto(p_plaza_id text, p_studio_id text, p_socio_id text)
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1 from public.plazas_fijas as h
      join public.suscripciones as s on s.studio_id = h.studio_id and s.socio_id = h.socio_id and s.estado = 'ACTIVA'
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
     where h.id = p_plaza_id and h.studio_id = p_studio_id and h.socio_id = p_socio_id
       and p.reparto_sesiones is not null and p.plaza_fija_con_reparto);
$function$;
revoke all on function public.plaza_fija_mismo_reparto(text, text, text) from public, anon, authenticated;
grant execute on function public.plaza_fija_mismo_reparto(text, text, text) to service_role;

-- Al hacerse efectiva la baja de una cuota repartida con clase fija, y sin otra cuota, la clase fija termina el último día
-- de la cuota y deja libre su sitio del cupo. Una baja revocada antes no toca nada. Reactivar después NO la recupera (su
-- sitio puede ser ya de otra): se vuelve a dar. Las reservas ya hechas siguen la política del estudio para plaza sin cuota.
create or replace function public.cerrar_plazas_fijas_tras_baja()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if exists (select 1 from public.suscripciones as s where s.id = new.id and s.estado = 'CANCELADA')
     and new.estado = 'CANCELADA' and old.estado is distinct from 'CANCELADA'
     and new.baja_al_vencer is true and new.fecha_fin is not null
     and exists (
       select 1 from public.planes_tarifa as p
        where p.id = new.plan_id and p.studio_id = new.studio_id
          and p.reparto_sesiones is not null and p.plaza_fija_con_reparto)
     and not exists (
       select 1 from public.suscripciones as s
         join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
        where s.studio_id = new.studio_id and s.socio_id = new.socio_id and s.id <> new.id
          and s.estado in ('ACTIVA', 'PAUSADA') and p.tipo = 'MENSUAL')
  then
    update public.plazas_fijas as pf
       set vigencia_hasta = new.fecha_fin::date
     where pf.studio_id = new.studio_id and pf.socio_id = new.socio_id and pf.estado in ('ACTIVA', 'PAUSADA')
       and pf.vigencia_desde <= new.fecha_fin::date
       and (pf.vigencia_hasta is null or pf.vigencia_hasta > new.fecha_fin::date);
    update public.plazas_fijas as pf
       set estado = 'BAJA'
     where pf.studio_id = new.studio_id and pf.socio_id = new.socio_id and pf.estado in ('ACTIVA', 'PAUSADA')
       and pf.vigencia_desde > new.fecha_fin::date;
  end if;
  return new;
end;
$function$;
revoke all on function public.cerrar_plazas_fijas_tras_baja() from public, anon, authenticated;

drop trigger if exists trg_cerrar_plazas_fijas_tras_baja on public.suscripciones;
create constraint trigger trg_cerrar_plazas_fijas_tras_baja
  after update of estado on public.suscripciones
  deferrable initially deferred
  for each row execute function public.cerrar_plazas_fijas_tras_baja();

do $mig$
declare
  c record;
  v_def text;
  v_veces int;
begin
  for c in
    select * from (values
      (1, 'public.cuota_cubre_plaza_fija(text,text,text,date,boolean)',
          $a$and pt.reparto_sesiones is null$a$,
          $n$and (pt.reparto_sesiones is null or (pt.plaza_fija_con_reparto and exists (
      select 1 from jsonb_array_elements(pt.reparto_sesiones) as g where (g -> 'tipos') ? p_tipo_clase_id)))$n$, 1),
      -- La clase fija solo pasa por la bolsa si ninguna cuota normal la cubre y la repartida lo tiene encendido.
      (2, 'public.vincular_cuota_reparto()',
          $a$if tg_op = 'INSERT' and new.id like 'res-pf-%' then
    return new;
  end if;$a$,
          $n$if tg_op = 'INSERT' and new.id like 'res-pf-%' and not exists (
    select 1 from public.suscripciones as s
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
     where s.studio_id = new.studio_id and s.socio_id = new.socio_id and s.estado = 'ACTIVA'
       and p.reparto_sesiones is not null and p.plaza_fija_con_reparto
  ) then
    return new;
  end if;
  if tg_op = 'INSERT' and new.id like 'res-pf-%' and exists (
    select 1 from public.sesiones as ss
      join public.suscripciones as s on s.studio_id = ss.studio_id and s.socio_id = new.socio_id and s.estado = 'ACTIVA'
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
     where ss.id = new.sesion_id and ss.studio_id = new.studio_id and p.tipo = 'MENSUAL' and p.reparto_sesiones is null
       and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
       and (not coalesce(s.baja_al_vencer, false) or s.fecha_fin >= (ss.inicio at time zone 'Europe/Madrid')::date)
       and public.plan_cubre_tipo_clase(p.id, ss.tipo_clase_id)
  ) then
    return new;
  end if;$n$, 1),
      -- Sin saldo, la fecha de una clase fija se salta: una excepción tumbaría el lote entero.
      (3, 'public.vincular_cuota_reparto()',
          $a$elsif v.suscripcion_id is null then$a$,
          $n$elsif v.suscripcion_id is null and tg_op = 'INSERT' and new.id like 'res-pf-%' then
    return null;
  elsif v.suscripcion_id is null then$n$, 1),
      -- El saldo se reparte por orden de fecha.
      (4, 'public.materializar_plazas_fijas_interno(integer,text,text[])',
          $a$where rn <= huecos;$a$,
          $n$where rn <= huecos
  order by (select s9.inicio from sesiones s9 where s9.id = candidatas.sesion_id);$n$, 1),
      -- Parche 5 sin esperar: si la clienta está reservando ahora mismo, su clase fija se hace en la siguiente pasada.
      (5, 'public.materializar_plazas_fijas_interno(integer,text,text[])',
          $a$and not public.socio_tiene_conflicto_horario(pf.studio_id, pf.socio_id, s.id, s.inicio, s.fin)$a$,
          $n$and not public.socio_tiene_conflicto_horario(pf.studio_id, pf.socio_id, s.id, s.inicio, s.fin)
      and not public.plaza_fija_sin_saldo(pf.studio_id, pf.socio_id, s.tipo_clase_id, s.inicio)
      and (not exists (
             select 1 from suscripciones s7 join planes_tarifa p7 on p7.id = s7.plan_id and p7.studio_id = s7.studio_id
              where s7.studio_id = pf.studio_id and s7.socio_id = pf.socio_id and s7.estado = 'ACTIVA'
                and p7.reparto_sesiones is not null and p7.plaza_fija_con_reparto)
           or pg_try_advisory_xact_lock(hashtext(pf.studio_id || ':' || pf.socio_id)))$n$, 1),
      -- Entre el vencimiento y el cobro de la renovación (hasta 3 días) la cuota repartida no se anuncia como caída.
      -- (1) El aviso de «clase fija sin reservar»: con la clase fija permitida su cuota SÍ cubre, y lo que queda sin
      -- saldo no se anuncia como «sin cuota» (el motivo lo explica la vista previa).
      (6, 'public.plazas_fijas_sin_materializar(integer)',
          $a$and pt.reparto_sesiones is null$a$,
          $n$and (pt.reparto_sesiones is null or (pt.plaza_fija_con_reparto and exists (
          select 1 from jsonb_array_elements(pt.reparto_sesiones) as g where (g -> 'tipos') ? s.tipo_clase_id)))$n$, 1),
      (7, 'public.plazas_fijas_sin_materializar(integer)',
          $a$where pf.estado = 'ACTIVA'
      and not ($a$,
          $n$where pf.estado = 'ACTIVA'
      and not public.plaza_fija_sin_saldo(pf.studio_id, pf.socio_id, s.tipo_clase_id, s.inicio)
      and not exists (
        select 1 from suscripciones s8 join planes_tarifa p8 on p8.id = s8.plan_id and p8.studio_id = s8.studio_id
         where s8.studio_id = pf.studio_id and s8.socio_id = pf.socio_id and s8.estado = 'ACTIVA'
           and p8.reparto_sesiones is not null and p8.plaza_fija_con_reparto and not coalesce(s8.baja_al_vencer, false)
           and s8.fecha_fin < public.hoy_estudio() and s8.fecha_fin >= public.hoy_estudio() - 3
           and exists (select 1 from jsonb_array_elements(p8.reparto_sesiones) as g where (g -> 'tipos') ? s.tipo_clase_id))
      and not ($n$, 1),
      -- «Vender solo si caben»: quien tiene cuota repartida ya cuenta como demanda; su clase fija no se resta además de la
      -- oferta (contarla dos veces cerraba ventas que sí caben). Con cuota normal que cubra, sí ocupa: se resta.
      (8, 'public.capacidad_sesiones(text,date,date)',
          $a$or pf.vigencia_hasta >= (se.inicio at time zone 'Europe/Madrid')::date))$a$,
          $n$or pf.vigencia_hasta >= (se.inicio at time zone 'Europe/Madrid')::date)
             and not (
               exists (
                 select 1 from public.suscripciones as s join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
                  where s.studio_id = pf.studio_id and s.socio_id = pf.socio_id and s.estado in ('ACTIVA', 'PAUSADA')
                    and s.fecha_fin is not null
                    and exists (select 1 from jsonb_array_elements(p.reparto_sesiones) as g where (g -> 'tipos') ? se.tipo_clase_id))
               and not exists (
                 select 1 from public.suscripciones as s join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
                  where s.studio_id = pf.studio_id and s.socio_id = pf.socio_id and s.estado = 'ACTIVA'
                    and p.tipo = 'MENSUAL' and p.reparto_sesiones is null
                    and public.plan_cubre_tipo_clase(p.id, se.tipo_clase_id))))$n$, 1),
      (9, 'public.materializar_plazas_fijas_interno(integer,text,text[])',
          $a$(p_plaza_id is null or pf.id = p_plaza_id)$a$,
          $n$(p_plaza_id is null or pf.id = p_plaza_id or public.plaza_fija_mismo_reparto(p_plaza_id, pf.studio_id, pf.socio_id))$n$, 2),
      (10, 'public.materializar_plazas_fijas_interno(integer,text,text[])',
          $a$(p_plaza_id is null or pf0.id = p_plaza_id)$a$,
          $n$(p_plaza_id is null or pf0.id = p_plaza_id or public.plaza_fija_mismo_reparto(p_plaza_id, pf0.studio_id, pf0.socio_id))$n$, 2),
      -- Al guardar o reactivar una clase fija se espera a lo que la clienta tenga a medias, ANTES de bloquear ninguna clase
      -- (mismo orden que al reservar). La pasada de cada noche no entra por aquí.
      (11, 'public.materializar_plazas_fijas(integer,text)',
          $a$return public.materializar_plazas_fijas_interno(p_horizonte_dias, p_plaza_id, null);$a$,
          $n$perform pg_advisory_xact_lock(hashtext(pf.studio_id || ':' || pf.socio_id)) from public.plazas_fijas as pf where pf.id = p_plaza_id;
  return public.materializar_plazas_fijas_interno(p_horizonte_dias, p_plaza_id, null);$n$, 1)
    ) as t(n, firma, antes, ahora, veces)
    order by n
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
