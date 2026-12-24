-- Al confirmar un correo por primera vez, la contraseña de la cuenta la fija quien confirma: la que
-- hubiera antes no se conserva. Va en la misma sentencia que la confirmación.
--
-- Solo actúa cuando hay un alta pendiente (`confirmation_token`). No toca cuentas ya confirmadas ni las
-- que el servidor crea ya confirmadas.
--
-- ⚠️ NO APLICAR sin tener desplegado el código que, al confirmar, vuelve a poner la contraseña escrita
-- (app/api/auth/otp/verificar). Preflight y vuelta atrás en supabase/verificacion/contrasena-al-confirmar/.

create or replace function public.contrasena_al_confirmar_correo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.encrypted_password := '';
  return new;
end;
$$;

revoke all on function public.contrasena_al_confirmar_correo() from public, anon, authenticated;

drop trigger if exists trg_contrasena_al_confirmar_correo on auth.users;
create trigger trg_contrasena_al_confirmar_correo
  before update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null
        and new.email_confirmed_at is not null
        and coalesce(old.confirmation_token, '') <> '')
  execute function public.contrasena_al_confirmar_correo();
