-- ROOM 58 — Menores con AUTORIZACIÓN DECLARADA de su madre, padre o tutor (ENSAYO TÉCNICO, OPT-IN por estudio).
-- Con `politica_autorizacion_tutor` activa, una ficha cuya fecha de nacimiento indica menos de 18 años solo se da de alta
-- si quien da el alta declara el nombre y el vínculo de la persona que autoriza. Es una DECLARACIÓN del estudio: no se
-- verifica identidad, edad ni representación. Por defecto false: ningún estudio existente cambia.
-- No crea tablas ni columnas en `socios`: la declaración se guarda en `socios.campos_extra` (clave reservada
-- `__autorizacion_tutor`), que ya sale en la exportación del art. 15 y se vacía al anonimizar a la persona.
-- Los umbrales (14 y 18) y su significado jurídico NO están validados: ver lib/menores/autorizacion-tutor.ts.
-- Es una columna de configuración de `studios` como las demás `politica_*`: no se concede a `authenticated`; se escribe por
-- `PUT /api/estudio/politica-datos` (solo propietaria, service_role).
alter table public.studios add column if not exists politica_autorizacion_tutor boolean not null default false;
