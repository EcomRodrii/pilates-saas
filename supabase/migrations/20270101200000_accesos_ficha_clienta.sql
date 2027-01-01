-- ─────────────────────────────────────────────────────────────────────────────
-- Acceso de quien YA es cliente del estudio y no tiene su correo en la ficha (1-ene-2027).
--
-- Hasta ahora, al entrar con un correo que no casaba con ninguna ficha nacía otra, vacía, y el estudio tenía que unirlas.
-- Ahora quien dice «ya soy cliente» deja una SOLICITUD y no se crea ficha. El estudio elige cuál es la suya y la cuenta
-- se vincula a esa ficha, que conserva su id y todo lo que cuelga de él.
--
-- Invitación personal: un enlace de un solo uso para UNA ficha. Canjearlo NO vincula: deja la solicitud apuntada a esa
-- ficha y el estudio la confirma. Así un enlace reenviado no da acceso a nada.
--
-- Atomicidad: pedir, canjear y crear una ficha nueva van de uno en uno por cuenta y estudio (candado consultivo), también
-- cuando la ficha la inserta el código del alta: lo vigila un disparador.
--
-- Nada de esto lo toca el navegador: la tabla y las funciones son solo del servidor (service_role).
--
-- Supresión (RGPD): BORRAR. Al marcar la ficha como borrada (suprimir o anonimizar) un disparador se lleva sus filas, sin
-- tocar `anonimizar_socio`; al borrar la cuenta, en cascada.
--
-- Retención: al resolverse o anularse, la fila se queda sin correo, nombre, móvil, firma ni huella, pero CONSERVA los
-- identificadores de la cuenta, la ficha y quién la creó o resolvió (seudonimizados, no anónimos). Una solicitud sin
-- contestar caduca a los 30 días y CONSERVA todos sus datos hasta que esa cuenta vuelva a pedir. Esta migración NO
-- programa ningún borrado: la purga es una decisión aparte (docs/acceso-clientes-retencion.md, con la vuelta atrás).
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
  -- La aceptación de las condiciones del estudio, dada al pedir. Al confirmar pasa a la ficha con SU hora.
  condiciones_firma    text,
  condiciones_hash     text,
  condiciones_en       timestamptz,
  condiciones_coincide boolean,
  ip_hmac       text,
  user_agent    text,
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
-- Invariante del repo (20261003102845): toda tabla con RLS lleva la restrictiva del segundo factor.
drop policy if exists exige_doble_factor on public.accesos_ficha;
create policy exige_doble_factor on public.accesos_ficha as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
-- `revoke ... from public` no basta: pg_default_acl da permisos directos a anon/authenticated.
revoke all on public.accesos_ficha from public, anon, authenticated;
grant all on public.accesos_ficha to service_role;

-- Resuelta por el camino que sea, la fila deja de guardar datos de la persona.
create or replace function public.accesos_ficha_minimizar()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.estado in ('APROBADA', 'RECHAZADA', 'ANULADA') then
    new.email := null; new.nombre := null; new.telefono := null; new.token_hash := null;
    new.condiciones_firma := null; new.condiciones_hash := null; new.condiciones_en := null; new.condiciones_coincide := null;
    new.ip_hmac := null; new.user_agent := null;
  end if;
  return new;
end;
$$;
revoke all on function public.accesos_ficha_minimizar() from public, anon, authenticated;

drop trigger if exists trg_accesos_ficha_minimizar on public.accesos_ficha;
create trigger trg_accesos_ficha_minimizar before insert or update on public.accesos_ficha
  for each row execute function public.accesos_ficha_minimizar();

-- Suprimir o anonimizar una ficha se lleva sus solicitudes e invitaciones.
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

-- Con una solicitud pendiente no nace otra ficha para esa cuenta, aunque las dos cosas lleguen a la vez.
create or replace function public.socios_no_duplicar_pendiente()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('acceso-ficha:' || new.studio_id || ':' || new.auth_user_id::text, 0));
  if exists (
    select 1 from public.accesos_ficha
     where studio_id = new.studio_id and auth_user_id = new.auth_user_id and estado = 'PENDIENTE'
       and creada_en >= now() - interval '30 days'
  ) then
    raise exception 'solicitud_pendiente' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.socios_no_duplicar_pendiente() from public, anon, authenticated;

drop trigger if exists trg_socios_no_duplicar_pendiente on public.socios;
create trigger trg_socios_no_duplicar_pendiente before insert on public.socios
  for each row when (new.auth_user_id is not null)
  execute function public.socios_no_duplicar_pendiente();

-- Si entra en una ficha por otro camino (su correo ya estaba en ella), la solicitud sobra.
create or replace function public.accesos_ficha_anular_al_entrar()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.accesos_ficha set estado = 'ANULADA', resuelta_en = now()
   where studio_id = new.studio_id and auth_user_id = new.auth_user_id and estado = 'PENDIENTE';
  return null;
end;
$$;
revoke all on function public.accesos_ficha_anular_al_entrar() from public, anon, authenticated;

