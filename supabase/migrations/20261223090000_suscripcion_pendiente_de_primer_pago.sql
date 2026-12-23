-- Primer pago de la suscripción al SaaS sin confirmar: se anota cuál está pendiente sin
-- tocar plan ni estado. Solo las escribe el servidor (webhook de billing).
alter table public.studios
  add column if not exists suscripcion_pendiente_id text,
  add column if not exists factura_pendiente_id text;

alter table public.cadenas
  add column if not exists suscripcion_pendiente_id text,
  add column if not exists factura_pendiente_id text;
