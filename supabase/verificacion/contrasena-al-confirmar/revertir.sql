-- Vuelta atrás de 20261224230000_contrasena_al_confirmar_correo. No devuelve contraseñas ya retiradas: esas
-- cuentas entran con el código del correo o crean otra con «¿Olvidaste tu contraseña?».
drop trigger if exists trg_contrasena_al_confirmar_correo on auth.users;
drop function if exists public.contrasena_al_confirmar_correo();
-- Si el rol no pudiera quitar el trigger de auth.users, en su lugar (deja la función sin efecto, sin tocar la tabla):
--   create or replace function public.contrasena_al_confirmar_correo() returns trigger
--   language plpgsql set search_path = '' as $f$ begin return new; end $f$;
