-- Cola duradera del correo «Reserva confirmada» (lib/reservas/cola-confirmacion.ts).
--
-- El envío salía suelto después de reservar: si el proveedor fallaba o la función moría, ese correo no salía nunca.
-- Aquí se anota la intención ANTES de reservar y un barrido reintenta lo pendiente.
--
-- La fila no apunta a ninguna clienta: el destinatario se lee de la reserva en el momento de enviar. `mensaje` lleva
-- su nombre y su dirección solo mientras el envío está pendiente (máximo un día); se vacía al cerrar la fila.
--
-- Sin FK a `reservas` a propósito: la fila nace antes que la reserva.

create table if not exists public.correo_confirmacion_reserva (
  reserva_id         text primary key,
  studio_id          text not null references public.studios(id) on delete cascade,
  estado             text not null default 'PENDIENTE'
    check (estado in ('PENDIENTE', 'ENVIADA', 'DESCARTADA', 'FALLIDA')),
  intentos           integer not null default 0,
  -- 'plaza-liberada': subió sola desde la lista de espera y lo que se manda es ese aviso.
  motivo             text not null default 'reserva' check (motivo in ('reserva', 'plaza-liberada')),
  bono_consumido     boolean not null default false,
  -- Dos minutos de margen: el primer intento lo hace la propia petición.
  proximo_intento_en timestamptz not null default (now() + interval '2 minutes'),
  mensaje            jsonb,
  primer_envio_en    timestamptz,
  envio_id           text,
  ultimo_error       text check (ultimo_error is null or char_length(ultimo_error) <= 300),
  creada_en          timestamptz not null default now()
);

create index if not exists correo_confirmacion_reserva_pendientes_idx
  on public.correo_confirmacion_reserva (proximo_intento_en) where estado = 'PENDIENTE';
create index if not exists correo_confirmacion_reserva_studio_idx
  on public.correo_confirmacion_reserva (studio_id);

alter table public.correo_confirmacion_reserva enable row level security;
revoke all on table public.correo_confirmacion_reserva from public, anon, authenticated;
grant all on table public.correo_confirmacion_reserva to service_role;
-- Regla del repo (supabase/tests/rls-doble-factor.test.ts): toda tabla con RLS lleva la restrictiva, aunque hoy
-- `authenticated` no tenga permisos sobre ella.
drop policy if exists exige_doble_factor on public.correo_confirmacion_reserva;
create policy exige_doble_factor on public.correo_confirmacion_reserva as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Mismo patrón que el resto de crons: sin nada pendiente no se llama a Vercel.
select cron.unschedule('correo-confirmacion-reserva')
 where exists (select 1 from cron.job where jobname = 'correo-confirmacion-reserva');
select cron.schedule(
  'correo-confirmacion-reserva',
  '3-58/5 * * * *',
  $$
  select net.http_post(
    url := 'https://www.tentare.app/api/cron/correo-confirmacion',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  )
  where exists (
    select 1 from public.correo_confirmacion_reserva c
    where c.estado = 'PENDIENTE' and c.proximo_intento_en <= now()
  );
  $$
);
