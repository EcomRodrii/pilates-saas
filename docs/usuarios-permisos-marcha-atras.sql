-- Marcha atrás de 20261222160000_usuarios_y_permisos.sql. NO es una migración: se ejecuta a mano,
-- después de revertir el despliegue y solo con autorización, en una sola transacción:
--
--   psql "$URL" --single-transaction -v ON_ERROR_STOP=1 -f docs/usuarios-permisos-marcha-atras.sql
--
-- No devuelve el acceso a nadie. A quien se le había quitado se le da de baja: sin esa baja, el
-- código anterior le dejaría volver a unirse con su correo. La cuenta apartada queda anotada.

create table if not exists public.usuarios_permisos_marcha_atras (
  studio_id text not null references public.studios(id) on delete cascade,
  instructor_id text not null,
  cuenta_bloqueada uuid,
  acceso_bloqueado boolean not null,
  da_clases boolean not null,
  estaba_activa boolean,
  guardado_en timestamptz not null default now(),
  primary key (studio_id, instructor_id)
);
alter table public.usuarios_permisos_marcha_atras enable row level security;
revoke all on public.usuarios_permisos_marcha_atras from anon, authenticated;

insert into public.usuarios_permisos_marcha_atras
  (studio_id, instructor_id, cuenta_bloqueada, acceso_bloqueado, da_clases, estaba_activa)
select studio_id, id, cuenta_bloqueada, acceso_bloqueado, da_clases, activo
  from public.instructores
 where acceso_bloqueado or not da_clases
on conflict (studio_id, instructor_id) do nothing;

update public.instructores set activo = false where acceso_bloqueado and activo is distinct from false;

drop trigger if exists trg_instructores_guardia_acceso on public.instructores;
drop function if exists public.instructores_guardia_acceso();
drop function if exists public.usuarios_cambiar_acceso(text, text, uuid, text, boolean);
drop function if exists public.usuarios_transferir_propiedad(text, text, uuid);

do $$
declare
  v_def text := pg_get_functiondef('public.rankear_candidatas(text, text)'::regprocedure);
begin
  execute replace(v_def, E'AND i.activo = true\n    AND i.da_clases', 'AND i.activo = true');
  v_def := pg_get_functiondef('public.anonimizar_instructor(text, text, uuid)'::regprocedure);
  v_def := replace(v_def, 'i.activo, i.auth_user_id, i.cuenta_bloqueada', 'i.activo, i.auth_user_id');
  v_def := replace(v_def,
    'v_uid := coalesce(v_ficha.auth_user_id, (select u.id from auth.users u where u.id = v_ficha.cuenta_bloqueada),',
    'v_uid := coalesce(v_ficha.auth_user_id,');
  v_def := replace(v_def,
    'telefono = null, auth_user_id = null, cuenta_bloqueada = null, acceso_bloqueado = false,',
    'telefono = null, auth_user_id = null,');
  if position('cuenta_bloqueada' in v_def) > 0 then
    raise exception 'anonimizar_instructor sigue usando cuenta_bloqueada: revisar a mano';
  end if;
  execute v_def;
end $$;

alter table public.instructores drop constraint if exists instructores_bloqueada_sin_cuenta;
alter table public.instructores
  drop column if exists da_clases,
  drop column if exists acceso_bloqueado,
  drop column if exists cuenta_bloqueada;
