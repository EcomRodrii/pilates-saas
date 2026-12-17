-- Cuotas mensuales con las sesiones repartidas por actividad («2 de Reformer + 2 entre Yoga y Fuerza»).
--
-- `planes_tarifa.reparto_sesiones` = [{ "id": "g1", "sesiones": 2, "tipos": ["<tipo_clase_id>", …] }, …]
-- NULL (de serie, y todas las tarifas que existen) = la cuota de siempre: nada de lo de abajo se ejecuta.
--
-- Diseño:
--   · Cada reserva que ocupa plaza queda vinculada a la cuota y al grupo que la paga (`reservas.cuota_suscripcion_id`,
--     `cuota_grupo_id`). El saldo no se guarda en ningún contador: se cuenta de esas reservas, así que cancelar a tiempo
--     devuelve la sesión a SU grupo sin tocar nada, y una tardía que gasta (`gasta_clase_cuota`) se queda en él.
--   · El saldo es por PERIODO DE COBRO (el que marca `suscripciones.fecha_fin`), no por mes natural: con un alta el 18
--     por aniversario, contar por mes natural daría dos cupos por el primer recibo. Nada se arrastra de un periodo a otro.
--   · El rechazo sale por el mismo sitio que el máximo mensual (`calcular_excede_limite_mensual` → LIMITE_MENSUAL), que ya
--     miran reservar, aprobar, aceptar una oferta y promocionar la lista de espera. Además, un trigger lo vuelve a
--     comprobar bajo el candado por alumna al confirmar la plaza: es quien impide gastar dos veces la última sesión.
--   · Si alguna cuota repartida de la alumna cubre la actividad, manda ella: agotado el grupo, no paga otra cuota ni un
--     bono por detrás.
--   · Plazas fijas: NO compatibles todavía. Una cuota repartida no cubre clase fija.

set lock_timeout = '5s';

create or replace function public.reparto_sesiones_valido(p jsonb)
returns boolean
language plpgsql
immutable
set search_path to 'pg_temp'
as $function$
declare
  g jsonb;
  t jsonb;
  ids text[] := '{}';
  tipos text[] := '{}';
