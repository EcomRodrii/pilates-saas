-- ROOM 58 · Mensualidades: baja con preaviso, lista de espera de la cuota y capacidad compartida entre cuotas.
--
-- Va apilada sobre el máximo de altas por cuota (`20261217100000_cupo_altas_tarifa.sql`) y lo REUTILIZA: la plaza de la
-- cuota (`tarifa_altas_plazas`) sigue siendo la reserva de un alta en camino. Lo único que se toca de ese motor son tres
-- anclas exactas (parches del final, que fallan enteros si no encuentran su ancla): que una tarifa con capacidad
-- compartida también reserve y que su red de seguridad (trigger) la compruebe.
--
-- Supresión (RGPD): CONSERVAR `tarifa_espera`. Cada fila solo lleva el id de la ficha, la tarifa, el estado y fechas: ni
-- nombre, ni correo, ni teléfono. `anonimizar_socio` no la toca (y no se recrea esa función aquí). Una ficha de baja o
-- anonimizada (`socios.activo = false`) NUNCA recibe una oferta ni ocupa un hueco de la cola (`tarifa_espera_ofrecer`), y el
-- barrido borra las filas ya cerradas (COMPRADA, EXPIRADA, CANCELADA) pasados 90 días.
--
-- Todo es opt-in y apagado de serie: `baja_preaviso_dias` NULL, `controla_capacidad` false, `margen_plazas_por_clase` sin
-- fila. Ninguna tarifa existente cambia de comportamiento.
--
-- ═══ 1 · Baja con preaviso ═══════════════════════════════════════════════════════════════════════════════════════════
-- Cómo se computa el límite (todo en hora del estudio, `hoy_estudio()` = Europe/Madrid):
--   siguiente cobro   = `fecha_fin` + 1 día (la cuota cubre HASTA `fecha_fin`; la renovación es el día siguiente).
--                       Con cobro el día 1, `fecha_fin` es el último día del mes y el siguiente cobro es el día 1.
--   fecha límite      = siguiente cobro − N días (calendario, no «laborables»). El propio día límite SÍ entra en plazo:
--                       7 días de preaviso = 7 días exactos (pedir el 25/01 un cobro del 01/02 entra; el 26/01 no).
--   en plazo          → la baja es efectiva en `fecha_fin` (el último día pagado): no hay más cobro.
--   fuera de plazo    → se aplica el siguiente ciclo: se cobra UNA vez el cobro que ya no se puede evitar y la baja es
--                       efectiva al final de ESE periodo (`fin_periodo_de_cuota`, que respeta meses cortos).
--   La plaza no se libera antes de la baja efectiva: la suscripción sigue ACTIVA hasta que el cron de renovaciones la
--   cancela (`baja_al_vencer`), y solo entonces cuenta como libre (cupo, lista de espera, capacidad).
--   Reintentos: pedir otra vez NO mueve la fecha ya fijada (si no, un reintento tardío pasaría de «en plazo» a «fuera»).
--   Cobro pendiente: no se perdona. Se enseña, y el recibo sigue su curso (dunning) aunque la baja sea efectiva.

set lock_timeout = '5s';

alter table public.planes_tarifa add column if not exists baja_preaviso_dias integer;
alter table public.planes_tarifa drop constraint if exists planes_tarifa_baja_preaviso_dias_check;
alter table public.planes_tarifa add constraint planes_tarifa_baja_preaviso_dias_check check (
  baja_preaviso_dias is null or (baja_preaviso_dias between 1 and 60 and tipo = 'MENSUAL')
) not valid;
alter table public.planes_tarifa validate constraint planes_tarifa_baja_preaviso_dias_check;
comment on column public.planes_tarifa.baja_preaviso_dias is
  'Cuota MENSUAL: días de preaviso antes del siguiente cobro para que una baja sea efectiva a fin del periodo en curso. NULL = apagado (la baja programada de siempre).';

alter table public.suscripciones
  add column if not exists baja_efectiva_en date,
  add column if not exists baja_solicitada_en timestamptz;
comment on column public.suscripciones.baja_efectiva_en is
  'Último día de la cuota si se dio de baja con preaviso. Con la baja fuera de plazo es posterior a fecha_fin: la cuota se renueva UNA vez y se cancela al llegar aquí.';

-- Primer día del periodo de cobro que acaba en `p_fin` (el del último cobro hecho).
create or replace function public.inicio_periodo_de_cuota(p_fin date)
returns date
language sql
immutable
set search_path to 'pg_temp'
as $function$
  select case when extract(day from p_fin + 1) = 1
              then date_trunc('month', p_fin)::date
              else ((p_fin - interval '1 month')::date + 1) end;
$function$;

create or replace function public.baja_preaviso_evaluar(p_studio_id text, p_suscripcion_id text, p_hoy date default null)
returns table (
  aplica boolean, preaviso_dias integer, siguiente_cobro date, fecha_limite date, en_plazo boolean,
  fecha_efectiva date, ultimo_cobro date, cobro_pendiente boolean, ya_programada boolean)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  s public.suscripciones%rowtype;
  p public.planes_tarifa%rowtype;
  v_hoy date := coalesce(p_hoy, public.hoy_estudio());
  v_fin date;
  v_sig date;
  v_lim date;
  v_plazo boolean;
  v_efectiva date;
begin
  select * into s from public.suscripciones where id = p_suscripcion_id and studio_id = p_studio_id;
  select * into p from public.planes_tarifa where id = s.plan_id and studio_id = p_studio_id;
  if s.id is null or p.id is null or p.tipo <> 'MENSUAL' or p.baja_preaviso_dias is null
     or s.estado <> 'ACTIVA' or s.fecha_fin is null then
    return query select false, null::int, null::date, null::date, null::boolean, null::date, null::date, false, false;
    return;
  end if;
  v_fin := s.fecha_fin::date;
  v_sig := v_fin + 1;
  v_lim := v_sig - p.baja_preaviso_dias;
  if s.baja_efectiva_en is not null then
    v_efectiva := s.baja_efectiva_en;
    v_plazo := v_efectiva <= v_fin;
  elsif s.baja_al_vencer then
    -- Baja programada ANTES de activar el preaviso: se respeta tal cual, nunca empeora.
    v_efectiva := v_fin;
    v_plazo := true;
  else
    v_plazo := v_hoy <= v_lim;
    v_efectiva := case when v_plazo then v_fin
      else public.fin_periodo_de_cuota(s.fecha_inicio::date, v_fin, v_sig, s.cuota_ventana_desde, s.cuota_ventana_hasta) end;
  end if;
  return query select true, p.baja_preaviso_dias, v_sig, v_lim, v_plazo, v_efectiva,
    case when v_plazo then public.inicio_periodo_de_cuota(v_fin) else v_sig end,
    exists (select 1 from public.recibos r where r.suscripcion_id = s.id and r.studio_id = s.studio_id
             and r.estado in ('PENDIENTE', 'EN_CURSO')),
    (s.baja_efectiva_en is not null or s.baja_al_vencer);
