-- Reservas por WhatsApp (apagadas por defecto): identidad por estudio, vinculación de un solo uso, pausa «hablar con el
-- estudio», enlaces de pago ligados a una alumna/clase/tarifa y salidas con reserva atómica (un envío de resultado incierto
-- NUNCA se reenvía solo).
--
-- ⚠️ NO aplicada en producción: requiere autorización expresa. Solo servidor (RLS activa y sin políticas; ni anon ni
-- authenticated), igual que `campana_envios`.
--
-- Qué NO guarda: ni el texto de los mensajes, ni nombres de perfil, ni datos de salud. `contacto_ref` es lo mínimo para
-- contestar y para reconocer a la misma persona: `tel:+34…` (E.164) o `bsuid:<id>` (identificador de usuario de Meta por
-- negocio) — es dato personal: lo borra un trigger al suprimir la ficha (abajo) y la supresión del estudio lo arrastra (cascade).
--
-- Supresión (RGPD): CONSERVAR en `anonimizar_socio` (la función no las toca; `whatsapp_identidades` y `whatsapp_enlaces_pago`
-- se vacían por trigger, no por la función). Al suprimir/anonimizar la ficha (`borrado_en` o correo `borrado+…@anon.invalid`, mismo criterio que
-- `api_eventos_olvidar_clienta`) un trigger BORRA sus identidades y sus enlaces de pago, sin tocar `anonimizar_socio`.
-- `purgar_whatsapp_reservas` (diaria): vinculaciones, conversaciones NO pausadas y salidas a los 30 días; salidas inciertas, enlaces de
-- pago y entregados a los 100. Las conversaciones pausadas no caducan.

set local lock_timeout = '5s';

-- ── Identidad por estudio ────────────────────────────────────────────────────────────────────────
create table if not exists public.whatsapp_identidades (
  studio_id    text not null references public.studios(id) on delete cascade,
  contacto_ref text not null check (contacto_ref ~ '^(tel:\+[0-9]{6,15}|bsuid:[A-Za-z0-9._:-]{4,120})$'),
  socio_id     text not null references public.socios(id) on delete cascade,
  -- Solo vale 'vinculacion' (la alumna lo confirmó con su sesión), y es lo único que escribe la app.
  origen       text not null check (origen in ('telefono-unico', 'vinculacion', 'aprendido')),
  -- Solo teléfono: las fichas que tenían ese número al usarse por primera vez tras confirmar (null = aún sin anotar). Si
  -- cambian, se vuelve a pedir el enlace.
  fichas_numero text[],
  -- Último mensaje (o la confirmación): la de solo teléfono caduca por inactividad.
  vista_en     timestamptz not null default now(),
  creada_en    timestamptz not null default now(),
  primary key (studio_id, contacto_ref)
);
create index if not exists whatsapp_identidades_por_socio on public.whatsapp_identidades (studio_id, socio_id);

-- ── Vinculación segura de un solo uso ────────────────────────────────────────────────────────────
create table if not exists public.whatsapp_vinculaciones (
  id           text primary key,
  studio_id    text not null references public.studios(id) on delete cascade,
  contacto_ref text not null,
  -- Solo el hash (sha-256) del token: quien lea la tabla no puede usar un enlace vivo.
  token_hash   text not null unique,
  expira_en    timestamptz not null,
  usada_en     timestamptz,
  creada_en    timestamptz not null default now()
);
create index if not exists whatsapp_vinculaciones_caducadas on public.whatsapp_vinculaciones (expira_en);

-- ── Pausa por «hablar con el estudio» ────────────────────────────────────────────────────────────
create table if not exists public.whatsapp_conversaciones (
  studio_id    text not null references public.studios(id) on delete cascade,
  contacto_ref text not null,
  humano_hasta timestamptz,
  -- Las dos referencias de una misma persona (teléfono y BSUID) comparten grupo: se reanudan juntas. También es lo único
  -- que viaja al panel para reanudar.
  grupo        uuid not null default gen_random_uuid(),
  actualizada_en timestamptz not null default now(),
  primary key (studio_id, contacto_ref)
);