begin
  if p is null then return true; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then return false; end if;
  for g in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(g) <> 'object'
       or coalesce(jsonb_typeof(g -> 'id'), '') <> 'string' or coalesce(g ->> 'id', '') = '' or (g ->> 'id') = any(ids)
       or coalesce(jsonb_typeof(g -> 'sesiones'), '') <> 'number' or (g ->> 'sesiones') !~ '^[1-9][0-9]{0,2}$'
       or coalesce(jsonb_typeof(g -> 'tipos'), '') <> 'array' or jsonb_array_length(g -> 'tipos') = 0 then
      return false;
    end if;
    ids := ids || (g ->> 'id');
    for t in select * from jsonb_array_elements(g -> 'tipos') loop
      if jsonb_typeof(t) <> 'string' or (t #>> '{}') = '' or (t #>> '{}') = any(tipos) then return false; end if;
      tipos := tipos || (t #>> '{}');
    end loop;
  end loop;
  return true;
end;
$function$;

alter table public.planes_tarifa add column if not exists reparto_sesiones jsonb;
alter table public.planes_tarifa drop constraint if exists planes_tarifa_reparto_sesiones_check;
alter table public.planes_tarifa add constraint planes_tarifa_reparto_sesiones_check check (
  reparto_sesiones is null or (
    public.reparto_sesiones_valido(reparto_sesiones)
    and tipo = 'MENSUAL' and coalesce(periodicidad_meses, 1) = 1
    and limite_semanal is null and limite_mensual is null
  )
) not valid;
alter table public.planes_tarifa validate constraint planes_tarifa_reparto_sesiones_check;

comment on column public.planes_tarifa.reparto_sesiones is
  'Cuota MENSUAL con sesiones por actividad: [{id, sesiones, tipos[]}]. NULL = cuota normal. Cada tipo de clase, en un solo grupo.';

alter table public.reservas
  add column if not exists cuota_suscripcion_id text,
  add column if not exists cuota_grupo_id text;

comment on column public.reservas.cuota_suscripcion_id is
  'Cuota con reparto de sesiones que paga esta reserva (lo escribe el trigger vincular_cuota_reparto). NULL en el resto.';

create index if not exists reservas_cuota_suscripcion_idx
  on public.reservas (cuota_suscripcion_id, cuota_grupo_id) where cuota_suscripcion_id is not null;

-- Una pausa (o alargar la cuota unos días) mueve `fecha_fin`, y con ella se moverían los periodos: la alumna tendría otro
-- cupo entero con el mismo recibo. El periodo que estaba abierto se guarda aquí, alargado; lo escribe el trigger de abajo.
alter table public.suscripciones
  add column if not exists cuota_ventana_desde date,
  add column if not exists cuota_ventana_hasta date;

comment on column public.suscripciones.cuota_ventana_hasta is
  'Cuota con reparto: último día del periodo de cobro que se alargó (pausa o días añadidos). El periodo va de cuota_ventana_desde (excluido) a aquí.';

-- El último día del periodo de cobro en el que cae `p_dia`, para una cuota que hoy acaba en `p_fin`.
create or replace function public.fin_periodo_de_cuota(
  p_inicio date, p_fin date, p_dia date, p_ventana_desde date default null, p_ventana_hasta date default null)
returns date
language plpgsql
immutable
set search_path to 'pg_temp'
as $function$
declare
  d date := greatest(p_dia, coalesce(p_inicio + 1, p_dia));
  fin_de_mes boolean;
  k int;
  corte date;
begin
  if p_dia > p_ventana_desde and p_dia <= p_ventana_hasta then
    return p_ventana_hasta;
  end if;
  if p_fin is null then
    return (date_trunc('month', p_dia) + interval '1 month - 1 day')::date;
  end if;
  -- Una cuota que acaba el último día de un mes (cobro el día 1) tiene periodos de mes entero: sumar meses a un 29 de
  -- febrero daría el 29 de marzo.
  fin_de_mes := extract(day from p_fin + 1) = 1;
  k := ((extract(year from d) - extract(year from p_fin)) * 12 + extract(month from d) - extract(month from p_fin))::int - 1;
  loop
    corte := case when fin_de_mes
      then (date_trunc('month', p_fin) + make_interval(months => k + 1) - interval '1 day')::date
      else (p_fin + make_interval(months => k))::date end;
    exit when d <= corte;
    k := k + 1;
  end loop;
  return corte;
end;
$function$;

create or replace function public.conservar_periodo_de_cuota()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_dias int;
  v_ref date;
  v_fin date;
  v_desde date;
begin
  if old.fecha_fin is null or new.fecha_fin is null or new.fecha_fin::date = old.fecha_fin::date then
    return new;
  end if;
  v_dias := new.fecha_fin::date - old.fecha_fin::date;
  if old.estado = 'PAUSADA' then
    -- Reanudar suma los días parados: el periodo abierto era el del día en que se paró.
    v_ref := public.hoy_estudio() - v_dias;
  elsif old.estado = 'ACTIVA' and old.fecha_fin::date >= public.hoy_estudio() and v_dias between -27 and 27 then
    -- Menos de un mes con la cuota en marcha: son días añadidos o quitados, no una renovación.
    v_ref := public.hoy_estudio();
  else
    return new;
  end if;
  if not exists (
    select 1 from public.planes_tarifa as p
     where p.id = new.plan_id and p.studio_id = new.studio_id and p.reparto_sesiones is not null
  ) then
    return new;
  end if;

  v_ref := least(greatest(v_ref, coalesce(old.fecha_inicio::date, v_ref)), old.fecha_fin::date);
  v_fin := public.fin_periodo_de_cuota(old.fecha_inicio::date, old.fecha_fin::date, v_ref, old.cuota_ventana_desde, old.cuota_ventana_hasta);
  if v_fin = old.cuota_ventana_hasta then
    v_desde := old.cuota_ventana_desde;
  else
    v_desde := public.fin_periodo_de_cuota(old.fecha_inicio::date, old.fecha_fin::date, (v_fin - interval '1 month')::date);
    if v_desde >= v_fin then
      v_desde := coalesce(old.fecha_inicio::date - 1, (v_fin - interval '1 month')::date);
    end if;
  end if;
  new.cuota_ventana_desde := v_desde;
  new.cuota_ventana_hasta := v_fin + v_dias;
  return new;
end;
$function$;

revoke all on function public.conservar_periodo_de_cuota() from public, anon, authenticated;

drop trigger if exists trg_conservar_periodo_de_cuota on public.suscripciones;
create trigger trg_conservar_periodo_de_cuota
  before update of fecha_fin on public.suscripciones
  for each row execute function public.conservar_periodo_de_cuota();

-- Una tarifa que ya tienen clientes no se puede pasar a repartida: sus reservas hechas no contarían y el barrido de
-- clases fijas sin cuota se las cancelaría. Se crea una tarifa nueva.
create or replace function public.impedir_reparto_con_clientes()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if old.reparto_sesiones is null and new.reparto_sesiones is not null and exists (
    select 1 from public.suscripciones as s
     where s.plan_id = new.id and s.studio_id = new.studio_id and s.estado in ('ACTIVA', 'PAUSADA')
  ) then
    raise exception 'TARIFA_CON_CLIENTES';
  end if;
  return new;
end;
$function$;

revoke all on function public.impedir_reparto_con_clientes() from public, anon, authenticated;

drop trigger if exists trg_impedir_reparto_con_clientes on public.planes_tarifa;
create trigger trg_impedir_reparto_con_clientes
  before update of reparto_sesiones on public.planes_tarifa
  for each row execute function public.impedir_reparto_con_clientes();

-- ¿Quién pagaría esta clase? `aplica` = una cuota repartida suya responde de ella. Con `aplica` y sin `suscripcion_id`,
-- no la puede pagar (grupo agotado). Manda UNA cuota, la que antes acaba: agotado su grupo no se sigue por otra.
create or replace function public.elegir_grupo_de_cuota(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_inicio timestamptz, p_excluir_reserva text default null)
returns table (aplica boolean, suscripcion_id text, grupo_id text)
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v record;
  v_dia date := (p_inicio at time zone 'Europe/Madrid')::date;
  v_periodo date;
  v_usadas int;
begin
  if p_tipo_clase_id is null or p_inicio is null or p_socio_id is null then
    return query select false, null::text, null::text;
    return;
  end if;
  select s.id as sus, s.fecha_inicio::date as inicio, s.fecha_fin::date as fin,
         s.cuota_ventana_desde as v_desde, s.cuota_ventana_hasta as v_hasta,
         g.fila ->> 'id' as grupo, (g.fila ->> 'sesiones')::int as sesiones
    into v
    from public.suscripciones as s
    join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
    left join lateral (
      select e as fila from jsonb_array_elements(p.reparto_sesiones) as e where (e -> 'tipos') ? p_tipo_clase_id limit 1
    ) as g on true
   where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
     and p.tipo = 'MENSUAL' and p.reparto_sesiones is not null
     and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
     -- Historial de antes del alta (una importación) no lo paga esta cuota.
     and (s.fecha_inicio is null or v_dia >= s.fecha_inicio::date or p_inicio >= now())
     -- Sin ninguna fila de cobertura (se borraron sus actividades) la tarifa NO pasa a valer para todo.
     and (g.fila is not null or not exists (select 1 from public.plan_tipos_clase as pt where pt.plan_id = p.id))
   order by (g.fila is null), s.fecha_fin asc nulls last, s.id collate "C"
   limit 1;
  if not found then
    return query select false, null::text, null::text;
    return;
  end if;
  if v.grupo is null or v_dia < v.inicio then
    return query select true, null::text, null::text;
    return;
  end if;

  v_periodo := public.fin_periodo_de_cuota(v.inicio, v.fin, v_dia, v.v_desde, v.v_hasta);
  -- Una clase cuenta una vez: la reserva viva o, si no la hay, su cancelación tardía.
  select count(distinct r.sesion_id) into v_usadas
    from public.reservas as r
    join public.sesiones as ss on ss.id = r.sesion_id
   where r.cuota_suscripcion_id = v.sus and r.cuota_grupo_id = v.grupo
     and r.studio_id = p_studio_id and r.socio_id = p_socio_id
     and r.id is distinct from p_excluir_reserva
     and (r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or (r.estado = 'CANCELADA' and r.gasta_clase_cuota))
     and coalesce(ss.cancelada, false) = false
     and public.fin_periodo_de_cuota(v.inicio, v.fin, (ss.inicio at time zone 'Europe/Madrid')::date, v.v_desde, v.v_hasta) = v_periodo;
  if v_usadas < v.sesiones then
    return query select true, v.sus, v.grupo;
  else
    return query select true, null::text, null::text;
  end if;
end;
$function$;

revoke all on function public.elegir_grupo_de_cuota(text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.elegir_grupo_de_cuota(text, text, text, timestamptz, text) to service_role;

create or replace function public.vincular_cuota_reparto()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_tipo text;
  v_inicio timestamptz;
  v record;
begin
  if new.estado not in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or new.socio_id is null then
    return new;
  end if;
  -- Pasar lista (CONFIRMADA → ASISTIDA / NO_ASISTIO) no vuelve a decidir quién paga.
  if tg_op = 'UPDATE' and old.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')
     and old.sesion_id = new.sesion_id and old.socio_id is not distinct from new.socio_id then
    return new;
  end if;
  -- El motor de plazas fijas solo reserva con una cuota NORMAL (`cuota_cubre_plaza_fija`), e inserta en lote.
  if tg_op = 'INSERT' and new.id like 'res-pf-%' then
    return new;
  end if;

  select ss.tipo_clase_id, ss.inicio into v_tipo, v_inicio
    from public.sesiones as ss where ss.id = new.sesion_id and ss.studio_id = new.studio_id;
  -- Salida rápida, sin candado, para todos los estudios que no usan el reparto.
  if not exists (
    select 1 from public.suscripciones as s
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
     where s.studio_id = new.studio_id and s.socio_id = new.socio_id and s.estado = 'ACTIVA'
       and p.reparto_sesiones is not null
  ) then
    return new;
  end if;

  -- El mismo candado por alumna que toman `reservar_plaza`, aceptar una oferta y aprobar.
  perform pg_advisory_xact_lock(hashtext(new.studio_id || ':' || new.socio_id));
  select * into v from public.elegir_grupo_de_cuota(new.studio_id, new.socio_id, v_tipo, v_inicio, new.id);
  if not v.aplica then
    new.cuota_suscripcion_id := null;
    new.cuota_grupo_id := null;
  elsif v.suscripcion_id is null then
    raise exception 'LIMITE_MENSUAL';
  else
    new.cuota_suscripcion_id := v.suscripcion_id;
    new.cuota_grupo_id := v.grupo_id;
  end if;
  return new;
end;
$function$;

revoke all on function public.vincular_cuota_reparto() from public, anon, authenticated;

drop trigger if exists trg_vincular_cuota_reparto on public.reservas;
create trigger trg_vincular_cuota_reparto
  before insert or update of estado, sesion_id, socio_id on public.reservas
  for each row execute function public.vincular_cuota_reparto();

-- La regla de «cancelar tarde gasta la clase» es la de la cuota que PAGA la reserva: con reparto, la vinculada; sin
-- vincular, nunca la de una cuota repartida.
create or replace function public.cancelacion_gasta_clase_de_cuota(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_reserva_id text)
returns boolean
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1
      from public.suscripciones as s
      join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
      left join public.reservas as res on res.id = p_reserva_id and res.studio_id = p_studio_id
     where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
       and p.tipo = 'MENSUAL'
       and p.cancelacion_tardia_gasta_clase
       and case when res.cuota_suscripcion_id is not null then s.id = res.cuota_suscripcion_id
                else p.reparto_sesiones is null
                     and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
                     and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id) end
  )
  and not exists (
    select 1 from public.recuperaciones as rc
     where rc.studio_id = p_studio_id and rc.usada_en_reserva_id = p_reserva_id and rc.estado = 'USADA'
  );
$function$;

-- Parches sobre las funciones VIVAS (ver 20261216230000): cada ancla, el número exacto de veces o falla entera.
do $$
declare
  v_def text;
  v_o record;
  v_veces int;
  c_cuenta constant text := $s$(r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or (r.estado = 'CANCELADA'$s$;
  c_cuenta_nueva constant text := $s$r.cuota_suscripcion_id is null and (r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or (r.estado = 'CANCELADA'$s$;
begin
  for v_o in
    select * from (values
      -- Máximo mensual: con cuota repartida manda su saldo; y lo que paga ella no cuenta para el máximo de otra cuota.
      (1, 'public.calcular_excede_limite_mensual(text,text,text,timestamp with time zone)', c_cuenta, c_cuenta_nueva, 1),
      (2, 'public.calcular_excede_limite_mensual(text,text,text,timestamp with time zone)',
          $a$  select p.id, p.limite_mensual into v_plan, v_limite$a$,
          $n$  declare v_reparto record;
  begin
    select * into v_reparto from public.elegir_grupo_de_cuota(p_studio_id, p_socio_id, p_tipo_clase_id, p_inicio);
    if v_reparto.aplica then
      return v_reparto.suscripcion_id is null;
    end if;
  end;

  select p.id, p.limite_mensual into v_plan, v_limite$n$, 1),
      (3, 'public.calcular_excede_limite_semanal(text,text,text,timestamp with time zone)', c_cuenta, c_cuenta_nueva, 2),
      (4, 'public.calcular_excede_limite_semanal(text,text,text,timestamp with time zone)',
          $a$  v_semana_ini := date_trunc('week', p_inicio at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';$a$,
          $n$  if (select e.aplica from public.elegir_grupo_de_cuota(p_studio_id, p_socio_id, p_tipo_clase_id, p_inicio) as e) then
    return query select false, false;
    return;
  end if;
  v_semana_ini := date_trunc('week', p_inicio at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';$n$, 1),
      (5, 'public.cuota_cubre_plaza_fija(text,text,text,date,boolean)',
          $a$pt.tipo = 'MENSUAL'$a$, $n$pt.tipo = 'MENSUAL' and pt.reparto_sesiones is null$n$, 1),
      (6, 'public.plazas_fijas_sin_materializar(integer)',
          $a$join planes_tarifa pt on pt.id = su.plan_id and pt.tipo = 'MENSUAL'$a$,
          $n$join planes_tarifa pt on pt.id = su.plan_id and pt.tipo = 'MENSUAL' and pt.reparto_sesiones is null$n$, 1)
    ) as t(n, firma, antes, ahora, veces)
    order by n
  loop
    v_def := pg_get_functiondef(v_o.firma::regprocedure);
    if position(v_o.ahora in v_def) > 0 then
      continue; -- ya aplicada
    end if;
    v_veces := (length(v_def) - length(replace(v_def, v_o.antes, ''))) / length(v_o.antes);
    if v_veces <> v_o.veces then
      raise exception 'parche % de %: se esperaban % coincidencias y hay %', v_o.n, v_o.firma, v_o.veces, v_veces;
    end if;
    execute replace(v_def, v_o.antes, v_o.ahora);
  end loop;
end $$;
