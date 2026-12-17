-- «Máximo de altas activas» de una cuota (Paquetes → Editar tarifa → Disponibilidad).
--
-- `planes_tarifa.max_altas_activas` = NULL (de serie) → sin límite: nada de lo de abajo cambia para ninguna tarifa.
-- Solo cuotas (tipo MENSUAL). Es un cupo PERMANENTE, no el de una etapa de lanzamiento: no cuenta ventas acumuladas, cuenta
-- las altas que hay ahora.
--
-- Ocupa plaza (se cuenta en vivo, nunca en un contador):
--   · cada suscripción del plan en estado ACTIVA o PAUSADA. Una baja programada (`baja_al_vencer`) sigue ACTIVA hasta que
--     se hace efectiva; una pausa conserva la plaza (la alumna vuelve). Renovar es UPDATE de la misma fila: no ocupa otra.
--   · cada plaza RESERVADA de `tarifa_altas_plazas`: un alta que está en camino (cobro abierto en la web, venta del
--     mostrador pendiente). Al entregarse, la suscripción pasa a contar y la plaza a CONFIRMADA: nunca cuenta dos veces.
--
-- Vías (todas acaban en la misma cuenta, bajo el candado de la fila de la tarifa):
--   · Checkout, embebido/widget y TPV: reservan ANTES de crear el cobro (`tarifa_altas_reservar`) con la referencia de
--     Stripe, y la entrega confirma por esa referencia — el mismo patrón que `launch_stage_plazas`.
--   · Todo lo demás (ficha, importación, cambio de cuota…) pasa por el trigger BEFORE INSERT de suscripciones: con el
--     JWT del personal (todavía sin cobrar) se rechaza si está llena; con service_role (el dinero ya entró, o es una
--     importación) se admite: nunca se cancela ni se rechaza un cobro ya hecho.
--   · Cambiar de cuota (`cambiar_cuota_con_diferencia`) comprueba antes de crear la nueva.
--   · Reactivar a mano una suscripción CANCELADA/EXPIRADA (UPDATE de estado) cuenta como alta con el JWT del personal.
--
-- Rebajar el máximo por debajo de las altas vigentes no toca a nadie: solo bloquea las nuevas.
-- El cierre manual (`activo`) es otro interruptor y esto nunca lo escribe: una baja no reabre una tarifa cerrada.

set lock_timeout = '5s';

alter table public.planes_tarifa add column if not exists max_altas_activas integer;
alter table public.planes_tarifa drop constraint if exists planes_tarifa_max_altas_activas_check;
alter table public.planes_tarifa add constraint planes_tarifa_max_altas_activas_check check (
  max_altas_activas is null or (max_altas_activas between 1 and 10000 and tipo = 'MENSUAL')
) not valid;
alter table public.planes_tarifa validate constraint planes_tarifa_max_altas_activas_check;

comment on column public.planes_tarifa.max_altas_activas is
  'Cuota MENSUAL: máximo de altas (ACTIVA o PAUSADA) más las reservadas en camino. NULL = sin límite. Solo bloquea altas nuevas.';

create table if not exists public.tarifa_altas_plazas (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null references public.studios(id) on delete cascade,
  plan_id text not null references public.planes_tarifa(id) on delete cascade,
  -- Identidad del intento de compra (clave de idempotencia): dos pestañas del mismo intento reutilizan la misma plaza.
  clave text not null,
  stripe_ref text,
  -- Con `suscripcion_id` y RESERVADA = «entregada, a falta de insertar la suscripción»: sigue contando hasta que exista.
  suscripcion_id text,
  estado text not null default 'RESERVADA' check (estado in ('RESERVADA', 'CONFIRMADA', 'LIBERADA')),
  expira_en timestamptz,
  -- Cuántas veces se ha vuelto a reservar este mismo intento tras liberarse (va en la clave de idempotencia de Stripe).
  intento integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tarifa_altas_plazas_clave unique (plan_id, clave)
);
create unique index if not exists uq_tarifa_altas_plazas_ref on public.tarifa_altas_plazas (stripe_ref) where stripe_ref is not null;
create unique index if not exists uq_tarifa_altas_plazas_sus on public.tarifa_altas_plazas (suscripcion_id) where suscripcion_id is not null;
create index if not exists idx_tarifa_altas_plazas_reservadas on public.tarifa_altas_plazas (plan_id) where estado = 'RESERVADA';

