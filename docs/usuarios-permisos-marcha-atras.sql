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

-- Solo mientras existan las columnas: así se puede ejecutar dos veces seguidas.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and table_name = 'instructores' and column_name = 'cuenta_bloqueada') then
    return;
  end if;

  -- A quienes se quitó el acceso o no dan clases, y las fichas pendientes de la misma sede con el
  -- correo de una cuenta apartada: sin el trigger, esa cuenta podría unirse a ellas.
  insert into public.usuarios_permisos_marcha_atras
    (studio_id, instructor_id, cuenta_bloqueada, acceso_bloqueado, da_clases, estaba_activa)
  select p.studio_id, p.id, coalesce(p.cuenta_bloqueada, q.cuenta_bloqueada),
         p.acceso_bloqueado or q.cuenta_bloqueada is not null, p.da_clases, p.activo
    from public.instructores p
    left join lateral (
      select b.cuenta_bloqueada from public.instructores b
        left join auth.users u on u.id = b.cuenta_bloqueada
       where p.auth_user_id is null and not p.acceso_bloqueado and p.activo is distinct from false
         and b.studio_id = p.studio_id and b.acceso_bloqueado and b.id <> p.id
         and lower(p.email) in (lower(u.email), lower(b.email))
       limit 1
    ) q on true
   where p.acceso_bloqueado or not p.da_clases or q.cuenta_bloqueada is not null
  on conflict (studio_id, instructor_id) do update
    set cuenta_bloqueada = coalesce(excluded.cuenta_bloqueada, public.usuarios_permisos_marcha_atras.cuenta_bloqueada),
        acceso_bloqueado = excluded.acceso_bloqueado, da_clases = excluded.da_clases,
        estaba_activa = excluded.estaba_activa, guardado_en = now();

  update public.instructores i set activo = false
   where i.activo is distinct from false
     and exists (select 1 from public.usuarios_permisos_marcha_atras m
                  where m.studio_id = i.studio_id and m.instructor_id = i.id and m.acceso_bloqueado
                    and m.guardado_en = now()); -- solo lo anotado en esta vuelta
end $$;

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

  v_def := pg_get_functiondef('public.purgar_estudio_vencido(text, boolean)'::regprocedure);
  execute replace(v_def, 'telefono = null, auth_user_id = null, cuenta_bloqueada = null,', 'telefono = null, auth_user_id = null,');
  v_def := pg_get_functiondef('public.cerrar_acceso_estudio(text, boolean)'::regprocedure);
  execute replace(v_def,
    'set auth_user_id = null, cuenta_bloqueada = null where studio_id = p_studio_id and (auth_user_id is not null or cuenta_bloqueada is not null);',
    'set auth_user_id = null where studio_id = p_studio_id and auth_user_id is not null;');

  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and (p.prosrc like '%cuenta_bloqueada%' or p.prosrc like '%da_clases%')) then
    raise exception 'quedan funciones que usan las columnas que se van a quitar: revisar a mano';
  end if;
end $$;

alter table public.instructores drop constraint if exists instructores_bloqueada_sin_cuenta;
alter table public.instructores
  drop column if exists da_clases,
  drop column if exists acceso_bloqueado,
  drop column if exists cuenta_bloqueada;
