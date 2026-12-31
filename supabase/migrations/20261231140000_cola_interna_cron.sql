-- ⚠️ Sin aplicar: se aplica a producción antes de fusionar, con permiso expreso.
-- Vuelta atrás: select cron.unschedule('cola-automatizaciones');
-- Cron de la cola de automatizaciones. Va después del código desplegado.
-- Automatizaciones: crea la tarea de hoy si el cron de las 07:00 no pudo, reabre la que haya muerto y
-- despierta la cola. Con todo apagado y sin protegidos solo mira si hay tareas guardadas.
-- La ruta no ejecuta la cola: avisa a Inngest (`cola-tick`). Sin Inngest, la tarea queda guardada.
select cron.schedule(
  'cola-automatizaciones',
  '3-53/10 7-18 * * *', -- UTC: acaba antes de las 21:00 de Madrid
  $$
  select net.http_post(
    url := 'https://www.tentare.app/api/cron/cola-automatizaciones',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
