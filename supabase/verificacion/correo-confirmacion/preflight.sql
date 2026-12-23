-- Preflight de 20261223200000_cola_correo_confirmacion. SOLO LEE: una fila por comprobación, todas deben dar `ok`.
select 'tabla libre' as comprobacion, to_regclass('public.correo_confirmacion_reserva') is null as ok
union all
select 'tablas que se leen', count(*) = 5
  from unnest(array['studios', 'reservas', 'sesiones', 'socios', 'plantillas_email']) t
 where to_regclass('public.' || t) is not null
union all
select 'columnas que se leen', count(*) = 9
  from information_schema.columns
 where table_schema = 'public'
   and (table_name, column_name) in (
     ('studios', 'id'), ('reservas', 'estado'), ('reservas', 'sesion_id'), ('reservas', 'socio_id'),
     ('sesiones', 'inicio'), ('sesiones', 'cancelada'), ('socios', 'email'),
     ('plantillas_email', 'tipo'), ('plantillas_email', 'enviar'))
union all
select 'función de doble factor', to_regprocedure('public.nivel_acceso_suficiente()') is not null
union all
select 'extensiones', count(*) = 2 from pg_extension where extname in ('pg_cron', 'pg_net')
union all
select 'nombre de cron libre', not exists (select 1 from cron.job where jobname = 'correo-confirmacion-reserva')
union all
select 'secreto del cron', exists (select 1 from vault.secrets where name = 'supabase_cron_secret')
union all
select 'migración sin registrar', not exists (
  select 1 from supabase_migrations.schema_migrations
   where version = '20261223200000' or name = 'cola_correo_confirmacion');