drop trigger if exists trg_socios_anula_solicitud on public.socios;
create trigger trg_socios_anula_solicitud after update of auth_user_id on public.socios
  for each row when (new.auth_user_id is not null and new.auth_user_id is distinct from old.auth_user_id and new.borrado_en is null)
  execute function public.accesos_ficha_anular_al_entrar();

-- «Ya soy cliente» (sin enlace) y canje de invitación (con él). Todo o nada, e idempotente: repetirlo con la misma
-- cuenta (respuesta perdida, doble toque) no gasta nada dos veces.
create or replace function public.pedir_ficha_clienta(
  p_studio text, p_auth uuid, p_nombre text, p_telefono text, p_token_hash text,
  p_firma text, p_texto text, p_texto_hash text, p_coincide boolean, p_ip_hmac text, p_user_agent text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text;
  v_confirmado timestamptz;
  v_pendiente public.accesos_ficha%rowtype;
  v_invitacion public.accesos_ficha%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('acceso-ficha:' || p_studio || ':' || p_auth::text, 0));

  select email, email_confirmed_at into v_email, v_confirmado from auth.users where id = p_auth;
  if v_email is null or v_confirmado is null then return 'correo_sin_confirmar'; end if;
  if exists (select 1 from public.socios where studio_id = p_studio and auth_user_id = p_auth and borrado_en is null) then
    return 'ya_tienes_ficha';
  end if;
  if coalesce(btrim(p_firma), '') = '' or coalesce(btrim(p_texto), '') = '' or coalesce(p_texto_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'falta_aceptacion' using errcode = 'P0001';
  end if;

  -- Solo se firma lo que se ha visto: si el texto que traía quien pide no es el vigente, se le pide que lo lea otra vez.
  -- No se guarda nada ni se gasta el enlace.
  if p_coincide is not true then return 'condiciones_cambiadas'; end if;

  update public.accesos_ficha set estado = 'ANULADA', resuelta_en = now()
   where studio_id = p_studio and auth_user_id = p_auth and estado = 'PENDIENTE' and creada_en < now() - interval '30 days';
  select * into v_pendiente from public.accesos_ficha
   where studio_id = p_studio and auth_user_id = p_auth and estado = 'PENDIENTE' for update;

  if p_token_hash is not null then
    if v_pendiente.id is not null and v_pendiente.token_hash = p_token_hash then return 'pendiente'; end if;
    -- Dos cuentas a la vez: la segunda espera aquí y ya no la encuentra INVITADA.
    select * into v_invitacion from public.accesos_ficha
     where studio_id = p_studio and token_hash = p_token_hash and estado = 'INVITADA' and expira_en > now() for update;
    if v_invitacion.id is null then return 'enlace_no_valido'; end if;
  end if;

  -- Tope de solicitudes en espera por estudio, para TODA la que vaya a nacer (con enlace o sin él). Van de una en una por
  -- estudio, así que varias cuentas a la vez no lo saltan. Repetir la propia no cuenta, y un enlace que no cabe no se gasta.
  if v_pendiente.id is null then
    perform pg_advisory_xact_lock(hashtextextended('acceso-ficha-estudio:' || p_studio, 0));
    if (select count(*) from public.accesos_ficha
         where studio_id = p_studio and estado = 'PENDIENTE' and creada_en >= now() - interval '30 days') >= 300 then
      return 'demasiadas';
    end if;
  end if;

  insert into public.terminos_versiones (id, studio_id, hash, texto)
  values ('tv-' || p_studio || '-' || left(p_texto_hash, 16), p_studio, p_texto_hash, p_texto)
  on conflict do nothing;

  if v_pendiente.id is not null then
    -- Primero se gasta la invitación (que suelta su token) y después la solicitud lo toma.
    if v_invitacion.id is not null then
      update public.accesos_ficha set estado = 'ANULADA', resuelta_en = now() where id = v_invitacion.id;
    end if;
    update public.accesos_ficha
       set email = v_email, nombre = p_nombre, telefono = p_telefono,
           socio_id = coalesce(v_invitacion.socio_id, socio_id), token_hash = coalesce(p_token_hash, token_hash),
           condiciones_firma = p_firma, condiciones_hash = p_texto_hash, condiciones_en = now(),
           condiciones_coincide = p_coincide, ip_hmac = p_ip_hmac, user_agent = left(p_user_agent, 256)
     where id = v_pendiente.id;
  elsif v_invitacion.id is not null then
    -- `creada_en` pasa a ser la de la solicitud, no la del enlace: de ella cuentan la caducidad y el orden.
    update public.accesos_ficha
       set estado = 'PENDIENTE', auth_user_id = p_auth, email = v_email, nombre = p_nombre, telefono = p_telefono,
           creada_en = now(), expira_en = null,
           condiciones_firma = p_firma, condiciones_hash = p_texto_hash, condiciones_en = now(),
           condiciones_coincide = p_coincide, ip_hmac = p_ip_hmac, user_agent = left(p_user_agent, 256)
     where id = v_invitacion.id;
  else
    insert into public.accesos_ficha
      (studio_id, estado, auth_user_id, email, nombre, telefono,
       condiciones_firma, condiciones_hash, condiciones_en, condiciones_coincide, ip_hmac, user_agent)
    values
      (p_studio, 'PENDIENTE', p_auth, v_email, p_nombre, p_telefono,
       p_firma, p_texto_hash, now(), p_coincide, p_ip_hmac, left(p_user_agent, 256));
  end if;
  return 'pendiente';
end;
$$;
revoke all on function public.pedir_ficha_clienta(text, uuid, text, text, text, text, text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.pedir_ficha_clienta(text, uuid, text, text, text, text, text, text, boolean, text, text) to service_role;

-- El estudio confirma: vincula la cuenta a la ficha elegida. Devuelve 'ok' o por qué no, sin dejar nada a medias. El
-- correo que se pone es el verificado AHORA en la cuenta, no el que tenía al pedirlo.
create or replace function public.vincular_ficha_clienta(
  p_studio text, p_acceso uuid, p_socio text, p_por uuid, p_confirma_correo boolean
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_auth uuid;
  v_email text;
  v_confirmado timestamptz;
  a public.accesos_ficha%rowtype;
  s public.socios%rowtype;
begin
  select auth_user_id into v_auth from public.accesos_ficha where id = p_acceso and studio_id = p_studio;
  if v_auth is null then return 'solicitud_no_pendiente'; end if;
  perform pg_advisory_xact_lock(hashtextextended('acceso-ficha:' || p_studio || ':' || v_auth::text, 0));

  select * into a from public.accesos_ficha where id = p_acceso and studio_id = p_studio for update;
  if a.id is null or a.estado <> 'PENDIENTE' or a.creada_en < now() - interval '30 days' then return 'solicitud_no_pendiente'; end if;

  select email, email_confirmed_at into v_email, v_confirmado from auth.users where id = a.auth_user_id;
  if v_email is null or v_confirmado is null then return 'correo_sin_confirmar'; end if;
  if lower(v_email) <> lower(a.email) then
    -- Cambió de correo después de pedirlo: se enseña el de ahora y el estudio vuelve a mirar.
    update public.accesos_ficha set email = v_email where id = a.id;
    return 'correo_cambiado';
  end if;

  select * into s from public.socios where id = p_socio and studio_id = p_studio and borrado_en is null for update;
  if s.id is null then return 'ficha_no_valida'; end if;
  if s.auth_user_id is not null then return 'la_ficha_ya_tiene_cuenta'; end if;
  if exists (select 1 from public.socios where studio_id = p_studio and auth_user_id = a.auth_user_id and borrado_en is null) then
    return 'esa_cuenta_ya_tiene_ficha';
  end if;
  -- Otra ficha con ese correo (p. ej. de una compra sin cuenta) no se mezcla sola: primero se unen a mano.
  if exists (select 1 from public.socios where studio_id = p_studio and id <> s.id and lower(email) = lower(v_email)) then
    return 'correo_en_otra_ficha';
  end if;
  if coalesce(btrim(s.email), '') <> '' and lower(btrim(s.email)) <> lower(v_email) and not coalesce(p_confirma_correo, false) then
    return 'correo_distinto';
  end if;

  update public.accesos_ficha set estado = 'APROBADA', socio_id = s.id, resuelta_en = now(), resuelta_por = p_por
   where id = a.id;
  -- Una ficha ya borrada que aún retenga la cuenta chocaría con el índice único (auth_user_id, studio_id).
  update public.socios set auth_user_id = null where studio_id = p_studio and auth_user_id = a.auth_user_id;
  update public.socios set auth_user_id = a.auth_user_id, email = v_email where id = s.id;

  -- Las condiciones que aceptó al pedir. `a` es la foto de antes de minimizar. En la ficha solo si no constaba ninguna
  -- (no se pisa la que firmó antes); en el historial, siempre: es la traza de lo que aceptó esta cuenta.
  if a.condiciones_hash is not null then
    update public.socios
       set aceptacion_fecha = a.condiciones_en, aceptacion_firma = a.condiciones_firma, aceptacion_origen = 'PORTAL',
           aceptacion_version = (select texto from public.terminos_versiones where studio_id = p_studio and hash = a.condiciones_hash)
     where id = s.id and aceptacion_fecha is null;
    insert into public.aceptaciones_contrato_eventos
      (studio_id, socio_id, en, origen, texto_hash, texto_cliente_coincide, firma, actor_uid, actor_rol, ip_hmac, user_agent)
    values
      (p_studio, s.id, a.condiciones_en, 'PORTAL', a.condiciones_hash, a.condiciones_coincide, a.condiciones_firma,
       a.auth_user_id, 'SOCIA', a.ip_hmac, a.user_agent);
  end if;

  update public.accesos_ficha set estado = 'ANULADA', resuelta_en = now(), resuelta_por = p_por
   where studio_id = p_studio and socio_id = s.id and estado = 'INVITADA';
  return 'ok';
end;
$$;
revoke all on function public.vincular_ficha_clienta(text, uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.vincular_ficha_clienta(text, uuid, text, uuid, boolean) to service_role;
