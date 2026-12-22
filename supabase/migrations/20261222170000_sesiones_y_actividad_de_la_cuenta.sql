-- ═══════════════════════════════════════════════════════════════════════════
-- Mi perfil · sesiones abiertas y actividad de seguridad de la cuenta.
--
--   · `sesiones_de_cuenta` / `cerrar_sesion_de_cuenta`: la lista de sesiones de
--     una cuenta (auth.sessions no está expuesta) y el cierre de una. Solo el
--     servidor, que pasa siempre el usuario del token ya verificado.
--     Cerrar borra la sesión y su refresh token; el token de acceso que ya
--     estuviera emitido sigue valiendo hasta que caduca (≤ 1 h).
--   · `actividad_cuenta`: los cambios de acceso (contraseña, email, segundo
--     paso, Google/Apple). Los apuntan TRIGGERS sobre `auth.*`, no el
--     navegador: no se pueden inventar ni saltar. Se enseñan 12 meses; las más
--     antiguas las borra un cron diario.
--   · `push_subscription.sesion_id`: qué sesión registró cada dispositivo de avisos,
--     para que al cerrarla deje de recibirlos.
--     Los triggers nunca tumban la operación de Supabase Auth: si apuntar
--     falla, se avisa en el log y el cambio sigue.
-- ═══════════════════════════════════════════════════════════════════════════

-- Con una transacción larga sobre `auth.*`, mejor fallar y reintentar que encolar los accesos detrás.
set lock_timeout = '3s';

create table if not exists public.actividad_cuenta (
  id bigint generated always as identity primary key,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  tipo text not null check (tipo in (
    'contrasena_cambiada', 'email_cambiado', 'doble_factor_activado', 'doble_factor_desactivado',
    'metodo_conectado', 'metodo_desconectado'
  )),
  detalle text,
  creado_en timestamptz not null default now()
);
create index if not exists actividad_cuenta_usuario on public.actividad_cuenta (auth_user_id, creado_en desc);

comment on table public.actividad_cuenta is
  'Cambios de acceso de cada cuenta, apuntados por triggers de auth.*. Solo servidor. Se enseñan 12 meses.';
comment on column public.actividad_cuenta.detalle is
  'El proveedor (google, apple) en los métodos conectados. Nunca emails ni secretos.';

alter table public.actividad_cuenta enable row level security;
revoke all on table public.actividad_cuenta from anon, authenticated;
drop policy if exists exige_doble_factor on public.actividad_cuenta;
create policy exige_doble_factor on public.actividad_cuenta as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

create or replace function public.apuntar_actividad_cuenta(p_usuario uuid, p_tipo text, p_detalle text default null)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  -- Al borrar la cuenta, las cascadas de auth.* disparan los triggers: ya no hay a quién apuntar.
  insert into public.actividad_cuenta (auth_user_id, tipo, detalle)
    select u.id, p_tipo, p_detalle from auth.users u where u.id = p_usuario;
  delete from public.actividad_cuenta where auth_user_id = p_usuario and creado_en < now() - interval '12 months';
exception when others then
  raise warning 'apuntar_actividad_cuenta: %', sqlstate;
end;
$$;
revoke execute on function public.apuntar_actividad_cuenta(uuid, text, text) from public, anon, authenticated;

create or replace function public.actividad_al_cambiar_usuario()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password and coalesce(new.encrypted_password, '') <> '' then
    perform public.apuntar_actividad_cuenta(new.id, 'contrasena_cambiada');
  end if;
  if new.email is distinct from old.email and coalesce(old.email, '') <> '' then
    perform public.apuntar_actividad_cuenta(new.id, 'email_cambiado');
  end if;
  return null;
end;
$$;
revoke execute on function public.actividad_al_cambiar_usuario() from public, anon, authenticated;
drop trigger if exists trg_actividad_cuenta_usuario on auth.users;
create trigger trg_actividad_cuenta_usuario
  after update of encrypted_password, email on auth.users
  for each row execute function public.actividad_al_cambiar_usuario();

