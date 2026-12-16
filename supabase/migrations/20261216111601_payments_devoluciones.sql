-- Solicitudes de devolución: intención durable antes de llamar al proveedor.
-- No sustituye recibos/devoluciones; el webhook existente sigue confirmándolos.
create table public.payments_devoluciones (
  id uuid primary key,
  studio_id text not null references public.studios(id) on delete cascade,
  recibo_id text not null,
  stripe_account_id text not null,
  payment_intent_id text not null,
  importe_centimos integer not null check (importe_centimos > 0),
  moneda text not null check (moneda ~ '^[a-z]{3}$'),
  actor_id uuid not null,
  estado text not null default 'preparando' check (estado in ('preparando','enviando','pendiente','incierto','confirmada','fallida','cancelada')),
  stripe_refund_id text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (stripe_account_id, stripe_refund_id)
);
create unique index payments_devolucion_en_curso on public.payments_devoluciones(studio_id,recibo_id)
  where estado in ('preparando','enviando','pendiente','incierto');
create index payments_devoluciones_estudio_fecha on public.payments_devoluciones(studio_id,creado_en desc);
alter table public.payments_devoluciones enable row level security;
revoke all on public.payments_devoluciones from public, anon, authenticated;
grant select on public.payments_devoluciones to authenticated;
grant all on public.payments_devoluciones to service_role;
create policy payments_devoluciones_lectura on public.payments_devoluciones for select to authenticated
  using (studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO','RECEPCION'));