end;
$function$;

-- Fija la baja con preaviso. Idempotente: si ya está fijada no se mueve (un reintento no puede sacarla de plazo).
create or replace function public.baja_preaviso_programar(p_studio_id text, p_suscripcion_id text, p_hoy date default null)
returns table (
  aplica boolean, preaviso_dias integer, siguiente_cobro date, fecha_limite date, en_plazo boolean,
  fecha_efectiva date, ultimo_cobro date, cobro_pendiente boolean, ya_programada boolean)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  s public.suscripciones%rowtype;
  e record;
begin
  select * into s from public.suscripciones where id = p_suscripcion_id and studio_id = p_studio_id for update;
  if s.id is null then raise exception 'SUSCRIPCION_NO_ENCONTRADA'; end if;
  select * into e from public.baja_preaviso_evaluar(p_studio_id, p_suscripcion_id, p_hoy);
  if not e.aplica then raise exception 'PREAVISO_NO_APLICA'; end if;
  if s.baja_efectiva_en is null then
    update public.suscripciones
       set baja_efectiva_en = e.fecha_efectiva, baja_solicitada_en = coalesce(baja_solicitada_en, now()),
           baja_al_vencer = (e.fecha_efectiva <= s.fecha_fin::date)
     where id = s.id;
  end if;
  return query select * from public.baja_preaviso_evaluar(p_studio_id, p_suscripcion_id, p_hoy);
end;
$function$;

-- Quita la baja (vuelve a renovar). Vale también para una baja fuera de plazo todavía por llegar.
create or replace function public.baja_preaviso_revocar(p_studio_id text, p_suscripcion_id text)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (
    update public.suscripciones set baja_al_vencer = false, baja_efectiva_en = null, baja_solicitada_en = null
     where id = p_suscripcion_id and studio_id = p_studio_id and estado = 'ACTIVA'
       and (baja_al_vencer or baja_efectiva_en is not null)
    returning 1
  ) select exists (select 1 from u);
$function$;

-- Red de seguridad de TODAS las vías de escritura de la baja y de la renovación.
create or replace function public.suscripciones_baja_preaviso_trg()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  -- Quitar la baja (la ficha, «mantener cuota») limpia también la fecha.
  if old.baja_al_vencer and not new.baja_al_vencer and new.fecha_fin is not distinct from old.fecha_fin then
    new.baja_efectiva_en := null;
    new.baja_solicitada_en := null;
    return new;
  end if;
  -- Con el preaviso activo, un cliente del panel no puede marcar la baja a mano saltándose el cómputo: pasa por la ruta.
  if new.baja_al_vencer and not old.baja_al_vencer and new.baja_efectiva_en is null
     and coalesce(auth.role(), '') = 'authenticated'
     and exists (select 1 from public.planes_tarifa p where p.id = new.plan_id and p.studio_id = new.studio_id
                  and p.baja_preaviso_dias is not null) then
    raise exception 'BAJA_PREAVISO_USAR_RUTA';
  end if;
  -- Renovación o prórroga (misma fila, otro `fecha_fin`). Se decide por POSICIÓN y no por fecha exacta: la renovación real
  -- calcula su `fecha_fin` en TypeScript (día 29-31, cobro día 1, periodicidad, congelaciones) y puede no coincidir con la
  -- fecha que calculó SQL. Si la baja aún estaba por delante y la renovación la alcanza, esa renovación era la inevitable:
  -- la baja pasa a cumplirse al final de lo ya cobrado. Si la fila ya estaba en/más allá de la fecha de baja, se renovó
  -- voluntariamente y la baja ya no vale.
  if new.baja_efectiva_en is not null and new.fecha_fin::date is distinct from old.fecha_fin::date then
    if old.fecha_fin::date < new.baja_efectiva_en and new.fecha_fin::date >= new.baja_efectiva_en then
      new.baja_al_vencer := true;
      new.baja_efectiva_en := new.fecha_fin::date;
    elsif old.fecha_fin::date >= new.baja_efectiva_en then
      new.baja_efectiva_en := null;
      new.baja_solicitada_en := null;
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_suscripciones_baja_preaviso on public.suscripciones;
create trigger trg_suscripciones_baja_preaviso
  before update of baja_al_vencer, baja_efectiva_en, fecha_fin on public.suscripciones
  for each row execute function public.suscripciones_baja_preaviso_trg();

-- ═══ 2 · Capacidad compartida entre cuotas ═══════════════════════════════════════════════════════════════════════════
-- Fusión 4 (2 Yoga + 2 Fuerza), Mix 4 (2 Reformer + 2 a elegir Yoga/Fuerza) y Fuerza 4/8 compiten por las plazas REALES
-- del mismo periodo. Una tarifa con `controla_capacidad` solo se vende si, tras venderla, TODAS las cuotas con reparto
-- siguen cabiendo en el calendario publicado.
--
-- Modelo (cada crédito se cuenta UNA vez):
--   oferta(t)   = Σ sesiones no canceladas del tipo t en la ventana de max(0, aforo − margen − plazas fijas de esa sesión)
--   demanda     = por cada alta (ACTIVA/PAUSADA) o reserva en camino de una cuota con reparto, cada grupo (n sesiones,
--                 tipos permitidos) prorrateado por los días de su periodo que caen en la ventana (hacia arriba:
--                 nunca se subestima). Las cuotas que se renuevan siguen contando en los periodos siguientes; las que
--                 tienen baja efectiva antes, no.
--   cabe        ⇔ para TODO subconjunto S de tipos: Σ demanda de los grupos cuyos tipos ⊆ S  ≤  Σ oferta(t∈S)
--                 (condición de Hall: es exactamente «existe un reparto de cada crédito flexible en una actividad
--                 permitida sin pasar de la oferta de ninguna»).
--   Plazas fijas: se descuentan de la OFERTA (ocupan una plaza de la sesión) y no se vuelven a contar como demanda de
--   crédito: una cuota con reparto no cubre clase fija, así que nadie se cuenta dos veces.
--   Sin calendario publicado en la ventana (ninguna sesión) NO se inventa una estimación: la ventana queda «no
--   verificable» y se dice; la venta no se bloquea por lo que no se puede comprobar, pero tampoco se da por probada.
--   Se mira la ventana del alta y la de su primera renovación: vender hoy lo que no podrá renovarse no vale.
--   El cierre manual (`activo`) es otro interruptor y esto nunca lo escribe.

