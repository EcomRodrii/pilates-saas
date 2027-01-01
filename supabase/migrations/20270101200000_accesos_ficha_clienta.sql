-- ─────────────────────────────────────────────────────────────────────────────
-- Acceso de quien YA es cliente del estudio y no tiene su correo en la ficha (1-ene-2027).
--
-- Hasta ahora, al entrar con un correo que no casaba con ninguna ficha nacía otra, vacía, y el estudio tenía que unirlas.
-- Ahora quien dice «ya soy cliente» deja una SOLICITUD y no se crea ficha. El estudio elige cuál es la suya y la cuenta
-- se vincula a esa ficha, que conserva su id y todo lo que cuelga de él.
--
-- Invitación personal: el estudio genera un enlace de un solo uso para UNA ficha. Canjearlo NO vincula: deja la
-- solicitud apuntada a esa ficha, y el estudio la confirma. Así un enlace reenviado no da acceso a nada.
--
-- Nada de esto lo toca el navegador: la tabla y la función son solo del servidor (service_role).
-- Supresión (RGPD): BORRAR. Al marcar la ficha como borrada (suprimir o anonimizar) un disparador se lleva sus filas, sin
-- tocar `anonimizar_socio`; al borrar la cuenta, en cascada. Al resolver una solicitud se borran nombre y teléfono. Un
-- cron borra las de más de 90 días.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.accesos_ficha (
  id            uuid primary key default gen_random_uuid(),
  studio_id     text not null references public.studios(id) on delete cascade,
  estado        text not null,
  -- INVITADA/PENDIENTE: la ficha propuesta (solo con invitación). APROBADA: la vinculada.
  socio_id      text references public.socios(id) on delete cascade,
  auth_user_id  uuid references auth.users(id) on delete cascade,
  email         text,
  nombre        text,
  telefono      text,
  -- SHA-256 en hexadecimal del enlace. El enlace en claro no se guarda.
  token_hash    text,
  expira_en     timestamptz,
  creada_en     timestamptz not null default now(),
  creada_por    uuid,
  resuelta_en   timestamptz,
  resuelta_por  uuid,
  constraint accesos_ficha_estado_check check (estado in ('INVITADA', 'PENDIENTE', 'APROBADA', 'RECHAZADA', 'ANULADA')),
  constraint accesos_ficha_invitada_check check (estado <> 'INVITADA' or (socio_id is not null and token_hash is not null and expira_en is not null)),
  constraint accesos_ficha_pendiente_check check (estado <> 'PENDIENTE' or (auth_user_id is not null and email is not null))
);

-- Una solicitud abierta por cuenta y estudio, y una invitación viva por ficha.
create unique index if not exists uq_accesos_ficha_pendiente on public.accesos_ficha (studio_id, auth_user_id) where estado = 'PENDIENTE';
create unique index if not exists uq_accesos_ficha_invitada on public.accesos_ficha (studio_id, socio_id) where estado = 'INVITADA';
create unique index if not exists uq_accesos_ficha_token on public.accesos_ficha (token_hash) where token_hash is not null;
create index if not exists idx_accesos_ficha_studio on public.accesos_ficha (studio_id, estado, creada_en);
create index if not exists idx_accesos_ficha_socio on public.accesos_ficha (socio_id);
create index if not exists idx_accesos_ficha_auth on public.accesos_ficha (auth_user_id);

alter table public.accesos_ficha enable row level security;
-- `revoke ... from public` no basta: pg_default_acl da permisos directos a anon/authenticated.
revoke all on public.accesos_ficha from public, anon, authenticated;
grant all on public.accesos_ficha to service_role;

-- Suprimir o anonimizar una ficha se lleva sus solicitudes e invitaciones (tienen correo y nombre).
create or replace function public.accesos_ficha_borrar_al_suprimir()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.accesos_ficha
   where studio_id = old.studio_id
     and (socio_id = old.id or (old.auth_user_id is not null and auth_user_id = old.auth_user_id));
  return null;
end;
$$;
revoke all on function public.accesos_ficha_borrar_al_suprimir() from public, anon, authenticated;

drop trigger if exists trg_socios_borra_accesos on public.socios;
create trigger trg_socios_borra_accesos after update of borrado_en on public.socios
  for each row when (old.borrado_en is null and new.borrado_en is not null)
  execute function public.accesos_ficha_borrar_al_suprimir();

-- Nada se guarda más de 90 días, lo mire alguien o no (también en estudios que ya han cerrado).
select cron.schedule('purgar-accesos-ficha', '41 3 * * *',
  $$delete from public.accesos_ficha where creada_en < now() - interval '90 days'$$);

-- Aprobar una solicitud: vincula la cuenta a la ficha elegida. Con candado sobre las dos filas, de modo que dos
-- aprobaciones a la vez (de la misma solicitud o sobre la misma ficha) solo dejen pasar una.
create or replace function public.vincular_ficha_clienta(p_studio text, p_acceso uuid, p_socio text, p_por uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  a public.accesos_ficha%rowtype;
  s public.socios%rowtype;
begin
  select * into a from public.accesos_ficha where id = p_acceso and studio_id = p_studio for update;
  if a.id is null or a.estado <> 'PENDIENTE' then
    raise exception 'solicitud_no_pendiente' using errcode = 'P0001';
  end if;
  select * into s from public.socios where id = p_socio and studio_id = p_studio and borrado_en is null for update;
  if s.id is null then raise exception 'ficha_no_valida' using errcode = 'P0001'; end if;
  if s.auth_user_id is not null then raise exception 'la_ficha_ya_tiene_cuenta' using errcode = 'P0001'; end if;
  if exists (select 1 from public.socios where studio_id = p_studio and auth_user_id = a.auth_user_id and borrado_en is null) then
    raise exception 'esa_cuenta_ya_tiene_ficha' using errcode = 'P0001';
  end if;

  -- Una ficha ya borrada que aún retenga la cuenta chocaría con el índice único (auth_user_id, studio_id).
  update public.socios set auth_user_id = null where studio_id = p_studio and auth_user_id = a.auth_user_id;
  update public.socios set auth_user_id = a.auth_user_id, email = a.email where id = s.id;

  update public.accesos_ficha
     set estado = 'APROBADA', socio_id = s.id, nombre = null, telefono = null, resuelta_en = now(), resuelta_por = p_por
   where id = a.id;
  update public.accesos_ficha set estado = 'ANULADA', resuelta_en = now(), resuelta_por = p_por
   where studio_id = p_studio and socio_id = s.id and estado = 'INVITADA';
end;
$$;
revoke all on function public.vincular_ficha_clienta(text, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.vincular_ficha_clienta(text, uuid, text, uuid) to service_role;
