-- ROOM 58 · Instantánea de SOLO LECTURA de lo que NO debe cambiar al aplicar 20261218130000 con las funciones apagadas:
-- reservas (reservar_plaza, plazas fijas) y renovaciones (triggers de suscripciones). Se ejecuta ANTES y DESPUÉS y las
-- líneas `INV|` deben ser idénticas (las de triggers: todo lo previo sigue igual; solo se AÑADEN los nuevos).
--
--   psql "$URL" -Atq -f scripts/room58/comprobacion-reservas-renovaciones.sql > antes.txt   # y de nuevo > despues.txt
--
-- Las líneas `DATO|` son conteos informativos (varían con el uso normal; no se comparan).
begin transaction read only;

-- Funciones del camino de reserva y de plazas fijas: huella de la definición completa.
select 'INV|funcion|' || p.oid::regprocedure::text || '|' || md5(pg_get_functiondef(p.oid))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('reservar_plaza', 'cuota_cubre_plaza_fija', 'plan_cubre_tipo_clase', 'materializar_plazas_fijas',
                    'reservas_plaza_fija_sin_cuota', 'cancelar_reserva', 'fin_periodo_de_cuota')
order by 1;

-- Triggers de reservas y sesiones: no deben cambiar nada.
select 'INV|trigger|' || event_object_table || '|' || trigger_name || '|' || md5(action_statement || action_timing || event_manipulation)
from information_schema.triggers
where trigger_schema = 'public' and event_object_table in ('reservas', 'sesiones', 'plazas_fijas')
order by 1;

-- Triggers de suscripciones (renovación): los que ya existían deben seguir idénticos; los nuevos de ROOM 58 se añaden.
select 'TRG|' || event_object_table || '|' || trigger_name || '|' || md5(action_statement || action_timing || event_manipulation)
from information_schema.triggers
where trigger_schema = 'public' and event_object_table in ('suscripciones', 'planes_tarifa', 'tarifa_altas_plazas')
order by 1;

-- Apagado de serie: ninguna tarifa con preaviso ni capacidad, ninguna baja con fecha efectiva, cola vacía.
select 'APAGADO|tarifas con preaviso|' || count(*) from public.planes_tarifa p where (to_jsonb(p) ->> 'baja_preaviso_dias') is not null;
select 'APAGADO|tarifas con capacidad compartida|' || count(*) from public.planes_tarifa p where coalesce((to_jsonb(p) ->> 'controla_capacidad')::boolean, false);
select 'APAGADO|suscripciones con baja_efectiva_en|' || count(*) from public.suscripciones s where (to_jsonb(s) ->> 'baja_efectiva_en') is not null;
-- query_to_xml: la tabla puede no existir todavía (antes de aplicar) y un SELECT directo fallaría al planificar.
select 'APAGADO|filas en tarifa_espera|' || case when to_regclass('public.tarifa_espera') is null then '0'
  else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.tarifa_espera', false, true, '')))[1]::text end;

-- Conteos informativos de lo que mueven reservas y renovaciones.
select 'DATO|suscripciones ACTIVA|' || count(*) from public.suscripciones where estado = 'ACTIVA';
select 'DATO|suscripciones ACTIVA con baja_al_vencer|' || count(*) from public.suscripciones where estado = 'ACTIVA' and coalesce(baja_al_vencer, false);
select 'DATO|reservas CONFIRMADA futuras|' || count(*) from public.reservas r join public.sesiones s on s.id = r.sesion_id where r.estado = 'CONFIRMADA' and s.inicio > now();

rollback;