alter table public.planes_tarifa add column if not exists controla_capacidad boolean not null default false;
alter table public.planes_tarifa drop constraint if exists planes_tarifa_controla_capacidad_check;
alter table public.planes_tarifa add constraint planes_tarifa_controla_capacidad_check check (
  not controla_capacidad or (tipo = 'MENSUAL' and reparto_sesiones is not null)
) not valid;
alter table public.planes_tarifa validate constraint planes_tarifa_controla_capacidad_check;
comment on column public.planes_tarifa.controla_capacidad is
  'Cuota con reparto por actividad: solo se vende si todas las cuotas con reparto siguen cabiendo en las plazas reales del calendario.';

-- Plazas por clase que se guardan para recuperaciones y clases sueltas (todas las cuotas del estudio las respetan).
create table if not exists public.capacidad_cuotas_config (
  studio_id text primary key references public.studios(id) on delete cascade,
  margen_plazas_por_clase integer not null default 0 check (margen_plazas_por_clase between 0 and 50),
  updated_at timestamptz not null default now()
);
alter table public.capacidad_cuotas_config enable row level security;
revoke all on public.capacidad_cuotas_config from anon, authenticated;
drop policy if exists exige_doble_factor on public.capacidad_cuotas_config;
create policy exige_doble_factor on public.capacidad_cuotas_config as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Demanda de UNA cuota con reparto en la ventana [p_desde, p_hasta], por grupo. Proyecta los periodos futuros mientras la
-- cuota siga renovándose (sin baja efectiva antes de ese periodo).
create or replace function public.capacidad_demanda_de_cuota(
  p_inicio date, p_fin date, p_ventana_desde date, p_ventana_hasta date, p_baja_hasta date, p_reparto jsonb,
  p_desde date, p_hasta date)
returns table (grupo_id text, sesiones integer, tipos text[])
language plpgsql
immutable
set search_path to 'pg_temp'
as $function$
#variable_conflict use_column
declare
  v_ini date := p_inicio;
  v_fin date := p_fin;
  v_prev date;
  v_od integer;
  v_pd integer;
  g jsonb;
  v_total jsonb := '{}'::jsonb;
  v_n integer;
  v_guard integer := 0;
begin
  if p_reparto is null then return; end if;
  if v_fin is null then return; end if;
  loop
    v_guard := v_guard + 1;
    exit when v_guard > 60 or v_ini > p_hasta;
    if v_fin >= p_desde then
      v_od := (least(v_fin, p_hasta) - greatest(v_ini, p_desde) + 1);
      v_pd := (v_fin - v_ini + 1);
      if v_od > 0 and v_pd > 0 then
        for g in select * from jsonb_array_elements(p_reparto) loop
          v_n := ceil(((g ->> 'sesiones')::numeric) * least(v_od, v_pd) / v_pd)::int;
          v_total := jsonb_set(v_total, array[g ->> 'id'], to_jsonb(coalesce((v_total ->> (g ->> 'id'))::int, 0) + v_n));
        end loop;
      end if;
    end if;
    -- ¿Se renueva? Solo si no hay baja efectiva en o antes de este periodo.
    exit when p_baja_hasta is not null and p_baja_hasta <= v_fin;
    v_prev := v_fin;
    v_fin := public.fin_periodo_de_cuota(p_inicio, p_fin, v_prev + 1, p_ventana_desde, p_ventana_hasta);
    v_ini := v_prev + 1;
  end loop;
  return query
    select x ->> 'id', coalesce((v_total ->> (x ->> 'id'))::int, 0),
           array(select jsonb_array_elements_text(x -> 'tipos'))
      from jsonb_array_elements(p_reparto) as x
     where coalesce((v_total ->> (x ->> 'id'))::int, 0) > 0;
end;
$function$;

-- Las sesiones de la ventana con sus plazas fijas (las de ESA sesión: mismo tipo, sala, día de la semana y hora local,
-- vigentes ese día). Una plaza fija ocupa una plaza de la sesión: se descuenta de la oferta, nunca se cuenta como demanda.
create or replace function public.capacidad_sesiones(p_studio_id text, p_desde date, p_hasta date)
returns table (tipo_clase_id text, sesion_id text, aforo integer, fijas integer)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select se.tipo_clase_id, se.id, se.aforo_maximo,
         (select count(*)::int from public.plazas_fijas pf
           where pf.studio_id = se.studio_id and pf.estado = 'ACTIVA' and (pf.tipo_clase_id is null or pf.tipo_clase_id = se.tipo_clase_id)
             and pf.sala_id is not distinct from se.sala_id
             and pf.dia_semana = extract(dow from (se.inicio at time zone 'Europe/Madrid'))
             and pf.hora_inicio = (se.inicio at time zone 'Europe/Madrid')::time
             and pf.vigencia_desde <= (se.inicio at time zone 'Europe/Madrid')::date
             and (pf.vigencia_hasta is null or pf.vigencia_hasta >= (se.inicio at time zone 'Europe/Madrid')::date))
    from public.sesiones se
   where se.studio_id = p_studio_id and coalesce(se.cancelada, false) = false and se.tipo_clase_id is not null
     and (se.inicio at time zone 'Europe/Madrid')::date between p_desde and p_hasta;
$function$;

-- Diagnóstico de una ventana: una fila por actividad (oferta, demanda que solo puede ir ahí, margen) y, si no cabe, la
-- combinación de actividades que revienta. `p_plan_extra` = contar UNA alta más de esa tarifa (todavía sin reserva).
-- `p_excluir_reserva`: ignora una reserva concreta. Solo lectura, sin tablas temporales.
create or replace function public.capacidad_ventana(
  p_studio_id text, p_desde date, p_hasta date, p_plan_extra text default null, p_excluir_reserva uuid default null)
returns table (
  tipo_clase_id text, tipo_nombre text, sesiones integer, plazas_aforo integer, plazas_fijas integer, margen integer,
  oferta integer, demanda_solo_aqui integer, cabe boolean, bloqueo text, hay_calendario boolean)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  v_margen integer := coalesce((select c.margen_plazas_por_clase from public.capacidad_cuotas_config c where c.studio_id = p_studio_id), 0);
  v_tipos text[];
  v_k integer;
  v_oferta integer[];
  v_masks integer[];
  v_ns integer[];
  v_s integer;
  v_i integer;
  v_sum_dem integer;
  v_sum_of integer;
  v_peor text := null;
  v_hay boolean;
  v_exceso integer := -1;
