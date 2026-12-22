-- Fichero de una migración que ya está aplicada en producción (version 20261209143326, name ondemand_activo_grant):
-- sin él, reconstruir la BD desde el repo deja studios.ondemand_activo sin UPDATE para authenticated.
-- Idempotente: no cambia nada donde el GRANT ya existe.
grant update (ondemand_activo) on public.studios to authenticated;
