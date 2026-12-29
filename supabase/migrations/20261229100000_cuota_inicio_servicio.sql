-- Venta anticipada de una cuota: se cobra al comprar y da derechos desde `planes_tarifa.inicio_servicio`.
-- NULL (todo lo que existe hoy) = como siempre. Va con 20261229090000 (derechos_desde).
--
-- Solo cuotas mensuales de un mes que controlan capacidad: la plaza se aparta al comprar, contando desde el
-- inicio, y se exige que esos periodos tengan calendario (sin clases no se puede comprobar y no se vende).

alter table public.planes_tarifa add column if not exists inicio_servicio date;

alter table public.planes_tarifa drop constraint if exists planes_tarifa_inicio_servicio_check;
alter table public.planes_tarifa add constraint planes_tarifa_inicio_servicio_check check (
  inicio_servicio is null or (tipo = 'MENSUAL' and coalesce(periodicidad_meses, 1) = 1 and coalesce(controla_capacidad, false))
);

comment on column public.planes_tarifa.inicio_servicio is
  'Venta anticipada: primer día de servicio de quien compre antes. NULL = empieza el día de la compra.';

-- ALCANCE: solo la PRIMERA contratación anticipada. Renovar por adelantado una cuota en curso es otra cosa, va por su
-- propio camino y aquí no se cambia.
-- Por cualquier canal y también al cambiar de plan:
--   · antes del inicio, una cuota de esta tarifa solo nace con sus derechos aplazados (hoy, solo la compra online);
--   · una cuota comprada y sin empezar no se cambia por otra que dé acceso antes, ni cambia de plan: eso se saltaría
--     la fecha vendida y la plaza apartada. Cancelarla sigue como siempre.
create or replace function public.suscripciones_inicio_servicio_trg()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  -- Un reintento del webhook reinserta un id ya entregado: que conteste la clave primaria, no una regla de aquí.
  if tg_op = 'INSERT' and exists (select 1 from public.suscripciones s where s.id = new.id) then return new; end if;
  if tg_op = 'UPDATE' then
    if new.plan_id is not distinct from old.plan_id then return new; end if;
    if old.derechos_desde > public.hoy_estudio() then raise exception 'CUOTA_SIN_EMPEZAR'; end if;
  elsif new.estado in ('ACTIVA', 'PAUSADA')
    and exists (select 1 from public.planes_tarifa p
                 where p.id = new.plan_id and p.studio_id = new.studio_id and p.tipo = 'MENSUAL')
    and exists (select 1 from public.suscripciones s
                 where s.socio_id = new.socio_id and s.studio_id = new.studio_id and s.id <> new.id
                   and s.estado in ('ACTIVA', 'PAUSADA') and s.derechos_desde > public.hoy_estudio()
                   and (new.derechos_desde is null or new.derechos_desde < s.derechos_desde)) then
    raise exception 'CUOTA_SIN_EMPEZAR';
  end if;
  if new.estado in ('ACTIVA', 'PAUSADA') and new.derechos_desde is null and exists (
       select 1 from public.planes_tarifa p
        where p.id = new.plan_id and p.studio_id = new.studio_id and p.inicio_servicio > public.hoy_estudio()) then
    raise exception 'INICIO_FUTURO';
  end if;
  return new;
end;
$function$;
revoke all on function public.suscripciones_inicio_servicio_trg() from public, anon, authenticated;
drop trigger if exists trg_suscripciones_inicio_servicio on public.suscripciones;
create trigger trg_suscripciones_inicio_servicio before insert or update of plan_id on public.suscripciones
  for each row execute function public.suscripciones_inicio_servicio_trg();

-- `asignar_plan_completo` da de baja la anterior ANTES de crear la nueva, así que el trigger ya no la vería.
do $cambio$
declare
  v_def text := pg_get_functiondef('public.asignar_plan_completo(text,text,jsonb,jsonb,text,text,text[],jsonb)'::regprocedure);
  c_ancla constant text := E'  if cardinality(v_cancelar) > 0 then\n';
  c_guarda constant text := E'  if exists (select 1 from public.suscripciones s\n'
    || E'              where s.id = any(v_cancelar) and s.studio_id = p_studio_id and s.derechos_desde > public.hoy_estudio()) then\n'
    || E'    raise exception ''CUOTA_SIN_EMPEZAR'' using errcode = ''P0001'';\n  end if;\n';
  v_veces int;
begin
  if position('CUOTA_SIN_EMPEZAR' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_ancla, ''))) / length(c_ancla);
  if v_veces <> 1 then
    raise exception 'parche de asignar_plan_completo: se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_ancla, c_guarda || c_ancla);
end
$cambio$;