begin
  -- Actividades en juego: las de todas las cuotas con reparto del estudio (también las que no controlan capacidad
  -- ocupan plazas).
  select coalesce(array_agg(distinct t.tipo order by t.tipo), '{}') into v_tipos
    from public.planes_tarifa p
    cross join lateral (select jsonb_array_elements_text(g -> 'tipos') as tipo from jsonb_array_elements(p.reparto_sesiones) g) t
   where p.studio_id = p_studio_id and p.tipo = 'MENSUAL' and p.reparto_sesiones is not null;
  v_k := coalesce(array_length(v_tipos, 1), 0);
  if v_k = 0 or v_k > 12 then return; end if;

  v_oferta := array(
    select coalesce((select sum(greatest(0, x.aforo - v_margen - x.fijas))::int from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x
                      where x.tipo_clase_id = t), 0)
      from unnest(v_tipos) with ordinality as u(t, o) order by o);
  v_hay := exists (select 1 from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x where x.tipo_clase_id = any (v_tipos));

  -- Demanda por grupo → máscara de actividades permitidas.
  select coalesce(array_agg(m), '{}'), coalesce(array_agg(n), '{}') into v_masks, v_ns from (
    select (select coalesce(sum(1 << (array_position(v_tipos, ty) - 1)), 0)
              from unnest(d.tipos) as ty where array_position(v_tipos, ty) is not null)::int as m,
           sum(d.sesiones)::int as n
      from (
        -- Altas vigentes
        select x.*
          from public.suscripciones s
          join public.planes_tarifa p on p.id = s.plan_id and p.studio_id = s.studio_id
          cross join lateral public.capacidad_demanda_de_cuota(
            public.inicio_periodo_de_cuota(s.fecha_fin::date), s.fecha_fin::date,
            s.cuota_ventana_desde, s.cuota_ventana_hasta,
            case when s.baja_al_vencer then s.fecha_fin::date else s.baja_efectiva_en end,
            p.reparto_sesiones, p_desde, p_hasta) as x
         where s.studio_id = p_studio_id and s.estado in ('ACTIVA', 'PAUSADA') and p.tipo = 'MENSUAL'
           and p.reparto_sesiones is not null and s.fecha_fin is not null
        union all
        -- Altas en camino (cobro abierto / venta del mostrador pendiente) que todavía no son suscripción
        select x.*
          from public.tarifa_altas_plazas z
          join public.planes_tarifa p on p.id = z.plan_id and p.studio_id = z.studio_id
          cross join lateral public.capacidad_demanda_de_cuota(
            z.periodo_desde, z.periodo_hasta, null, null, null, p.reparto_sesiones, p_desde, p_hasta) as x
         where z.studio_id = p_studio_id and z.estado = 'RESERVADA' and z.periodo_desde is not null and p.reparto_sesiones is not null
           and (p_excluir_reserva is null or z.id <> p_excluir_reserva)
           and not exists (select 1 from public.suscripciones s2 where s2.id = z.suscripcion_id)
        union all
        -- La alta candidata (todavía sin reserva): sus grupos enteros en esta ventana.
        select g ->> 'id', (g ->> 'sesiones')::int, array(select jsonb_array_elements_text(g -> 'tipos'))
          from public.planes_tarifa p cross join lateral jsonb_array_elements(p.reparto_sesiones) g
         where p_plan_extra is not null and p.id = p_plan_extra and p.studio_id = p_studio_id
      ) as d
     group by 1
  ) q;

  -- Hall: para cada subconjunto no vacío S de actividades, demanda de los grupos ⊆ S contra la oferta de S.
  for v_s in 1 .. (1 << v_k) - 1 loop
    v_sum_dem := 0;
    for v_i in 1 .. coalesce(array_length(v_masks, 1), 0) loop
      if v_masks[v_i] <> 0 and (v_masks[v_i] & ~v_s) = 0 then v_sum_dem := v_sum_dem + v_ns[v_i]; end if;
    end loop;
    v_sum_of := 0;
    for v_i in 1 .. v_k loop
      if (v_s & (1 << (v_i - 1))) <> 0 then v_sum_of := v_sum_of + v_oferta[v_i]; end if;
    end loop;
    if v_sum_dem - v_sum_of > v_exceso then
      v_exceso := v_sum_dem - v_sum_of;
      if v_exceso > 0 then
        select string_agg(coalesce(tc.nombre, ty.t), ' + ' order by ty.o) into v_peor
          from unnest(v_tipos) with ordinality as ty(t, o) left join public.tipos_clase tc on tc.id = ty.t and tc.studio_id = p_studio_id
         where (v_s & (1 << (ty.o::int - 1))) <> 0;
        v_peor := format('%s: hacen falta %s sesiones y hay %s plazas', v_peor, v_sum_dem, v_sum_of);
      end if;
    end if;
  end loop;

  return query
  select t.t, coalesce(tc.nombre, t.t),
         (select count(*)::int from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x where x.tipo_clase_id = t.t),
         (select coalesce(sum(x.aforo), 0)::int from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x where x.tipo_clase_id = t.t),
         (select coalesce(sum(x.fijas), 0)::int from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x where x.tipo_clase_id = t.t),
         v_margen, v_oferta[t.o::int],
         (select coalesce(sum(v_ns[i]), 0)::int from generate_subscripts(v_masks, 1) i where v_masks[i] = (1 << (t.o::int - 1))),
         (v_exceso <= 0 or not v_hay), case when v_hay and v_exceso > 0 then v_peor else null end, v_hay
    from unnest(v_tipos) with ordinality as t(t, o)
    left join public.tipos_clase tc on tc.id = t.t and tc.studio_id = p_studio_id
   order by t.o;
end;
$function$;

-- Las dos ventanas que se miran al vender: el primer periodo del alta (de hoy a su fin) y el de su primera renovación.
create or replace function public.capacidad_ventanas_de_alta(p_studio_id text, p_hoy date default null)
returns table (n integer, desde date, hasta date)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  v_hoy date := coalesce(p_hoy, public.hoy_estudio());
  v_dia1 boolean := coalesce((select s.cobro_dia_1_activo from public.studios s where s.id = p_studio_id), false);
  v_fin1 date;
  v_fin2 date;
