-- ═══════════════════════════════════════════════════════════════════════════
-- ROOM 58 · Confirmación por correo de la aceptación del acuerdo de encargo (ENSAYO TÉCNICO).
-- ═══════════════════════════════════════════════════════════════════════════
-- Una fila por aceptación (clave primaria = id de la aceptación): es lo que impide duplicar el correo si el envío se
-- reintenta o dos peticiones se cruzan. Estados: PENDIENTE (aún no enviada: el envío está desactivado por defecto),
-- ENVIANDO (reservada por una petición), ENVIADA, FALLIDA (se puede reintentar), OMITIDA (sin correo verificado).
--
-- Solo guarda el estado del envío: ni el texto del correo, ni el destinatario, ni mandatos, ni datos de clientas.
-- SIN clave ajena (ni a studios ni a dpa_aceptaciones): no condiciona el borrado de estudios. Solo service_role.
-- El envío real NO está activado: lo gobierna DPA_CONFIRMACION_CORREO=activa (apagado por defecto) y no hay ninguna
-- versión del acuerdo publicada; nada de esto fija un texto, plazo o firma.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.dpa_confirmaciones (
  aceptacion_id text primary key,
  studio_id text not null,
  estado text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'ENVIANDO', 'ENVIADA', 'FALLIDA', 'OMITIDA')),
  intentos integer not null default 0 check (intentos >= 0),
  proveedor text,
  proveedor_mensaje_id text,
  ultimo_error text check (ultimo_error is null or char_length(ultimo_error) <= 300),
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  enviada_en timestamptz
);
create index if not exists idx_dpa_confirmaciones_studio on public.dpa_confirmaciones (studio_id);

alter table public.dpa_confirmaciones enable row level security;
revoke all on table public.dpa_confirmaciones from public, anon, authenticated;
grant all on table public.dpa_confirmaciones to service_role;
-- Sin política permisiva: solo el servidor. La restrictiva va igual que en el resto de tablas (invariante del repo).
create policy exige_doble_factor on public.dpa_confirmaciones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

comment on table public.dpa_confirmaciones is
  'Estado del envío de la confirmación de aceptación del acuerdo de encargo (idempotencia por aceptación). Solo service_role. Ver 20261218160000.';
