-- La factura de la suscripción de Tentare identifica siempre al titular fiscal
-- (razón social). Con esto el estudio puede pedir que ADEMÁS figure su nombre
-- comercial; nunca lo sustituye. Apagado por defecto.
alter table public.studios
  add column if not exists factura_muestra_nombre_comercial boolean not null default false;

-- El UPDATE de `studios` va por columnas (20260910171150); las filas que puede
-- tocar cada quien las siguen decidiendo las políticas de la tabla.
grant update (factura_muestra_nombre_comercial) on public.studios to authenticated;