begin
  if v_dia1 then
    v_fin1 := (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date;
    v_fin2 := (date_trunc('month', v_fin1 + 1) + interval '1 month - 1 day')::date;
  else
    v_fin1 := (v_hoy + interval '1 month')::date - 1;
    v_fin2 := (v_fin1 + interval '1 month')::date;
  end if;
  return query select 1, v_hoy, v_fin1 union all select 2, v_fin1 + 1, v_fin2;
end;
$function$;

alter table public.tarifa_altas_plazas add column if not exists periodo_desde date, add column if not exists periodo_hasta date;
create or replace function public.tarifa_altas_plazas_periodo_trg()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.periodo_desde is null then
    select v.desde, v.hasta into new.periodo_desde, new.periodo_hasta from public.capacidad_ventanas_de_alta(new.studio_id) v where v.n = 1;
  end if;
  return new;
end;
$function$;
drop trigger if exists trg_tarifa_altas_plazas_periodo on public.tarifa_altas_plazas;
create trigger trg_tarifa_altas_plazas_periodo before insert on public.tarifa_altas_plazas
  for each row execute function public.tarifa_altas_plazas_periodo_trg();

-- ¿Cabe esta tarifa en el calendario? `p_candidata`: contar una alta MÁS de la tarifa (todavía sin reserva).
-- verificable=false: algún periodo no tiene calendario publicado, y no se inventa uno.
create or replace function public.capacidad_comprobar(
  p_studio_id text, p_plan_id text, p_candidata boolean default true, p_excluir_reserva uuid default null)
returns table (cabe boolean, verificable boolean, bloqueo text)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  w record;
  c record;
  v_cabe boolean := true;
  v_verif boolean := true;
  v_bloqueo text := null;
  v_hay boolean;
  v_vistas integer;
begin
  if not coalesce((select controla_capacidad from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id), false) then
    return query select true, true, null::text;
    return;
  end if;
  for w in select * from public.capacidad_ventanas_de_alta(p_studio_id) order by n loop
    select bool_or(v.hay_calendario), count(*) into v_hay, v_vistas
      from public.capacidad_ventana(p_studio_id, w.desde, w.hasta, case when p_candidata then p_plan_id end, p_excluir_reserva) v;
    if coalesce(v_vistas, 0) = 0 or not coalesce(v_hay, false) then v_verif := false; continue; end if;
    select * into c from public.capacidad_ventana(p_studio_id, w.desde, w.hasta, case when p_candidata then p_plan_id end, p_excluir_reserva) v
      where not v.cabe limit 1;
    if found then
      v_cabe := false;
      v_bloqueo := coalesce(v_bloqueo || E'\n', '') || format('%s (%s a %s): %s', case w.n when 1 then 'Este periodo' else 'La renovación' end, w.desde, w.hasta, c.bloqueo);
    end if;
  end loop;
  return query select v_cabe, v_verif, v_bloqueo;
end;
$function$;

create or replace function public.capacidad_exigir(p_plan_id text, p_studio_id text, p_excluir_reserva uuid default null, p_candidata boolean default false)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  r record;
begin
  if not coalesce((select controla_capacidad from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id), false) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('capacidad:' || p_studio_id, 0));
  select * into r from public.capacidad_comprobar(p_studio_id, p_plan_id, p_candidata, p_excluir_reserva);
  if not r.cabe then
    raise exception 'CAPACIDAD_LLENA' using detail = r.bloqueo;
  end if;
end;
$function$;

-- Lo que enseña el panel y decide la lista de espera: ¿se puede comprar ahora esta tarifa y, si no, por qué?
create or replace function public.tarifa_disponibilidad(p_studio_id text, p_plan_id text)
returns table (
  existe boolean, cerrada_a_mano boolean, completa boolean, motivo text, cupo_maximo integer, cupo_ocupadas integer,
  cupo_reservadas integer, cupo_quedan integer, capacidad_controlada boolean, capacidad_cabe boolean,
  capacidad_verificable boolean, capacidad_bloqueo text)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  p public.planes_tarifa%rowtype;
  o record;
  c record;
  v_quedan integer;
  v_motivos text[] := '{}';
begin
  select * into p from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id;
  if p.id is null then
    return query select false, false, false, null::text, null::int, null::int, null::int, null::int, false, true, true, null::text;
    return;
  end if;
  select * into o from public.tarifa_altas_ocupacion(p_plan_id, p_studio_id);
  if p.max_altas_activas is not null then
    v_quedan := greatest(0, p.max_altas_activas - coalesce(o.vigentes, 0) - coalesce(o.reservadas, 0));
    if v_quedan = 0 then
      v_motivos := v_motivos || format('máximo de altas alcanzado (%s de %s, %s en camino)', o.vigentes, p.max_altas_activas, o.reservadas);
    end if;
  end if;
  select * into c from public.capacidad_comprobar(p_studio_id, p_plan_id, true, null);
  if not c.cabe then v_motivos := v_motivos || ('sin plazas en el calendario: ' || c.bloqueo); end if;
  return query select true, not p.activo, (cardinality(v_motivos) > 0), array_to_string(v_motivos, '; '),
    p.max_altas_activas, o.vigentes, o.reservadas, v_quedan, p.controla_capacidad, c.cabe, c.verificable, c.bloqueo;
end;
$function$;

-- ═══ 3 · Lista de espera de la mensualidad (distinta de la de clase: va por TARIFA) ═══════════════════════════════════
-- · Alta sin duplicados: una persona solo puede estar una vez ESPERANDO/OFRECIDA por tarifa (índice único parcial).
-- · Solo se apunta quien no puede comprar ahora (completa) y la tarifa no está cerrada a mano: la lista de espera nunca
--   abre una tarifa cerrada (`activo`), ni la oferta se emite si está cerrada.
-- · Ofrecer revalida el cupo y la capacidad en vivo bajo el candado; una oferta tiene plazo (OFRECIDA → EXPIRADA) y cuenta
--   como plaza blanda mientras corre para no ofrecer la misma plaza a dos personas. Comprar vuelve a revalidar.
-- · El aviso se reclama con compare-and-set (`aviso_reclamado_en`) y se marca al enviarse: un reintento o dos procesos no
--   duplican el aviso.
create table if not exists public.tarifa_espera (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null references public.studios(id) on delete cascade,
  plan_id text not null references public.planes_tarifa(id) on delete cascade,
  socio_id text not null references public.socios(id) on delete cascade,
  estado text not null default 'ESPERANDO' check (estado in ('ESPERANDO', 'OFRECIDA', 'COMPRADA', 'EXPIRADA', 'CANCELADA')),
  sin_cobro_automatico boolean not null default false,
  creada_en timestamptz not null default now(),
  oferta_n integer not null default 0,
  oferta_creada_en timestamptz,
  oferta_expira_en timestamptz,
  aviso_reclamado_en timestamptz,
  avisada_en timestamptz,
  suscripcion_id text,
  updated_at timestamptz not null default now()
);
create unique index if not exists uq_tarifa_espera_viva on public.tarifa_espera (plan_id, socio_id) where estado in ('ESPERANDO', 'OFRECIDA');
create index if not exists idx_tarifa_espera_cola on public.tarifa_espera (plan_id, creada_en) where estado in ('ESPERANDO', 'OFRECIDA');
alter table public.tarifa_espera enable row level security;
revoke all on public.tarifa_espera from anon, authenticated;
drop policy if exists exige_doble_factor on public.tarifa_espera;
create policy exige_doble_factor on public.tarifa_espera as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