-- ── Enlaces de pago ligados a alumna + clase + tarifa ────────────────────────────────────────────
create table if not exists public.whatsapp_enlaces_pago (
  id                  text primary key,
  studio_id           text not null references public.studios(id) on delete cascade,
  socio_id            text not null references public.socios(id) on delete cascade,
  sesion_id           text not null,
  plan_id             text not null,
  contacto_ref        text not null,
  token_hash          text not null unique,
  -- Lo que se le DIJO en el chat. El importe real lo decide siempre el checkout; si cambia, el chat no promete otro.
  importe_centimos    integer not null check (importe_centimos > 0),
  expira_en           timestamptz not null,
  checkout_session_id text,
  -- Cuándo se le contó el desenlace (reserva confirmada / sin plaza): una sola vez por enlace.
  notificado_en       timestamptz,
  creado_en           timestamptz not null default now()
);
create index if not exists whatsapp_enlaces_pago_por_checkout on public.whatsapp_enlaces_pago (checkout_session_id) where checkout_session_id is not null;
create index if not exists whatsapp_enlaces_pago_por_socio on public.whatsapp_enlaces_pago (studio_id, socio_id, sesion_id);

-- ── Salidas: la fila ES la reserva del envío ─────────────────────────────────────────────────────
create table if not exists public.whatsapp_salidas (
  studio_id     text not null references public.studios(id) on delete cascade,
  clave         text not null check (length(clave) between 1 and 200),
  estado        text not null check (estado in ('RESERVADO', 'ENVIADO', 'FALLIDO', 'INCIERTO')),
  clase_fallo   text check (clase_fallo is null or clase_fallo in ('DEFINITIVO', 'RECUPERABLE', 'INCIERTO')),
  intentos      integer not null default 1,
  reservado_en  timestamptz not null default now(),
  reserva_token text,
  provider_id   text,
  -- sha256 del destino (solo dígitos): para conciliar un envío INCIERTO cuando Meta avisa de que salió. Nunca el número.
  destino_hash  text,
  actualizada_en timestamptz not null default now(),
  primary key (studio_id, clave)
);
create index if not exists whatsapp_salidas_pendientes on public.whatsapp_salidas (reservado_en) where estado in ('RESERVADO', 'INCIERTO');

-- ── Mensajes de servicio entregados (cupo mensual por número) ────────────────────────────────────
-- Una fila por mensaje: el mismo aviso repetido no suma. Sin texto; el id de Meta puede llevar codificado el número.
create table if not exists public.whatsapp_servicio_entregados (
  studio_id  text not null references public.studios(id) on delete cascade,
  wamid      text not null check (length(wamid) between 1 and 200),
  numero_id  text not null,
  mes        text not null check (mes ~ '^[0-9]{4}-[0-9]{2}$'),
  creado_en  timestamptz not null default now(),
  primary key (studio_id, wamid)
);
create index if not exists whatsapp_servicio_por_mes on public.whatsapp_servicio_entregados (studio_id, numero_id, mes);

