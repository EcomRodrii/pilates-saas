-- PROPUESTA SIN APLICAR. Va DESPUÉS de cola-tareas.sql. Mismo cron y horario de hoy; además
-- llama a la ruta si hay una tarea lista en la cola, aunque no queden clases elegibles.
-- Con la tabla vacía (apagado) se comporta igual que antes.
select cron.unschedule('valoraciones-pedir')
 where exists (select 1 from cron.job where jobname = 'valoraciones-pedir');
select cron.schedule(
  'valoraciones-pedir',
  '7-57/10 * * * *',
  $$
  select net.http_post(
    url := 'https://www.tentare.app/api/cron/valoraciones',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  where public.cola_hay_lista('valoraciones-estudio')
  or public.cola_hay_lista('automatizaciones') -- una tarea cortada a medias se retoma aquí
  or exists (
    select 1 from public.sesiones s
    where s.cancelada = false
      and s.instructor_id is not null
      and s.valoracion_pedida_en is null
      and s.fin < now() - interval '20 minutes'
      and s.fin > now() - interval '48 hours'
      and exists (select 1 from public.reservas r where r.sesion_id = s.id and r.estado = 'ASISTIDA' and r.socio_id is not null)
  );
  $$
);

-- Caducidad: DESACTIVADA a propósito. No hay plazo aprobado; 7 días es solo el valor
-- de prueba. Para activarla, decidir el plazo (mínimo 2) y programar a mano:
-- select cron.schedule('cola-tareas-caducar', '40 3 * * *',
--   $$ select public.cola_caducar('valoraciones-estudio', <días>); $$);
