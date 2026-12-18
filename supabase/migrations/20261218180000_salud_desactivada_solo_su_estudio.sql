-- ROOM 58 · `estudio_salud_desactivada(p_studio)` dejaba ver el ajuste «salud desactivada» de OTRO estudio.
-- La migración 20261218120000 (ya aplicada, no se toca) la hizo SECURITY DEFINER y limitó al rol `authenticated`
-- mirando la claim `role` del JWT. Esa comprobación dependía de la claim y no del rol real de la base: con el rol
-- `authenticated` y sin claims (o con otra claim `role`) la función devolvía el valor de cualquier estudio.
--
-- Esta migración la deja SECURITY INVOKER, sin comprobar claims: lee `studios` con los permisos de quien la llama.
--   · `authenticated`: la RLS de `studios` (own_studio_read + exige_doble_factor) solo le deja ver SU fila, así que
--     un estudio ajeno da `false` y el propio devuelve su valor, tenga o no claims.
--   · `service_role` y las funciones SECURITY DEFINER del propietario: saltan la RLS y leen cualquier estudio
--     (rutas del servidor y RPC que la necesitan).
--   · `anon` y PUBLIC: sin permiso de ejecución, como antes.
-- El disparador `salud_bloquear_escritura` es SECURITY INVOKER y sigue llamándola con `new.studio_id`: una escritura
-- de `authenticated` solo puede ser de su estudio (RLS), así que el bloqueo funciona igual que antes.
create or replace function public.estudio_salud_desactivada(p_studio text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $f$
  select coalesce((select s.politica_salud_desactivada from public.studios s where s.id = p_studio), false);
$f$;

revoke all on function public.estudio_salud_desactivada(text) from public, anon;
grant execute on function public.estudio_salud_desactivada(text) to authenticated, service_role;