do $$
declare t text;
begin
  foreach t in array array['whatsapp_identidades', 'whatsapp_vinculaciones', 'whatsapp_conversaciones', 'whatsapp_enlaces_pago', 'whatsapp_salidas', 'whatsapp_servicio_entregados'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists exige_doble_factor on public.%I', t);
    execute format('create policy exige_doble_factor on public.%I as restrictive for all to authenticated using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()))', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end $$;

-- ── Reserva atómica de una salida ────────────────────────────────────────────────────────────────
--   RESERVADO  es TUYA: llama a Meta y registra el resultado con tu token.
--   YA_ENVIADO ya salió.   EN_CURSO otra ejecución la tiene hace poco.
--   INCIERTO   puede haber salido (timeout, caída): NO se reenvía a ciegas, nunca.
--   DEFINITIVO falló sin remedio.   AGOTADO fallos recuperables sin intentos.
create or replace function public.reservar_salida_whatsapp(
  p_studio_id text, p_clave text, p_token text, p_max_intentos integer default 3, p_caduca_minutos integer default 5,
  p_destino_hash text default null
) returns text
language plpgsql security definer set search_path = public, pg_temp
as $function$
declare
  v_filas integer; v_estado text; v_clase text; v_intentos integer; v_reservado timestamptz;
begin
  if coalesce(p_token, '') = '' or coalesce(p_clave, '') = '' then
    raise exception 'reservar_salida_whatsapp: faltan datos' using errcode = '22023';
  end if;
  insert into public.whatsapp_salidas (studio_id, clave, estado, reserva_token, destino_hash)
  values (p_studio_id, p_clave, 'RESERVADO', p_token, p_destino_hash)
  on conflict (studio_id, clave) do nothing;
  get diagnostics v_filas = row_count;
  if v_filas = 1 then return 'RESERVADO'; end if;

  select estado, clase_fallo, intentos, reservado_en into v_estado, v_clase, v_intentos, v_reservado
    from public.whatsapp_salidas where studio_id = p_studio_id and clave = p_clave for update;

  if v_estado = 'ENVIADO' then return 'YA_ENVIADO'; end if;
  if v_estado = 'INCIERTO' then return 'INCIERTO'; end if;
  if v_estado = 'RESERVADO' then
    if v_reservado > now() - make_interval(mins => p_caduca_minutos) then return 'EN_CURSO'; end if;
    -- Reserva abandonada: el proceso murió con ella y pudo llamar a Meta → INCIERTO, jamás se reenvía solo.
    update public.whatsapp_salidas set estado = 'INCIERTO', clase_fallo = 'INCIERTO', actualizada_en = now()
     where studio_id = p_studio_id and clave = p_clave;
    return 'INCIERTO';
  end if;
  -- FALLIDO
  if v_clase = 'DEFINITIVO' then return 'DEFINITIVO'; end if;
  if v_clase = 'RECUPERABLE' then
    if v_intentos >= p_max_intentos then return 'AGOTADO'; end if;
    update public.whatsapp_salidas
       set estado = 'RESERVADO', clase_fallo = null, intentos = intentos + 1, reservado_en = now(),
           reserva_token = p_token, destino_hash = coalesce(p_destino_hash, destino_hash), actualizada_en = now()
     where studio_id = p_studio_id and clave = p_clave;
    return 'RESERVADO';
  end if;
  return 'DEFINITIVO';
end;
$function$;

create or replace function public.registrar_resultado_salida_whatsapp(
  p_studio_id text, p_clave text, p_token text, p_estado text, p_clase_fallo text default null, p_provider_id text default null
) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $function$
declare v_filas integer;
begin
  if p_estado not in ('ENVIADO', 'FALLIDO', 'INCIERTO') then
    raise exception 'registrar_resultado_salida_whatsapp: estado no válido (%)', p_estado using errcode = '22023';
  end if;
  if (p_estado = 'FALLIDO' and coalesce(p_clase_fallo, '') not in ('DEFINITIVO', 'RECUPERABLE'))
     or (p_estado = 'INCIERTO' and coalesce(p_clase_fallo, '') <> 'INCIERTO') then
    raise exception 'registrar_resultado_salida_whatsapp: clase de fallo incoherente' using errcode = '22023';
  end if;
  -- Un ENVIADO confirmado gana a un INCIERTO (la reserva caducó mientras Meta contestaba); nunca al revés.
  update public.whatsapp_salidas
     set estado = p_estado, clase_fallo = case when p_estado = 'ENVIADO' then null else p_clase_fallo end,
         provider_id = coalesce(p_provider_id, provider_id), actualizada_en = now()
   where studio_id = p_studio_id and clave = p_clave and reserva_token = p_token
     and (estado = 'RESERVADO' or (estado = 'INCIERTO' and p_estado = 'ENVIADO'));
  get diagnostics v_filas = row_count;
  return v_filas = 1;
end;
$function$;

-- ── Vinculación: consumir el token y crear la identidad, todo en una transacción ─────────────────
--   OK | NO_EXISTE | CADUCADA | USADA | FICHA_OTRO_ESTUDIO | CONTACTO_YA_VINCULADO
-- El token se consume SOLO si todo lo demás cuadra (un fallo no lo quema, una carrera no lo usa dos veces).
-- Conciliación de un envío INCIERTO: Meta avisa (webhook de estados) de que un mensaje a ese destino salió. Con UNA sola salida
-- INCIERTA a ese destino en las últimas 24 h y un wamid que no es de otra salida, se anota ENVIADO (sin reenviar nada). Con 0 o
-- varias coincidencias no se toca nada: nunca se adivina.
create or replace function public.conciliar_salida_whatsapp(
  p_studio_id text, p_destino_hash text, p_wamid text, p_estado text
) returns text
language plpgsql security definer set search_path = public, pg_temp
as $function$
declare v_n integer; v_clave text;
begin
  if coalesce(p_destino_hash, '') = '' or coalesce(p_wamid, '') = '' then return 'SIN_COINCIDENCIA'; end if;
  if p_estado not in ('sent', 'delivered', 'read') then return 'SIN_COINCIDENCIA'; end if;
  if exists (select 1 from public.whatsapp_salidas where studio_id = p_studio_id and provider_id = p_wamid) then return 'YA_CONOCIDA'; end if;
  select count(*), min(clave) into v_n, v_clave from public.whatsapp_salidas
   where studio_id = p_studio_id and destino_hash = p_destino_hash and estado = 'INCIERTO' and provider_id is null
     and reservado_en > now() - interval '24 hours';
  if v_n = 0 then return 'SIN_COINCIDENCIA'; end if;
  if v_n > 1 then return 'AMBIGUA'; end if;
  update public.whatsapp_salidas set estado = 'ENVIADO', clase_fallo = null, provider_id = p_wamid, actualizada_en = now()
   where studio_id = p_studio_id and clave = v_clave and estado = 'INCIERTO';
  return 'CONCILIADA';
end;
$function$;

create or replace function public.consumir_vinculacion_whatsapp(
  p_token_hash text, p_studio_id text, p_socio_id text
) returns text
language plpgsql security definer set search_path = public, pg_temp
as $function$
declare v record; v_existente text;
begin
  select * into v from public.whatsapp_vinculaciones where token_hash = p_token_hash for update;
  if not found then return 'NO_EXISTE'; end if;
  if v.studio_id <> p_studio_id then return 'FICHA_OTRO_ESTUDIO'; end if;
  if v.usada_en is not null then return 'USADA'; end if;
  if v.expira_en <= now() then return 'CADUCADA'; end if;
  if not exists (select 1 from public.socios where id = p_socio_id and studio_id = p_studio_id and borrado_en is null) then
    return 'FICHA_OTRO_ESTUDIO';
  end if;
  -- Un BSUID es de la persona: lo que OTRA ficha confirmó no se toca. Un teléfono cambia de manos: vale la última confirmación
  -- (quien la hace tiene ese chat y entra con su cuenta); si no, quien hereda un número no podría vincularse nunca.
  select socio_id into v_existente from public.whatsapp_identidades
   where studio_id = p_studio_id and contacto_ref = v.contacto_ref and origen = 'vinculacion' and contacto_ref like 'bsuid:%';
  if v_existente is not null and v_existente <> p_socio_id then return 'CONTACTO_YA_VINCULADO'; end if;
  insert into public.whatsapp_identidades (studio_id, contacto_ref, socio_id, origen)
  values (p_studio_id, v.contacto_ref, p_socio_id, 'vinculacion')
  on conflict (studio_id, contacto_ref) do update set socio_id = excluded.socio_id, origen = 'vinculacion', fichas_numero = null, vista_en = now(), creada_en = now()
    where whatsapp_identidades.origen <> 'vinculacion' or whatsapp_identidades.socio_id = excluded.socio_id
       or whatsapp_identidades.contacto_ref like 'tel:%';
  -- Otra petición confirmó ese contacto para otra ficha entre la comprobación y aquí.
  if not found then return 'CONTACTO_YA_VINCULADO'; end if;
  update public.whatsapp_vinculaciones set usada_en = now() where id = v.id;
  return 'OK';
end;
$function$;

-- ── Purga ────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.purgar_whatsapp_reservas() returns integer
language plpgsql security definer set search_path = public, pg_temp
as $function$
declare n integer := 0; k integer;
begin
  delete from public.whatsapp_vinculaciones where expira_en < now() - interval '30 days'; get diagnostics k = row_count; n := n + k;
  -- Una conversación pausada NO se purga: borrarla devolvería el bot a un chat que atiende una persona.
  delete from public.whatsapp_conversaciones
   where actualizada_en < now() - interval '30 days' and (humano_hasta is null or humano_hasta <= now()); get diagnostics k = row_count; n := n + k;
  delete from public.whatsapp_salidas where actualizada_en < now() - interval '30 days' and estado <> 'INCIERTO'; get diagnostics k = row_count; n := n + k;
  delete from public.whatsapp_salidas where actualizada_en < now() - interval '100 days'; get diagnostics k = row_count; n := n + k;
  delete from public.whatsapp_enlaces_pago where expira_en < now() - interval '100 days'; get diagnostics k = row_count; n := n + k;
  delete from public.whatsapp_servicio_entregados where creado_en < now() - interval '100 days'; get diagnostics k = row_count; n := n + k;
  return n;
end;
$function$;

revoke all on function public.reservar_salida_whatsapp(text, text, text, integer, integer, text) from public, anon, authenticated;
revoke all on function public.registrar_resultado_salida_whatsapp(text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.consumir_vinculacion_whatsapp(text, text, text) from public, anon, authenticated;
revoke all on function public.conciliar_salida_whatsapp(text, text, text, text) from public, anon, authenticated;
revoke all on function public.purgar_whatsapp_reservas() from public, anon, authenticated;
grant execute on function public.reservar_salida_whatsapp(text, text, text, integer, integer, text) to service_role;
grant execute on function public.registrar_resultado_salida_whatsapp(text, text, text, text, text, text) to service_role;
grant execute on function public.consumir_vinculacion_whatsapp(text, text, text) to service_role;
grant execute on function public.conciliar_salida_whatsapp(text, text, text, text) to service_role;
grant execute on function public.purgar_whatsapp_reservas() to service_role;

-- ── Supresión de la ficha ────────────────────────────────────────────────────────────────────────
create or replace function public.whatsapp_olvidar_socio() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $function$
begin
  if tg_op = 'UPDATE' and not (
    (old.borrado_en is null and new.borrado_en is not null)
    or (new.email like 'borrado+%@anon.invalid' and new.email is distinct from old.email)
  ) then
    return null;
  end if;
  -- Todo el grupo: la otra referencia de la misma persona puede no estar vinculada.
  delete from public.whatsapp_conversaciones c
   where c.studio_id = old.studio_id and c.grupo in (
     select x.grupo from public.whatsapp_conversaciones x join public.whatsapp_identidades i
       on i.studio_id = x.studio_id and i.contacto_ref = x.contacto_ref
      where i.studio_id = old.studio_id and i.socio_id = old.id);
  delete from public.whatsapp_identidades where studio_id = old.studio_id and socio_id = old.id;
  delete from public.whatsapp_enlaces_pago where studio_id = old.studio_id and socio_id = old.id;
  return null;
end;
$function$;
revoke all on function public.whatsapp_olvidar_socio() from public, anon, authenticated;
grant execute on function public.whatsapp_olvidar_socio() to service_role, postgres;
drop trigger if exists trg_whatsapp_olvidar_socio on public.socios;
create trigger trg_whatsapp_olvidar_socio after update on public.socios
  for each row execute function public.whatsapp_olvidar_socio();

-- ── Retención ────────────────────────────────────────────────────────────────────────────────────
select cron.unschedule('whatsapp-purga') where exists (select 1 from cron.job where jobname = 'whatsapp-purga');
select cron.schedule('whatsapp-purga', '23 3 * * *', $$select public.purgar_whatsapp_reservas()$$);
