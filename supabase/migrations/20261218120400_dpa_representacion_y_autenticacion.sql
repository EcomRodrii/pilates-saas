-- ROOM 58 — la aceptación del acuerdo de encargo registra, además, la DECLARACIÓN de representación y las pruebas de
-- autenticación de quien acepta. Solo columnas NUEVAS y NULABLES sobre una tabla que aún no tiene filas reales (no hay
-- versión publicada): no cambia ninguna garantía existente (RLS, inmutabilidad, FK).
--   · declaracion_representacion: el texto EXACTO de la declaración que la firmante marcó (no un booleano: si el texto cambia,
--     la prueba sigue diciendo lo que dijo entonces).
--   · nivel_autenticacion: 'aal1' | 'aal2' del token con el que se aceptó (aal2 = pasó el segundo factor).
--   · email_firmante / email_verificado: el correo de la cuenta y si Auth lo tenía confirmado al aceptar.
-- ⚠️ Es EVIDENCIA, no verificación: Tentare no comprueba el poder de representación; si hace falta exigir aal2 o
-- documentación adicional es una decisión legal pendiente.
alter table public.dpa_aceptaciones
  add column if not exists declaracion_representacion text,
  add column if not exists nivel_autenticacion text,
  add column if not exists email_firmante text,
  add column if not exists email_verificado boolean;