create or replace function public.tarifa_espera_apuntar(p_studio_id text, p_plan_id text, p_socio_id text, p_sin_cobro_automatico boolean default false)
returns table (id uuid, estado text, posicion integer, nueva boolean)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  p public.planes_tarifa%rowtype;
  d record;
  v_id uuid;
  v_nueva boolean := false;
begin
  select * into p from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id for no key update;
  if p.id is null or p.tipo <> 'MENSUAL' then raise exception 'TARIFA_NO_ENCONTRADA'; end if;
  if not p.activo then raise exception 'TARIFA_CERRADA'; end if;
  if not exists (select 1 from public.socios so where so.id = p_socio_id and so.studio_id = p_studio_id) then raise exception 'SOCIA_NO_ENCONTRADA'; end if;
  if exists (select 1 from public.suscripciones s where s.plan_id = p_plan_id and s.socio_id = p_socio_id and s.estado in ('ACTIVA', 'PAUSADA')) then
    raise exception 'YA_TIENE_LA_TARIFA';
  end if;
  select e.id into v_id from public.tarifa_espera e where e.plan_id = p_plan_id and e.socio_id = p_socio_id and e.estado in ('ESPERANDO', 'OFRECIDA');
  if v_id is null then
    select * into d from public.tarifa_disponibilidad(p_studio_id, p_plan_id);
    if not d.completa then raise exception 'TARIFA_CON_PLAZAS'; end if;
    insert into public.tarifa_espera (studio_id, plan_id, socio_id, sin_cobro_automatico)
    values (p_studio_id, p_plan_id, p_socio_id, p_sin_cobro_automatico)
    on conflict (plan_id, socio_id) where estado in ('ESPERANDO', 'OFRECIDA') do nothing
    returning tarifa_espera.id into v_id;
    v_nueva := v_id is not null;
    if v_id is null then
      select e.id into v_id from public.tarifa_espera e where e.plan_id = p_plan_id and e.socio_id = p_socio_id and e.estado in ('ESPERANDO', 'OFRECIDA');
    end if;
  end if;
  return query select e.id, e.estado,
    (select count(*)::int from public.tarifa_espera x where x.plan_id = e.plan_id and x.estado in ('ESPERANDO', 'OFRECIDA') and x.creada_en <= e.creada_en),
    v_nueva
    from public.tarifa_espera e where e.id = v_id;
end;
$function$;

-- Caduca ofertas vencidas y ofrece las plazas libres a quien lleva más tiempo esperando. Devuelve las ofertas nuevas.
create or replace function public.tarifa_espera_ofrecer(p_studio_id text, p_plan_id text, p_horas integer default 24)
returns table (id uuid, socio_id text, oferta_n integer, oferta_expira_en timestamptz)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  p public.planes_tarifa%rowtype;
  d record;
  v_vivas integer;
  v_huecos integer;
begin
  select * into p from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id for no key update;
  if p.id is null then return; end if;
  -- Una oferta que caduca SIN haber llegado a avisarse (avisos apagados, canal caído…) no gasta el turno: vuelve a la cola con
  -- su posición (`creada_en`) y se ofrecerá de nuevo, ya con aviso. Solo caduca de verdad la que sí se avisó.
  update public.tarifa_espera e
     set estado = case when e.avisada_en is null then 'ESPERANDO' else 'EXPIRADA' end,
         oferta_expira_en = case when e.avisada_en is null then null else e.oferta_expira_en end,
         aviso_reclamado_en = null, updated_at = now()
   where e.plan_id = p_plan_id and e.estado = 'OFRECIDA' and e.oferta_expira_en <= now();
  -- Una tarifa cerrada a mano no ofrece nada: la lista no la reabre.
  if not p.activo then return; end if;
  if not exists (select 1 from public.tarifa_espera e where e.plan_id = p_plan_id and e.estado = 'ESPERANDO') then return; end if;

  select * into d from public.tarifa_disponibilidad(p_studio_id, p_plan_id);
  select count(*)::int into v_vivas from public.tarifa_espera e where e.plan_id = p_plan_id and e.estado = 'OFRECIDA';
  -- Plazas libres según el cupo; sin máximo, 1 si la capacidad cabe (no hay otra forma de contarlas).
  v_huecos := case
    when d.cupo_maximo is not null then d.cupo_quedan
    when d.capacidad_controlada then (case when d.capacidad_cabe then 1 else 0 end)
    else 0 end;
  if d.capacidad_controlada and not d.capacidad_cabe then v_huecos := 0; end if;
  v_huecos := v_huecos - v_vivas;
  if v_huecos <= 0 then return; end if;

  return query
  with elegidas as (
    select e.id from public.tarifa_espera e
     where e.plan_id = p_plan_id and e.estado = 'ESPERANDO'
       and exists (select 1 from public.socios so where so.id = e.socio_id and so.activo is not false)
     order by e.creada_en, e.id limit v_huecos for update skip locked
  )
  update public.tarifa_espera e
     set estado = 'OFRECIDA', oferta_n = e.oferta_n + 1, oferta_creada_en = now(),
         oferta_expira_en = now() + make_interval(hours => p_horas), aviso_reclamado_en = null, avisada_en = null, updated_at = now()
    from elegidas
   where e.id = elegidas.id
  returning e.id, e.socio_id, e.oferta_n, e.oferta_expira_en;
end;
$function$;

-- Reclamo del aviso: solo un proceso gana; si murió sin marcar, a los 5 minutos otro puede reclamarlo.
create or replace function public.tarifa_espera_reclamar_aviso(p_id uuid)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (
    update public.tarifa_espera set aviso_reclamado_en = now()
     where id = p_id and estado = 'OFRECIDA' and avisada_en is null and oferta_expira_en > now()
       and (aviso_reclamado_en is null or aviso_reclamado_en < now() - interval '5 minutes')
    returning 1
  ) select exists (select 1 from u);
$function$;

create or replace function public.tarifa_espera_marcar_avisada(p_id uuid)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (update public.tarifa_espera set avisada_en = now() where id = p_id and avisada_en is null returning 1)
  select exists (select 1 from u);
$function$;

-- Antes de cobrar la oferta: sigue viva, es de esta persona y el cupo/capacidad siguen cabiendo (si no, vuelve a la cola).
create or replace function public.tarifa_espera_validar_compra(p_studio_id text, p_plan_id text, p_socio_id text)
returns table (ok boolean, motivo text, espera_id uuid)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  e public.tarifa_espera%rowtype;
  d record;
