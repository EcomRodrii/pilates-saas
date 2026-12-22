-- A `payments_devoluciones` (20261216111601) le faltaba la política restrictiva que llevan todas las tablas con RLS.
-- Restrictiva: se suma a `payments_devoluciones_lectura` (estudio y rol), no la sustituye.
create policy exige_doble_factor on public.payments_devoluciones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
