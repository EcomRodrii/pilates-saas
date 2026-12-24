-- Preflight de 20261224230000_contrasena_al_confirmar_correo. SOLO LEE: una fila por comprobación, todas deben dar `ok`.
-- Fuera de SQL, antes de aplicar: el código de app/api/auth/otp/verificar que fija la contraseña, desplegado, y la
-- plantilla de «confirmar alta» del proyecto, solo con código (sin enlace).
select 'columnas de auth.users' as comprobacion, count(*) = 3 as ok
  from information_schema.columns
 where table_schema = 'auth' and table_name = 'users'
   and column_name in ('encrypted_password', 'email_confirmed_at', 'confirmation_token')
union all
select 'nombre de función libre', to_regprocedure('public.contrasena_al_confirmar_correo()') is null
union all
select 'nombre de trigger libre', not exists (
  select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'trg_contrasena_al_confirmar_correo')
union all
select 'permiso para crear el trigger', has_table_privilege(current_user, 'auth.users', 'TRIGGER')
union all
select 'migración sin registrar', not exists (
  select 1 from supabase_migrations.schema_migrations
   where version = '20261224230000' or name = 'contrasena_al_confirmar_correo');