begin
  perform 1 from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id for no key update;
  if not found then return query select false, 'TARIFA_NO_ENCONTRADA', null::uuid; return; end if;
  select * into e from public.tarifa_espera x where x.plan_id = p_plan_id and x.studio_id = p_studio_id and x.socio_id = p_socio_id and x.estado = 'OFRECIDA';
  if e.id is null then return query select false, 'SIN_OFERTA', null::uuid; return; end if;
  if e.oferta_expira_en <= now() then
    update public.tarifa_espera set estado = 'EXPIRADA', updated_at = now() where id = e.id;
    return query select false, 'OFERTA_EXPIRADA', e.id; return;
  end if;
  select * into d from public.tarifa_disponibilidad(p_studio_id, p_plan_id);
  if d.cerrada_a_mano then return query select false, 'TARIFA_CERRADA', e.id; return; end if;
  -- Su propia oferta cuenta como una de las vivas: lo que importa es que quede hueco para ELLA.
  if (d.cupo_maximo is not null and d.cupo_quedan <= 0) or (d.capacidad_controlada and not d.capacidad_cabe) then
    update public.tarifa_espera set estado = 'ESPERANDO', oferta_creada_en = null, oferta_expira_en = null, aviso_reclamado_en = null, avisada_en = null, updated_at = now()
     where id = e.id;
    return query select false, 'YA_NO_HAY_PLAZA', e.id; return;
  end if;
  return query select true, null::text, e.id;
end;
$function$;

create or replace function public.tarifa_espera_marcar_comprada(p_studio_id text, p_plan_id text, p_socio_id text, p_suscripcion_id text)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (
    update public.tarifa_espera set estado = 'COMPRADA', suscripcion_id = p_suscripcion_id, updated_at = now()
     where studio_id = p_studio_id and plan_id = p_plan_id and socio_id = p_socio_id and estado in ('OFRECIDA', 'ESPERANDO')
    returning 1
  ) select exists (select 1 from u);
$function$;

-- Quien está en la lista y acaba comprando la cuota (por la vía que sea) sale de ella.
create or replace function public.tarifa_espera_trg_comprada()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.estado in ('ACTIVA', 'PAUSADA') and new.socio_id is not null then
    update public.tarifa_espera set estado = 'COMPRADA', suscripcion_id = new.id, updated_at = now()
     where plan_id = new.plan_id and socio_id = new.socio_id and estado in ('OFRECIDA', 'ESPERANDO');
  end if;
  return new;
end;
$function$;
drop trigger if exists trg_suscripciones_tarifa_espera_comprada on public.suscripciones;
create trigger trg_suscripciones_tarifa_espera_comprada after insert on public.suscripciones
  for each row execute function public.tarifa_espera_trg_comprada();

-- Una baja efectiva (la suscripción deja de ocupar plaza) o más capacidad reabren la cola.
create or replace function public.tarifa_espera_trg_liberacion()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_table_name = 'suscripciones' then
    if tg_op = 'UPDATE' and old.estado in ('ACTIVA', 'PAUSADA') and new.estado not in ('ACTIVA', 'PAUSADA')
       and exists (select 1 from public.tarifa_espera e where e.plan_id = old.plan_id and e.estado = 'ESPERANDO') then
      -- La espera NUNCA puede impedir la baja (la cancelación del cron): si ofrecer falla, se avisa y la baja sigue. Las filas
      -- quedan ESPERANDO y el barrido de la espera (cron) vuelve a intentarlo.
      begin
        perform public.tarifa_espera_ofrecer(old.studio_id, old.plan_id);
      exception when others then
        raise warning 'tarifa_espera_ofrecer falló al liberarse una plaza (plan %): %', old.plan_id, sqlerrm;
      end;
    end if;
    return new;
  end if;
  -- planes_tarifa: sube el máximo (o se quita), o cambia la capacidad.
  if (new.max_altas_activas is null and old.max_altas_activas is not null) or new.max_altas_activas > old.max_altas_activas
     or new.activo and not old.activo
     or exists (select 1 from public.tarifa_espera e where e.plan_id = new.id and e.estado = 'ESPERANDO') then
    begin
      perform public.tarifa_espera_ofrecer(new.studio_id, new.id);
    exception when others then
      raise warning 'tarifa_espera_ofrecer falló al reabrir la tarifa %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$function$;
drop trigger if exists trg_suscripciones_tarifa_espera on public.suscripciones;
create trigger trg_suscripciones_tarifa_espera after update of estado on public.suscripciones
  for each row execute function public.tarifa_espera_trg_liberacion();
drop trigger if exists trg_planes_tarifa_espera on public.planes_tarifa;
create trigger trg_planes_tarifa_espera after update of max_altas_activas, activo on public.planes_tarifa
  for each row execute function public.tarifa_espera_trg_liberacion();

-- ═══ 4 · Enganche con el motor del máximo de altas ═══════════════════════════════════════════════════════════════════
-- (a) `tarifa_altas_reservar` devolvía NULL («sin máximo, se vende sin reserva») también para una tarifa con capacidad
--     compartida: sin reserva, dos ventas concurrentes no se verían. Un parche de una línea, con ancla exacta.
-- (b) Se renombra a `_base` y el nombre público pasa a ser un envoltorio que toma el candado del estudio ANTES del de la
--     tarifa (mismo orden en todas las vías: evita el interbloqueo) y comprueba la capacidad con la reserva ya hecha.
do $$
declare
  v_def text;
  c_antes constant text := E'  if v_max is null then return null; end if;\n\n  select * into v_plaza';
  c_ahora constant text := E'  if v_max is null and not coalesce((select controla_capacidad from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id), false) then return null; end if;\n\n  select * into v_plaza';
  v_veces int;
begin
  if to_regprocedure('public.tarifa_altas_reservar_base(text,text,text,timestamptz,uuid)') is not null then return; end if;
  v_def := pg_get_functiondef('public.tarifa_altas_reservar(text,text,text,timestamptz,uuid)'::regprocedure);
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de tarifa_altas_reservar: se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
  alter function public.tarifa_altas_reservar(text, text, text, timestamptz, uuid) rename to tarifa_altas_reservar_base;
end $$;

