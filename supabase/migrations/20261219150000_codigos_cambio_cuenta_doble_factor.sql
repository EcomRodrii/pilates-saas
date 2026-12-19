-- A `codigos_cambio_cuenta` (20261219130000) le faltaba la política restrictiva que llevan todas las tablas con RLS
-- (supabase/tests/rls-doble-factor.test.ts). No abre nada: la tabla sigue sin políticas permisivas y sin permisos para
-- anon/authenticated (solo `service_role`, que no pasa por RLS). Es la red por si un día se le diera alguna.
-- Idempotente y sin tocar la 20261219130000 (en producción figura registrada como 20261219001123
-- codigos_cambio_cuenta). Prefijo propio: el 20261219140000 es de plantillas_acuerdos (#3155).
drop policy if exists exige_doble_factor on public.codigos_cambio_cuenta;
create policy exige_doble_factor on public.codigos_cambio_cuenta as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