alter table public.tarifa_altas_plazas enable row level security;
revoke all on public.tarifa_altas_plazas from anon, authenticated;
-- Mismo patrón que el resto de tablas internas: sin doble factor suficiente, ni con permisos se ve nada con el JWT.
drop policy if exists exige_doble_factor on public.tarifa_altas_plazas;
create policy exige_doble_factor on public.tarifa_altas_plazas as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Cuántas plazas están ocupadas ahora. Sin candado: quien decide lo toma antes.
create or replace function public.tarifa_altas_ocupacion(p_plan_id text, p_studio_id text)
returns table (maximo integer, vigentes integer, reservadas integer)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select p.max_altas_activas,
         (select count(*)::int from public.suscripciones as s
           where s.studio_id = p.studio_id and s.plan_id = p.id and s.estado in ('ACTIVA', 'PAUSADA')),
         (select count(*)::int from public.tarifa_altas_plazas as z
           where z.plan_id = p.id and z.estado = 'RESERVADA'
             and not exists (select 1 from public.suscripciones as s where s.id = z.suscripcion_id))
    from public.planes_tarifa as p
   where p.id = p_plan_id and p.studio_id = p_studio_id;
$function$;

-- Reserva una plaza ANTES de cobrar. NULL = esa tarifa no tiene máximo (se vende sin reserva). Lanza CUPO_ALTAS_LLENO
-- si no queda. `p_id`: si el mismo cobro ya reservó en una etapa de lanzamiento, la plaza lleva el mismo id (así las
-- llamadas por id del cobro sirven para las dos).
create or replace function public.tarifa_altas_reservar(
  p_plan_id text, p_studio_id text, p_clave text, p_expira_en timestamptz, p_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_max integer;
  v_plaza public.tarifa_altas_plazas%rowtype;
  v_existe boolean;
  v_ocupadas integer;
  v_id uuid;
begin
  -- `no key update`: serializa a quien decide pero no choca con el KEY SHARE que toman las FK de las suscripciones.
  select max_altas_activas into v_max from public.planes_tarifa
   where id = p_plan_id and studio_id = p_studio_id for no key update;
  if v_max is null then return null; end if;

  select * into v_plaza from public.tarifa_altas_plazas where plan_id = p_plan_id and clave = p_clave;
  v_existe := found;
  if v_existe and v_plaza.estado in ('RESERVADA', 'CONFIRMADA') then
    if p_id is not null and v_plaza.id <> p_id then
      update public.tarifa_altas_plazas set id = p_id where id = v_plaza.id;
      return p_id;
    end if;
    return v_plaza.id;
  end if;

  select o.vigentes + o.reservadas into v_ocupadas from public.tarifa_altas_ocupacion(p_plan_id, p_studio_id) as o;
  if v_ocupadas >= v_max then
    raise exception 'CUPO_ALTAS_LLENO';
  end if;

  if v_existe then
    -- Mismo intento que ya se liberó: vuelve a reservarse (ya se comprobó que cabe).
    update public.tarifa_altas_plazas
       set estado = 'RESERVADA', expira_en = p_expira_en, stripe_ref = null, suscripcion_id = null,
           intento = intento + 1, updated_at = now(), id = coalesce(p_id, id)
     where id = v_plaza.id
    returning id into v_id;
    return v_id;
  end if;

  insert into public.tarifa_altas_plazas (id, studio_id, plan_id, clave, expira_en)
  values (coalesce(p_id, gen_random_uuid()), p_studio_id, p_plan_id, p_clave, p_expira_en)
  returning id into v_id;
  return v_id;
end;
$function$;

-- La referencia del cobro (cs_/pi_/pos:…), justo después de crearlo. Idempotente.
create or replace function public.tarifa_altas_asignar_ref(p_id uuid, p_ref text)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (
    update public.tarifa_altas_plazas set stripe_ref = p_ref, updated_at = now()
     where id = p_id and estado = 'RESERVADA' and stripe_ref is null
    returning 1
  ) select exists (select 1 from u)
        or exists (select 1 from public.tarifa_altas_plazas where id = p_id and stripe_ref = p_ref);
$function$;

-- Al entregar el plan, antes de insertar la suscripción. Idempotente. 'SIN_PLAZA' = ese cobro no reservó (lo cubre el
-- trigger). Una plaza ya LIBERADA cuyo pago llega tarde se vuelve a apartar: el dinero entró, el alta es válida.
create or replace function public.tarifa_altas_confirmar_por_ref(p_ref text, p_suscripcion_id text)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_plaza public.tarifa_altas_plazas%rowtype;
begin
  select * into v_plaza from public.tarifa_altas_plazas where stripe_ref = p_ref for update;
  if not found then return 'SIN_PLAZA'; end if;
  if v_plaza.estado = 'CONFIRMADA' then return 'CONFIRMADA'; end if;
  update public.tarifa_altas_plazas
     set estado = case when exists (select 1 from public.suscripciones as s where s.id = p_suscripcion_id)
                       then 'CONFIRMADA' else 'RESERVADA' end,
         suscripcion_id = p_suscripcion_id, expira_en = null, updated_at = now()
   where id = v_plaza.id;
  return case when v_plaza.estado = 'LIBERADA' then 'TARDIA' else 'CONFIRMADA' end;
end;
$function$;

-- Solo suelta lo RESERVADO y todavía sin entregar: una plaza ya confirmada (o a falta de insertar su suscripción) no se
-- toca nunca. El cobro que ya no puede ocurrir lo decide quien llama (Stripe lo confirma antes).
create or replace function public.tarifa_altas_liberar(p_id uuid)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (
    update public.tarifa_altas_plazas set estado = 'LIBERADA', updated_at = now()
     where id = p_id and estado = 'RESERVADA' and suscripcion_id is null
    returning 1
  ) select exists (select 1 from u);
$function$;

-- Compare-and-set de la limpieza de cobros abandonados: la limpieza comprobó en Stripe un intento concreto (referencia +
-- número de intento) y solo suelta ESA reserva. Si entretanto otra limpieza la soltó y otro comprador la reutilizó (misma
-- fila, `intento` + 1, otra referencia), no se toca. Todo en un solo UPDATE, sin lectura previa.
create or replace function public.tarifa_altas_liberar_intento(p_id uuid, p_ref text, p_intento integer)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (
    update public.tarifa_altas_plazas set estado = 'LIBERADA', updated_at = now()
     where id = p_id and estado = 'RESERVADA' and suscripcion_id is null
       and intento = p_intento and stripe_ref is not distinct from p_ref
    returning 1
  ) select exists (select 1 from u);
$function$;

create or replace function public.tarifa_altas_liberar_por_ref(p_ref text)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (
    update public.tarifa_altas_plazas set estado = 'LIBERADA', updated_at = now()
     where stripe_ref = p_ref and estado = 'RESERVADA' and suscripcion_id is null
    returning 1
  ) select exists (select 1 from u);
$function$;

-- Compare-and-set: suelta la plaza solo si es de ESTE cobro (`p_ref`) o de ninguno (`p_ref` NULL).
create or replace function public.tarifa_altas_liberar_si_es_de(p_id uuid, p_ref text)
returns boolean
language sql
security definer
set search_path to 'public', 'pg_temp'
as $function$
  with u as (
    update public.tarifa_altas_plazas set estado = 'LIBERADA', updated_at = now()
     where id = p_id and estado = 'RESERVADA' and suscripcion_id is null
       and (stripe_ref is null or stripe_ref = p_ref)
    returning 1
  ) select exists (select 1 from u);
$function$;

-- ¿Cabe una alta más? Toma el candado y cuenta; lanza CUPO_ALTAS_LLENO si no. Para quien va a insertar justo después en
-- la MISMA transacción (cambio de cuota).
create or replace function public.tarifa_altas_exigir(p_plan_id text, p_studio_id text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_max integer;
  v_ocupadas integer;
begin
  select max_altas_activas into v_max from public.planes_tarifa
   where id = p_plan_id and studio_id = p_studio_id for no key update;
  if v_max is null then return; end if;
  select o.vigentes + o.reservadas into v_ocupadas from public.tarifa_altas_ocupacion(p_plan_id, p_studio_id) as o;
  if v_ocupadas >= v_max then
    raise exception 'CUPO_ALTAS_LLENO';
  end if;
end;
$function$;

-- Red de seguridad de TODAS las vías: una suscripción nueva de una tarifa con máximo ocupa plaza.
create or replace function public.tarifa_altas_trg_alta()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_max integer;
  v_ocupadas integer;
begin
  if new.estado not in ('ACTIVA', 'PAUSADA') then return new; end if;
  -- Sin máximo (la inmensa mayoría) no se toma ningún candado.
  select max_altas_activas into v_max from public.planes_tarifa where id = new.plan_id and studio_id = new.studio_id;
  if v_max is null then return new; end if;

  select max_altas_activas into v_max from public.planes_tarifa
   where id = new.plan_id and studio_id = new.studio_id for no key update;
  if v_max is null then return new; end if;
  -- Ya la apartó el cobro (y ya cuenta como reservada): es un reintento o la entrega de una compra reservada.
  if exists (select 1 from public.tarifa_altas_plazas
              where suscripcion_id = new.id and estado in ('RESERVADA', 'CONFIRMADA')) then
    return new;
  end if;

  select o.vigentes + o.reservadas into v_ocupadas from public.tarifa_altas_ocupacion(new.plan_id, new.studio_id) as o;
  if v_ocupadas >= v_max and coalesce(auth.role(), '') = 'authenticated' then
    -- El personal escribe con su JWT y todavía no ha cobrado: se para. Con service_role el dinero ya entró (o es una
    -- importación): se admite, y el panel lo enseña como «por encima del máximo».
    raise exception 'CUPO_ALTAS_LLENO';
  end if;
  return new;
end;
$function$;

create or replace function public.tarifa_altas_trg_alta_despues()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  update public.tarifa_altas_plazas set estado = 'CONFIRMADA', updated_at = now()
   where suscripcion_id = new.id and estado = 'RESERVADA';
  return new;
end;
$function$;

-- Reactivar a mano (con el JWT del personal) una suscripción que no ocupaba plaza es un alta. Una renovación que llega
-- por servidor (service_role) nunca se bloquea: el cobro ya está hecho.
create or replace function public.tarifa_altas_trg_reactivar()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_max integer;
  v_ocupadas integer;
begin
  if coalesce(auth.role(), '') <> 'authenticated' then return new; end if;
  if old.estado in ('ACTIVA', 'PAUSADA') or new.estado not in ('ACTIVA', 'PAUSADA') then return new; end if;
  select max_altas_activas into v_max from public.planes_tarifa where id = new.plan_id and studio_id = new.studio_id;
  if v_max is null then return new; end if;
  select max_altas_activas into v_max from public.planes_tarifa
   where id = new.plan_id and studio_id = new.studio_id for no key update;
  select o.vigentes + o.reservadas into v_ocupadas from public.tarifa_altas_ocupacion(new.plan_id, new.studio_id) as o;
  if v_ocupadas >= v_max then
    raise exception 'CUPO_ALTAS_LLENO';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_suscripciones_tarifa_cupo on public.suscripciones;
create trigger trg_suscripciones_tarifa_cupo
  before insert on public.suscripciones
  for each row execute function public.tarifa_altas_trg_alta();

drop trigger if exists trg_suscripciones_tarifa_cupo_despues on public.suscripciones;
create trigger trg_suscripciones_tarifa_cupo_despues
  after insert on public.suscripciones
  for each row execute function public.tarifa_altas_trg_alta_despues();

drop trigger if exists trg_suscripciones_tarifa_cupo_reactivar on public.suscripciones;
create trigger trg_suscripciones_tarifa_cupo_reactivar
  before update of estado on public.suscripciones
  for each row execute function public.tarifa_altas_trg_reactivar();

-- Cambio de cuota: la nueva es un alta en su tarifa. Parche sobre la función VIVA (20261021175730): el ancla, exacta o
-- falla entera.
do $$
declare
  v_def text;
  c_antes constant text := E'  insert into public.suscripciones\n    (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin,';
  c_ahora constant text := E'  perform public.tarifa_altas_exigir(p_plan_nuevo_id, p_studio_id);\n\n' || c_antes;
  v_veces int;
begin
  v_def := pg_get_functiondef('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure);
  if position('tarifa_altas_exigir' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de cambiar_cuota_con_diferencia: se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;

-- Solo servidor. El panel lo lee por /api/planes/cupo-altas, que antes recupera los cobros abandonados.
revoke all on function public.tarifa_altas_ocupacion(text, text) from public, anon, authenticated;
revoke all on function public.tarifa_altas_reservar(text, text, text, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.tarifa_altas_asignar_ref(uuid, text) from public, anon, authenticated;
revoke all on function public.tarifa_altas_confirmar_por_ref(text, text) from public, anon, authenticated;
revoke all on function public.tarifa_altas_liberar(uuid) from public, anon, authenticated;
revoke all on function public.tarifa_altas_liberar_por_ref(text) from public, anon, authenticated;
revoke all on function public.tarifa_altas_liberar_intento(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.tarifa_altas_liberar_si_es_de(uuid, text) from public, anon, authenticated;
revoke all on function public.tarifa_altas_exigir(text, text) from public, anon, authenticated;
revoke all on function public.tarifa_altas_trg_alta() from public, anon, authenticated;
revoke all on function public.tarifa_altas_trg_alta_despues() from public, anon, authenticated;
revoke all on function public.tarifa_altas_trg_reactivar() from public, anon, authenticated;
grant execute on function public.tarifa_altas_ocupacion(text, text) to service_role;
grant execute on function public.tarifa_altas_reservar(text, text, text, timestamptz, uuid) to service_role;
grant execute on function public.tarifa_altas_asignar_ref(uuid, text) to service_role;
grant execute on function public.tarifa_altas_confirmar_por_ref(text, text) to service_role;
grant execute on function public.tarifa_altas_liberar(uuid) to service_role;
grant execute on function public.tarifa_altas_liberar_por_ref(text) to service_role;
grant execute on function public.tarifa_altas_liberar_intento(uuid, text, integer) to service_role;
grant execute on function public.tarifa_altas_liberar_si_es_de(uuid, text) to service_role;
grant execute on function public.tarifa_altas_exigir(text, text) to service_role;