create or replace function public.tarifa_altas_reservar(
  p_plan_id text, p_studio_id text, p_clave text, p_expira_en timestamptz, p_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
  v_ctrl boolean := coalesce((select controla_capacidad from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id), false);
begin
  if v_ctrl then perform pg_advisory_xact_lock(hashtextextended('capacidad:' || p_studio_id, 0)); end if;
  v_id := public.tarifa_altas_reservar_base(p_plan_id, p_studio_id, p_clave, p_expira_en, p_id);
  if v_ctrl and v_id is not null then
    -- Con la reserva ya contada: si no cabe, se deshace entera (excepción).
    perform public.capacidad_exigir(p_plan_id, p_studio_id, null, false);
  end if;
  return v_id;
end;
$function$;

-- Red de seguridad de las demás vías (ficha, importación, cambio de cuota): se comprueba DESPUÉS de insertar y bajo el
-- candado del estudio. Con el JWT del personal (todavía sin cobrar) se rechaza; con service_role el dinero ya entró y se
-- admite (el panel lo enseña como «por encima»).
create or replace function public.capacidad_trg_bloqueo()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if new.estado not in ('ACTIVA', 'PAUSADA') then return new; end if;
  if tg_op = 'UPDATE' and old.estado in ('ACTIVA', 'PAUSADA') then return new; end if;
  if not coalesce((select controla_capacidad from public.planes_tarifa where id = new.plan_id and studio_id = new.studio_id), false) then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('capacidad:' || new.studio_id, 0));
  if coalesce(auth.role(), '') = 'authenticated' and not exists (
       select 1 from public.tarifa_altas_plazas z where z.suscripcion_id = new.id and z.estado in ('RESERVADA', 'CONFIRMADA')) then
    perform public.capacidad_exigir(new.plan_id, new.studio_id, null, false);
  end if;
  return new;
end;
$function$;
-- El candado del estudio se toma ANTES que el de la tarifa (el trigger del cupo, que dispara después por su nombre).
create or replace function public.capacidad_trg_candado()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if coalesce((select controla_capacidad from public.planes_tarifa where id = new.plan_id and studio_id = new.studio_id), false) then
    perform pg_advisory_xact_lock(hashtextextended('capacidad:' || new.studio_id, 0));
  end if;
  return new;
end;
$function$;
drop trigger if exists trg_suscripciones_cap_0_candado on public.suscripciones;
create trigger trg_suscripciones_cap_0_candado before insert on public.suscripciones
  for each row execute function public.capacidad_trg_candado();
drop trigger if exists trg_suscripciones_cap_1_bloqueo on public.suscripciones;
create trigger trg_suscripciones_cap_1_bloqueo after insert or update of estado on public.suscripciones
  for each row execute function public.capacidad_trg_bloqueo();

-- ═══ Permisos: solo servidor (anon y authenticated no ejecutan nada de esto) ═══════════════════════════════════════
revoke all on function public.baja_preaviso_evaluar(text,text,date) from public, anon, authenticated;
revoke all on function public.baja_preaviso_programar(text,text,date) from public, anon, authenticated;
revoke all on function public.baja_preaviso_revocar(text,text) from public, anon, authenticated;
revoke all on function public.capacidad_ventana(text,date,date,text,uuid) from public, anon, authenticated;
revoke all on function public.capacidad_sesiones(text,date,date) from public, anon, authenticated;
revoke all on function public.capacidad_ventanas_de_alta(text,date) from public, anon, authenticated;
revoke all on function public.capacidad_comprobar(text,text,boolean,uuid) from public, anon, authenticated;
revoke all on function public.capacidad_exigir(text,text,uuid,boolean) from public, anon, authenticated;
revoke all on function public.tarifa_disponibilidad(text,text) from public, anon, authenticated;
revoke all on function public.tarifa_espera_apuntar(text,text,text,boolean) from public, anon, authenticated;
revoke all on function public.tarifa_espera_ofrecer(text,text,integer) from public, anon, authenticated;
revoke all on function public.tarifa_espera_reclamar_aviso(uuid) from public, anon, authenticated;
revoke all on function public.tarifa_espera_marcar_avisada(uuid) from public, anon, authenticated;
revoke all on function public.tarifa_espera_validar_compra(text,text,text) from public, anon, authenticated;
revoke all on function public.tarifa_espera_marcar_comprada(text,text,text,text) from public, anon, authenticated;
revoke all on function public.tarifa_altas_reservar(text,text,text,timestamptz,uuid) from public, anon, authenticated;
revoke all on function public.tarifa_altas_reservar_base(text,text,text,timestamptz,uuid) from public, anon, authenticated;
revoke all on function public.capacidad_demanda_de_cuota(date,date,date,date,date,jsonb,date,date) from public, anon, authenticated;
revoke all on function public.inicio_periodo_de_cuota(date) from public, anon, authenticated;
revoke all on function public.tarifa_espera_trg_liberacion() from public, anon, authenticated;
revoke all on function public.tarifa_espera_trg_comprada() from public, anon, authenticated;
revoke all on function public.capacidad_trg_bloqueo() from public, anon, authenticated;
revoke all on function public.capacidad_trg_candado() from public, anon, authenticated;
revoke all on function public.suscripciones_baja_preaviso_trg() from public, anon, authenticated;
revoke all on function public.tarifa_altas_plazas_periodo_trg() from public, anon, authenticated;
grant execute on function public.baja_preaviso_evaluar(text,text,date) to service_role;
grant execute on function public.baja_preaviso_programar(text,text,date) to service_role;
grant execute on function public.baja_preaviso_revocar(text,text) to service_role;
grant execute on function public.capacidad_ventana(text,date,date,text,uuid) to service_role;
grant execute on function public.capacidad_sesiones(text,date,date) to service_role;
grant execute on function public.capacidad_ventanas_de_alta(text,date) to service_role;
grant execute on function public.capacidad_comprobar(text,text,boolean,uuid) to service_role;
grant execute on function public.capacidad_exigir(text,text,uuid,boolean) to service_role;
grant execute on function public.tarifa_disponibilidad(text,text) to service_role;
grant execute on function public.tarifa_espera_apuntar(text,text,text,boolean) to service_role;
grant execute on function public.tarifa_espera_ofrecer(text,text,integer) to service_role;
grant execute on function public.tarifa_espera_reclamar_aviso(uuid) to service_role;
grant execute on function public.tarifa_espera_marcar_avisada(uuid) to service_role;
grant execute on function public.tarifa_espera_validar_compra(text,text,text) to service_role;
grant execute on function public.tarifa_espera_marcar_comprada(text,text,text,text) to service_role;
grant execute on function public.tarifa_altas_reservar(text,text,text,timestamptz,uuid) to service_role;
grant execute on function public.tarifa_altas_reservar_base(text,text,text,timestamptz,uuid) to service_role;
grant execute on function public.capacidad_demanda_de_cuota(date,date,date,date,date,jsonb,date,date) to service_role;
grant execute on function public.inicio_periodo_de_cuota(date) to service_role;
grant execute on function public.tarifa_espera_trg_liberacion() to service_role;
grant execute on function public.tarifa_espera_trg_comprada() to service_role;
grant execute on function public.capacidad_trg_bloqueo() to service_role;
grant execute on function public.capacidad_trg_candado() to service_role;
grant execute on function public.suscripciones_baja_preaviso_trg() to service_role;
grant execute on function public.tarifa_altas_plazas_periodo_trg() to service_role;
