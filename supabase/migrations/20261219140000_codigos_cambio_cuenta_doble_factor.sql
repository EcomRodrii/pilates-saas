-- A `codigos_cambio_cuenta` (20261219130000) le faltaba la política restrictiva que llevan todas las tablas con RLS
-- (supabase/tests/rls-doble-factor.test.ts). No abre nada: la tabla sigue sin políticas permisivas y sin permisos para
-- anon/authenticated (solo `service_role`, que no pasa por RLS). Es la red por si un día se le diera alguna.
-- Idempotente: la 20261219130000 ya está aplicada y esta se suma a ella sin tocarla.
drop policy if exists exige_doble_factor on public.codigos_cambio_cuenta;
create policy exige_doble_factor on public.codigos_cambio_cuenta as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
