-- ROOM 58 · Precomprobaciones de SOLO LECTURA antes de aplicar 20261218130000.
-- Todo SELECT dentro de una transacción READ ONLY: no escribe nada. Pensado para que lo ejecute, con autorización
-- expresa, quien tenga acceso de lectura al proyecto (SQL editor o `psql`). NO se ha ejecutado contra producción desde CI
-- ni desde esta sesión; en CI se prueba sobre la base desechable (workflow prueba-migracion-room58.yml).
--
--   psql "$URL_SOLO_LECTURA" -v ON_ERROR_STOP=1 -f scripts/room58/precomprobaciones-solo-lectura.sql
--
-- Cada fila: comprobacion | resultado | OK / REVISAR. Si alguna sale REVISAR, NO aplicar la migración.
begin transaction read only;

-- 1 · Prerrequisitos aplicados, POR NOMBRE (no por número).
select '1 prerrequisito ' || n.nombre as comprobacion,
       case when exists (select 1 from supabase_migrations.schema_migrations m where m.name = n.nombre) then 'aplicada' else 'FALTA' end as resultado,
       case when exists (select 1 from supabase_migrations.schema_migrations m where m.name = n.nombre) then 'OK' else 'REVISAR' end as veredicto
from (values ('cuota_sesiones_por_actividad'), ('saldo_cuota_reparto'), ('cupo_altas_tarifa'),
             ('cuota_plaza_fija_respeta_limite_mensual')) n(nombre);

-- 2 · ROOM 58 todavía NO aplicada (por nombre) y sus objetos no existen a medias.
select '2 ledger ya contiene ROOM 58' as comprobacion,
       (select count(*) from supabase_migrations.schema_migrations where name = 'mensualidades_espera_capacidad_preaviso')::text as resultado,
       case when (select count(*) from supabase_migrations.schema_migrations where name = 'mensualidades_espera_capacidad_preaviso') = 0 then 'OK' else 'REVISAR' end as veredicto;

-- 3 · ¿Existen ya las columnas / tablas? (`add column if not exists` no corrige tipo ni default de una ya existente.)
select '3 ' || c.tabla || '.' || coalesce(c.columna, '(tabla)') as comprobacion,
       coalesce(
         (select data_type || coalesce(' default ' || column_default, '') || ' null=' || is_nullable
            from information_schema.columns i where i.table_schema = 'public' and i.table_name = c.tabla and i.column_name = c.columna),
         case when c.columna is null and exists (select 1 from information_schema.tables t where t.table_schema='public' and t.table_name = c.tabla) then 'existe' end,
         'no existe') as resultado,
       case when coalesce(
         (select data_type from information_schema.columns i where i.table_schema = 'public' and i.table_name = c.tabla and i.column_name = c.columna),
         case when c.columna is null and exists (select 1 from information_schema.tables t where t.table_schema='public' and t.table_name = c.tabla) then 'existe' end) is null
         then 'OK' else 'REVISAR' end as veredicto
from (values ('planes_tarifa','baja_preaviso_dias'), ('planes_tarifa','controla_capacidad'),
             ('suscripciones','baja_efectiva_en'), ('suscripciones','baja_solicitada_en'),
             ('tarifa_altas_plazas','periodo_desde'), ('tarifa_altas_plazas','periodo_hasta'),
             ('capacidad_cuotas_config', null), ('tarifa_espera', null)) c(tabla, columna);

-- 4 · CHECK 1 · planes_tarifa_baja_preaviso_dias_check: baja_preaviso_dias NULL, o entre 1 y 60 y tipo MENSUAL.
--     Agnóstico a que la columna exista (to_jsonb): si no existe, 0 filas incumplen.
select '4 filas que incumplen planes_tarifa_baja_preaviso_dias_check' as comprobacion,
       count(*)::text as resultado, case when count(*) = 0 then 'OK' else 'REVISAR' end as veredicto
from public.planes_tarifa p
where (to_jsonb(p) ->> 'baja_preaviso_dias') is not null
  and not ((to_jsonb(p) ->> 'baja_preaviso_dias')::int between 1 and 60 and p.tipo = 'MENSUAL');

-- 5 · CHECK 2 · planes_tarifa_controla_capacidad_check: not controla_capacidad, o MENSUAL con reparto_sesiones.
select '5 filas que incumplen planes_tarifa_controla_capacidad_check' as comprobacion,
       count(*)::text as resultado, case when count(*) = 0 then 'OK' else 'REVISAR' end as veredicto
from public.planes_tarifa p
where coalesce((to_jsonb(p) ->> 'controla_capacidad')::boolean, false)
  and not (p.tipo = 'MENSUAL' and p.reparto_sesiones is not null);

-- 6 · Ancla del parche de tarifa_altas_reservar: exactamente 1 coincidencia (o ya parcheada: existe `_base`).
select '6 ancla de tarifa_altas_reservar' as comprobacion,
       case when to_regprocedure('public.tarifa_altas_reservar_base(text,text,text,timestamptz,uuid)') is not null then 'ya parcheada (_base existe)'
            else ((length(d) - length(replace(d, E'  if v_max is null then return null; end if;\n\n  select * into v_plaza', ''))) /
                  length(E'  if v_max is null then return null; end if;\n\n  select * into v_plaza'))::text || ' coincidencia(s)' end as resultado,
       case when to_regprocedure('public.tarifa_altas_reservar_base(text,text,text,timestamptz,uuid)') is not null
              or (length(d) - length(replace(d, E'  if v_max is null then return null; end if;\n\n  select * into v_plaza', ''))) /
                 length(E'  if v_max is null then return null; end if;\n\n  select * into v_plaza') = 1 then 'OK' else 'REVISAR' end as veredicto
from (select pg_get_functiondef('public.tarifa_altas_reservar(text,text,text,timestamptz,uuid)'::regprocedure) as d) x;

-- 7 · Bloqueos que harían saltar `lock_timeout = 5s`: transacciones largas abiertas ahora mismo sobre las tablas a alterar.
select '7 sesiones con transacción abierta >30 s' as comprobacion, count(*)::text as resultado,
       case when count(*) = 0 then 'OK' else 'REVISAR (aplicar en otro momento)' end as veredicto
from pg_stat_activity
where datname = current_database() and pid <> pg_backend_pid() and xact_start < now() - interval '30 seconds' and state <> 'idle';

-- 8 · Triggers existentes sobre las tablas que ROOM 58 toca (para comparar luego): solo informativo.
select '8 trigger ' || event_object_table || '.' || trigger_name as comprobacion, action_timing || ' ' || event_manipulation as resultado, 'INFO' as veredicto
from information_schema.triggers
where trigger_schema = 'public' and event_object_table in ('suscripciones', 'planes_tarifa', 'tarifa_altas_plazas')
order by 1;

rollback;