-- El factor de la zona interna de Tentare no cuenta (igual que en `tiene_factor_de_cuenta`).
create or replace function public.actividad_al_cambiar_factor()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.status::text = 'verified' and old.friendly_name is distinct from 'Tentare Internal' then
      perform public.apuntar_actividad_cuenta(old.user_id, 'doble_factor_desactivado');
    end if;
  elsif new.status::text = 'verified' and old.status::text is distinct from 'verified'
        and new.friendly_name is distinct from 'Tentare Internal' then
    perform public.apuntar_actividad_cuenta(new.user_id, 'doble_factor_activado');
  end if;
  return null;
end;
$$;
revoke execute on function public.actividad_al_cambiar_factor() from public, anon, authenticated;
drop trigger if exists trg_actividad_cuenta_factor on auth.mfa_factors;
create trigger trg_actividad_cuenta_factor
  after update of status or delete on auth.mfa_factors
  for each row execute function public.actividad_al_cambiar_factor();

create or replace function public.actividad_al_cambiar_identidad()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.provider in ('google', 'apple') then
      perform public.apuntar_actividad_cuenta(old.user_id, 'metodo_desconectado', old.provider);
    end if;
  elsif new.provider in ('google', 'apple') then
    perform public.apuntar_actividad_cuenta(new.user_id, 'metodo_conectado', new.provider);
  end if;
  return null;
end;
$$;
revoke execute on function public.actividad_al_cambiar_identidad() from public, anon, authenticated;
drop trigger if exists trg_actividad_cuenta_identidad on auth.identities;
create trigger trg_actividad_cuenta_identidad
  after insert or delete on auth.identities
  for each row execute function public.actividad_al_cambiar_identidad();

create or replace function public.sesiones_de_cuenta(p_usuario uuid)
returns table (id uuid, user_agent text, ip text, creada_en timestamptz, ultima_en timestamptz)
language sql stable security definer set search_path = public, auth, pg_temp
as $$
  select s.id, s.user_agent, host(s.ip), s.created_at,
         -- `refreshed_at` es `timestamp` sin zona, en UTC.
         greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'UTC')
    from auth.sessions s
   where s.user_id = p_usuario and (s.not_after is null or s.not_after > now())
   order by 5 desc nulls last
   limit 50;
$$;
revoke all on function public.sesiones_de_cuenta(uuid) from public, anon, authenticated;
grant execute on function public.sesiones_de_cuenta(uuid) to service_role;

alter table public.push_subscription add column if not exists sesion_id uuid;
comment on column public.push_subscription.sesion_id is
  'La sesión de Auth que registró el dispositivo. NULL en los anteriores, hasta que vuelvan a abrir la app.';

create or replace function public.cerrar_sesion_de_cuenta(p_usuario uuid, p_sesion uuid)
returns boolean language plpgsql security definer set search_path = public, auth, pg_temp
as $$
begin
  delete from auth.sessions s where s.id = p_sesion and s.user_id = p_usuario;
  if not found then return false; end if;
  delete from public.push_subscription p where p.user_id = p_usuario and p.sesion_id = p_sesion;
  return true;
end;
$$;
revoke all on function public.cerrar_sesion_de_cuenta(uuid, uuid) from public, anon, authenticated;
grant execute on function public.cerrar_sesion_de_cuenta(uuid, uuid) to service_role;

-- Purga diaria: también las cuentas que no vuelven a generar ningún cambio.
select cron.unschedule('actividad-cuenta-purgar')
 where exists (select 1 from cron.job where jobname = 'actividad-cuenta-purgar');
select cron.schedule(
  'actividad-cuenta-purgar',
  '41 3 * * *',
  $$delete from public.actividad_cuenta where creado_en < now() - interval '12 months'$$
);

reset lock_timeout;
