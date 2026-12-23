-- Cobro con tarjeta guardada que el banco exige confirmar (3DS): el recibo sigue PENDIENTE,
-- sin reintentos, con su PaymentIntent, hasta que lo confirme o venza la gracia.
-- La escribe solo el servidor.
alter table public.recibos
  add column if not exists confirmacion_pendiente_desde timestamptz;
