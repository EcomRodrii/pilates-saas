-- A `invitaciones_clase` (20261214150000) le faltaba la política restrictiva que llevan todas las tablas con RLS.
create policy exige_doble_factor on public.invitaciones_clase as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