-- La venta anticipada va en una tarifa SIN historial: en una ya usada, reactivar, restaurar o importar esas cuotas
-- chocaría con el cerrojo de arriba, y su aforo se contaría desde el inicio futuro aunque den acceso hoy.
create or replace function public.planes_tarifa_inicio_servicio_trg()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  -- La Caja cobra antes de entregar: una tarifa que ya esté en cualquier venta suya (abierta, pendiente, pagada sin
  -- asignar o fallida que aún pueda confirmarse) tampoco puede pasar a venta anticipada.
  if new.inicio_servicio is distinct from old.inicio_servicio and new.inicio_servicio > public.hoy_estudio()
     and (exists (select 1 from public.suscripciones s where s.plan_id = new.id and s.studio_id = new.studio_id)
       or exists (select 1 from public.ventas_pos_lineas l
                   where l.referencia_id = new.id and l.studio_id = new.studio_id and l.tipo = 'PLAN')) then
    raise exception 'INICIO_CON_CLIENTES';
  end if;
  return new;
end;
$function$;
revoke all on function public.planes_tarifa_inicio_servicio_trg() from public, anon, authenticated;
drop trigger if exists trg_planes_tarifa_inicio_servicio on public.planes_tarifa;
create trigger trg_planes_tarifa_inicio_servicio before update of inicio_servicio on public.planes_tarifa
  for each row execute function public.planes_tarifa_inicio_servicio_trg();

-- La otra mitad del mismo cerrojo: la línea de Caja espera (`for share`) a quien esté poniendo la fecha, y
-- `registrar_venta_pos` se deshace entera antes de que se cobre nada.
create or replace function public.ventas_pos_lineas_inicio_servicio_trg()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_inicio date;
begin
  if new.tipo = 'PLAN' then
    select p.inicio_servicio into v_inicio from public.planes_tarifa p
     where p.id = new.referencia_id and p.studio_id = new.studio_id for share;
    if v_inicio > public.hoy_estudio() then raise exception 'INICIO_FUTURO'; end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.ventas_pos_lineas_inicio_servicio_trg() from public, anon, authenticated;
drop trigger if exists trg_ventas_pos_lineas_inicio_servicio on public.ventas_pos_lineas;
create trigger trg_ventas_pos_lineas_inicio_servicio before insert on public.ventas_pos_lineas
  for each row execute function public.ventas_pos_lineas_inicio_servicio_trg();

-- El aforo (y la plaza apartada mientras se paga) se cuenta desde el primer día de servicio, no desde hoy.
do $patch$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    -- La plaza se aparta también para quien compra sin ficha todavía y en una tarifa sin máximo de altas.
    ('tarifa_altas_reservar',
     'if v_id is null and v_cuota then',
     'if v_id is null and (v_cuota or exists (select 1 from public.planes_tarifa pl where pl.id = p_plan_id and pl.studio_id = p_studio_id and pl.inicio_servicio > public.hoy_estudio())) then'),
    ('capacidad_comprobar',
     'public.capacidad_ventanas_de_alta(p_studio_id)',
     'public.capacidad_ventanas_de_alta(p_studio_id, (select greatest(public.hoy_estudio(), pl.inicio_servicio) from public.planes_tarifa pl where pl.id = p_plan_id and pl.studio_id = p_studio_id))'),
    ('tarifa_altas_plazas_periodo_trg',
     'public.capacidad_ventanas_de_alta(new.studio_id)',
     'public.capacidad_ventanas_de_alta(new.studio_id, (select greatest(public.hoy_estudio(), pl.inicio_servicio) from public.planes_tarifa pl where pl.id = new.plan_id and pl.studio_id = new.studio_id))'),
    ('capacidad_exigir',
     'if not r.cabe then',
     'if exists (select 1 from public.planes_tarifa pl where pl.id = p_plan_id and pl.studio_id = p_studio_id
      and pl.inicio_servicio > (select max(w.hasta) from public.capacidad_ventanas_de_alta(p_studio_id) w)) then
    raise exception ''CAPACIDAD_LLENA'' using detail = ''INICIO_LEJANO: las ventas de hoy aún no cuentan ese periodo'';
  end if;
  if not r.verificable and exists (select 1 from public.planes_tarifa pl where pl.id = p_plan_id and pl.studio_id = p_studio_id and pl.inicio_servicio > public.hoy_estudio()) then
    raise exception ''CAPACIDAD_LLENA'' using detail = ''SIN_CALENDARIO: faltan clases desde el inicio del servicio'';
  end if;
  if not r.cabe then')
  ) as t(funcion, viejo, nuevo)
  loop
    select pg_get_functiondef(p.oid) into strict v_def
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v.funcion;
    if position('inicio_servicio' in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, v.viejo, ''))) / length(v.viejo) <> 1 then
      raise exception 'inicio_servicio: el ancla de % no aparece una sola vez', v.funcion;
    end if;
    execute replace(v_def, v.viejo, v.nuevo);
  end loop;
end
$patch$;
