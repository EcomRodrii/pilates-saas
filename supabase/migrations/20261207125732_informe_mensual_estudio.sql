-- Cambia el aviso semanal de «semana tranquila» por un informe mensual con
-- clases, ingresos cobrados netos y ocupación por día de la semana.
-- No altera ni elimina el histórico de resumen_semanal_envios.

create table if not exists public.resumen_mensual_envios (
  studio_id text not null references public.studios(id) on delete cascade,
  mes date not null,
  enviado_en timestamptz not null default now(),
  primary key (studio_id, mes)
);

alter table public.resumen_mensual_envios enable row level security;
revoke all on public.resumen_mensual_envios from public, anon, authenticated;
create policy exige_doble_factor on public.resumen_mensual_envios as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Retira el job semanal previo y programa el informe mensual el día 1 a las
-- 09:15 UTC. El endpoint conserva su ruta y sigue validando SUPABASE_CRON_SECRET.
select cron.unschedule(jobid)
from cron.job
where jobname in ('resumen-semanal', 'resumen-mensual');

select cron.schedule(
  'resumen-mensual',
  '15 9 1 * *',
  $$
  select net.http_post(
    url := 'https://www.tentare.app/api/cron/resumen-semanal',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
