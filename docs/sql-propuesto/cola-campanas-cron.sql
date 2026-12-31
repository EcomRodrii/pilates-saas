-- PROPUESTA SIN APLICAR. Solo al encender campañas, después de cola-tareas.sql.
-- Campañas, sustituciones y sugerencias aprobadas: salen a cualquier hora, así que el despertador va las 24 h y solo llama si hay una lista.
-- `{"solo":"despertar"}` hace que la ruta no encole nada.
select cron.schedule(
  'cola-campanas-despertar',
  '8-58/10 * * * *',
  $$
  select net.http_post(
    url := 'https://www.tentare.app/api/cron/cola-automatizaciones',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_cron_secret')
    ),
    body := '{"solo":"despertar"}'::jsonb,
    timeout_milliseconds := 30000
  )
  where public.cola_hay_lista('campanas-enviar') or public.cola_hay_lista('sustitucion-escalar')
     or public.cola_hay_lista('decision-ejecutar')
     or public.cola_hay_lista('decision-analizar');
  $$
);
