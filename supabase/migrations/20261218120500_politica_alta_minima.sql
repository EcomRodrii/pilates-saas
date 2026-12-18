-- ROOM 58 — alta mínima OPT-IN por estudio: con `politica_alta_minima` activa, el alta pide solo nombre y correo (sin
-- apellidos en el panel ni teléfono en el checkout de invitada). Por defecto false: ningún estudio existente cambia.
-- Es una columna de configuración de `studios` como las demás `politica_*`: no se concede a `authenticated`; se escribe por
-- `PUT /api/estudio/politica-datos` (solo propietaria, service_role).
alter table public.studios add column if not exists politica_alta_minima boolean not null default false;
