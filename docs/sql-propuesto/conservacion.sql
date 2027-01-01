-- PROPUESTA sin aplicar ni ejecutar (#3438). Conservación: hechos de cierre, retenciones y constancia. La purga NO
-- existe aquí: no hay función ni permiso de borrado. Sustituye a `retencion_politicas` en días de la rama de
-- retención; no aplicar las dos.
begin;

alter table public.solicitudes_derechos
  add column if not exists respuesta_final_enviada_en timestamptz,
  add column if not exists respuesta_final_ref text check (respuesta_final_ref ~ '^[A-Za-z0-9._-]{1,80}$'),
  add column if not exists retenciones_segregadas_en timestamptz,
  add column if not exists cierre_nota text;

create table public.conservacion_politicas (
  studio_id text not null references public.studios(id) on delete cascade,
  circuito text not null check (circuito in ('B2C_ESTUDIO', 'SAAS_TENTARE')),
  version text not null,
  activa boolean not null default false,
  aprobacion_ref text check (aprobacion_ref ~ '^[A-Za-z0-9._-]{1,40}$'),
  anos_mercantil integer check (anos_mercantil > 0),
  anos_tributaria integer check (anos_tributaria > 0),
  anos_accion_personal integer check (anos_accion_personal > 0),
  anos_registro_solicitud integer check (anos_registro_solicitud >= 5),
  -- Quién del estudio lee el documento FISCAL retenido. No alcanza a lo bloqueado, que no lee nadie.
  roles_fiscales text[] not null default '{PROPIETARIO}'
    check (cardinality(roles_fiscales) > 0 and roles_fiscales <@ array['PROPIETARIO', 'RECEPCION', 'MANAGER']),
  primary key (studio_id, circuito, version),
  constraint conservacion_politica_aprobada check (not activa or aprobacion_ref is not null)
);
create unique index conservacion_politica_una_activa on public.conservacion_politicas (studio_id, circuito) where activa;

create table public.conservacion_retenciones (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null references public.studios(id) on delete cascade,
  circuito text not null check (circuito in ('B2C_ESTUDIO', 'SAAS_TENTARE')),
  causa text not null check (causa in ('reclamacion', 'procedimiento', 'deber_legal')),
  filas text[] not null check (cardinality(filas) > 0),
  responsable uuid not null,
  revisar_el date not null,
  condicion_cierre text not null check (length(btrim(condicion_cierre)) between 1 and 200),
  cerrada_en timestamptz,
  cerrada_por uuid,
  check ((cerrada_en is null) = (cerrada_por is null))
);

-- Constancia mínima: sin ficha, sin identificador de la persona ni de la solicitud. Sin clave ajena: borrar la ficha
-- no la arrastra (`solicitudes_derechos.socio_id` sí es `on delete cascade`).
create table public.conservacion_constancias (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null,
  circuito text not null check (circuito in ('B2C_ESTUDIO', 'SAAS_TENTARE')),
  recibida date not null,
  respuesta_final date not null,
  cierre_efectivo date not null check (cierre_efectivo >= recibida)
);

alter table public.conservacion_politicas enable row level security;
alter table public.conservacion_retenciones enable row level security;
alter table public.conservacion_constancias enable row level security;
revoke all on public.conservacion_politicas, public.conservacion_retenciones, public.conservacion_constancias
  from public, anon, authenticated, service_role;
grant select, insert, update on public.conservacion_politicas, public.conservacion_retenciones to service_role;
-- Las constancias solo las crean los registros de cierre.
grant select on public.conservacion_constancias to service_role;
create policy exige_doble_factor on public.conservacion_politicas as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.conservacion_retenciones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.conservacion_constancias as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Los hechos de cierre solo los escriben las funciones de abajo (`security definer`): ni el navegador ni un
-- UPDATE directo con service_role. Y no se reescriben.
create function public.solicitudes_derechos_hechos_de_cierre() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Sin `security definer`: `current_user` es quien ejecuta la sentencia.
  if current_user in ('authenticated', 'anon', 'service_role') then
    if (tg_op = 'INSERT' and (new.respuesta_final_enviada_en is not null or new.retenciones_segregadas_en is not null or new.respuesta_final_ref is not null or new.cierre_nota is not null))
       or (tg_op = 'UPDATE' and (new.respuesta_final_enviada_en, new.retenciones_segregadas_en, new.respuesta_final_ref, new.cierre_nota)
             is distinct from (old.respuesta_final_enviada_en, old.retenciones_segregadas_en, old.respuesta_final_ref, old.cierre_nota)) then
      raise exception 'Estos datos solo los escribe el registro de cierre' using errcode = '42501';
    end if;
  elsif tg_op = 'UPDATE' and ((old.respuesta_final_enviada_en is not null and new.respuesta_final_enviada_en is distinct from old.respuesta_final_enviada_en)
       or (old.retenciones_segregadas_en is not null and new.retenciones_segregadas_en is distinct from old.retenciones_segregadas_en)
       or (old.respuesta_final_ref is not null and new.respuesta_final_ref is distinct from old.respuesta_final_ref)) then
    raise exception 'Un hecho de cierre ya anotado no se cambia' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.solicitudes_derechos_hechos_de_cierre() from public, anon, authenticated;
create trigger trg_solicitudes_derechos_hechos_de_cierre before insert or update on public.solicitudes_derechos
  for each row execute function public.solicitudes_derechos_hechos_de_cierre();

-- Cerrar (resolver o rechazar) una SUPRESIÓN exige lo mismo que la ruta, también en una llamada directa.
create function public.solicitudes_derechos_cierre_justificado() returns trigger
language plpgsql set search_path = '' as $$
declare
  v public.supresiones;
  v_propietaria boolean;
begin
  -- Sin `security definer`: las restauraciones (funciones de la base) no pasan por aquí.
  if current_user not in ('authenticated', 'anon', 'service_role') or new.tipo <> 'supresion' or new.estado = 'pendiente' then return new; end if;
  if tg_op = 'UPDATE' and old.estado = new.estado then return new; end if;
  v_propietaria := exists (select 1 from public.studios s where s.id = new.studio_id and s.owner_auth_user_id = new.resuelta_por);
  if not v_propietaria and not exists (select 1 from public.instructores i where i.studio_id = new.studio_id
       and i.auth_user_id = new.resuelta_por and coalesce(i.activo, true) and i.rol in ('RECEPCION', 'MANAGER')) then
    raise exception 'ROL_NO_AUTORIZADO' using errcode = '42501';
  end if;
  if new.estado = 'rechazada' then
    if length(btrim(coalesce(new.nota, ''))) = 0 then raise exception 'SIN_JUSTIFICACION' using errcode = 'P0001'; end if;
    return new;
  end if;
  select * into v from public.supresiones sp where sp.studio_id = new.studio_id and sp.socio_id = new.socio_id;
  if v.ejecutada_en is null then raise exception 'SIN_SUPRESION' using errcode = 'P0001'; end if;
  if v.terceros_verificados_en is not null and v.terceros_pendientes = '[]'::jsonb then return new; end if;
  -- Sin verificar del todo: solo la propietaria, tras una pasada completa y explicando qué ha comprobado.
  if not v_propietaria then raise exception 'ROL_NO_AUTORIZADO' using errcode = '42501'; end if;
  if v.terceros_revisados_en is null or length(btrim(coalesce(new.nota, ''))) < 30 then
    raise exception 'SIN_JUSTIFICACION' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.solicitudes_derechos_cierre_justificado() from public, anon, authenticated;
create trigger trg_solicitudes_derechos_cierre_justificado before insert or update on public.solicitudes_derechos
  for each row execute function public.solicitudes_derechos_cierre_justificado();

-- Equipo de Tentare con `admin.full`, comprobado por la base y no solo por la ruta.
create function public.es_equipo_tentare(p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.plataforma_admin a join public.plataforma_permiso p on p.auth_user_id = a.auth_user_id
     where a.auth_user_id = p_actor and a.activo and p.permiso = 'admin.full');
$$;
revoke all on function public.es_equipo_tentare(uuid) from public, anon, authenticated;

-- Una política aprobada no se reescribe: se desactiva y se aprueba otra versión.
create function public.conservacion_politica_fija() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.aprobacion_ref is not null and to_jsonb(new) - 'activa' is distinct from to_jsonb(old) - 'activa' then
    raise exception 'Una política aprobada no se cambia' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.conservacion_politica_fija() from public, anon, authenticated;
create trigger trg_conservacion_politica_fija before update on public.conservacion_politicas
  for each row execute function public.conservacion_politica_fija();

-- ── Excepción documentada de un tercero que no se puede dar por verificado ──
-- Un tercero pendiente mantiene la solicitud abierta. Solo la cierra un resultado o esta excepción: la pide la
-- propietaria, la base anota QUÉ pendientes cubre (no los declara nadie), tiene fecha de revisión y la aprueba OTRA
-- persona (equipo de Tentare). Cubre cada pendiente por tercero, referencia y motivo: uno que aparezca o cambie
-- después no queda cubierto.
create table public.conservacion_excepciones_terceros (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null,
  solicitud_id text not null,
  motivo text not null check (motivo in ('no_verificable', 'sin_acceso_a_cuenta', 'sin_respuesta')),
  detalle text not null check (length(btrim(detalle)) between 30 and 600),
  cubiertos jsonb not null check (jsonb_typeof(cubiertos) = 'array' and cubiertos <> '[]'::jsonb),
  revisar_el date not null,
  propuesta_por uuid not null,
  propuesta_en timestamptz not null default now(),
  aprobada_por uuid,
  aprobada_en timestamptz,
  check ((aprobada_por is null) = (aprobada_en is null)),
  check (aprobada_por is null or aprobada_por <> propuesta_por)
);
alter table public.conservacion_excepciones_terceros enable row level security;
revoke all on public.conservacion_excepciones_terceros from public, anon, authenticated, service_role;
grant select on public.conservacion_excepciones_terceros to service_role;
create policy exige_doble_factor on public.conservacion_excepciones_terceros as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

create function public.proponer_excepcion_terceros(p_studio_id text, p_solicitud_id text, p_actor uuid, p_motivo text,
  p_detalle text, p_revisar_el date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_socio text;
  v_cubiertos jsonb;
  v_id uuid;
begin
  if not exists (select 1 from public.studios s where s.id = p_studio_id and s.owner_auth_user_id = p_actor) then
    raise exception 'SOLO_PROPIETARIA' using errcode = '42501';
  end if;
  select d.socio_id into v_socio from public.solicitudes_derechos d
   where d.id = p_solicitud_id and d.studio_id = p_studio_id and d.tipo = 'supresion';
  if not found then raise exception 'NO_ENCONTRADA' using errcode = 'P0001'; end if;
  select jsonb_agg(jsonb_build_object('tercero', p.v ->> 'tercero', 'ref', p.v ->> 'ref', 'motivo', p.v ->> 'motivo'))
    into v_cubiertos from public.supresiones sp, jsonb_array_elements(sp.terceros_pendientes) as p(v)
   where sp.studio_id = p_studio_id and sp.socio_id = v_socio and sp.terceros_revisados_en is not null;
  if v_cubiertos is null then raise exception 'SIN_PENDIENTES' using errcode = 'P0001'; end if;
  if p_revisar_el is null or p_revisar_el <= (now() at time zone 'Europe/Madrid')::date then
    raise exception 'SIN_EVIDENCIA' using errcode = 'P0001';
  end if;
  insert into public.conservacion_excepciones_terceros (studio_id, solicitud_id, motivo, detalle, cubiertos, revisar_el, propuesta_por)
  values (p_studio_id, p_solicitud_id, p_motivo, btrim(p_detalle), v_cubiertos, p_revisar_el, p_actor) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.proponer_excepcion_terceros(text, text, uuid, text, text, date) from public, anon, authenticated;
grant execute on function public.proponer_excepcion_terceros(text, text, uuid, text, text, date) to service_role;

create function public.aprobar_excepcion_terceros(p_id uuid, p_actor uuid, p_version text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  e public.conservacion_excepciones_terceros;
  v_ahora jsonb;
begin
  if not public.es_equipo_tentare(p_actor) then raise exception 'SOLO_EQUIPO' using errcode = '42501'; end if;
  select * into e from public.conservacion_excepciones_terceros x where x.id = p_id for update;
  if not found or e.aprobada_por is not null or e.propuesta_por = p_actor then raise exception 'NO_ENCONTRADA' using errcode = 'P0001'; end if;
  -- Lo que hay pendiente AHORA tiene que ser exactamente lo que se le enseñó.
  select coalesce(jsonb_agg(jsonb_build_object('tercero', p.v ->> 'tercero', 'ref', p.v ->> 'ref', 'motivo', p.v ->> 'motivo')), '[]'::jsonb)
    into v_ahora from public.solicitudes_derechos d
    join public.supresiones sp on sp.studio_id = d.studio_id and sp.socio_id = d.socio_id,
    jsonb_array_elements(sp.terceros_pendientes) as p(v)
   where d.studio_id = e.studio_id and d.id = e.solicitud_id;
  if p_version is distinct from public.conservacion_version(to_jsonb(e)) or not (v_ahora @> e.cubiertos and e.cubiertos @> v_ahora)
     or e.revisar_el < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'VERSION_CAMBIADA' using errcode = 'P0001';
  end if;
  update public.conservacion_excepciones_terceros set aprobada_por = p_actor, aprobada_en = now() where id = p_id;
end $$;
revoke all on function public.aprobar_excepcion_terceros(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.aprobar_excepcion_terceros(uuid, uuid, text) to service_role;

-- Desde cuándo está cubierto TODO lo que sigue pendiente; null si no lo está o no queda nada pendiente. Con
-- `p_solo_sin_acceso`, además alguna de las que cubren es por no tener acceso a la cuenta: es lo único que permite a
-- la ruta no volver a preguntar a Stripe.
create function public.excepcion_terceros_vigente(p_studio_id text, p_solicitud_id text, p_solo_sin_acceso boolean)
returns timestamptz language sql stable security definer set search_path = '' as $$
  with pendientes as (
    select p.v from public.solicitudes_derechos d
      join public.supresiones sp on sp.studio_id = d.studio_id and sp.socio_id = d.socio_id,
      jsonb_array_elements(sp.terceros_pendientes) as p(v)
     where d.studio_id = p_studio_id and d.id = p_solicitud_id and sp.terceros_revisados_en is not null
  ), cubren as (
    select e.aprobada_en, e.motivo, c.v from public.conservacion_excepciones_terceros e, jsonb_array_elements(e.cubiertos) as c(v)
     where e.studio_id = p_studio_id and e.solicitud_id = p_solicitud_id and e.aprobada_por is not null
       and e.revisar_el >= (now() at time zone 'Europe/Madrid')::date
  ), casados as (
    select p.v, k.aprobada_en, k.motivo from pendientes p left join cubren k
      on k.v ->> 'tercero' = p.v ->> 'tercero' and k.v ->> 'ref' = p.v ->> 'ref' and k.v ->> 'motivo' = p.v ->> 'motivo'
  )
  select case when count(*) > 0 and bool_and(aprobada_en is not null)
                and (not p_solo_sin_acceso or bool_or(motivo = 'sin_acceso_a_cuenta'))
              then max(aprobada_en) end
    from casados;
$$;
revoke all on function public.excepcion_terceros_vigente(text, text, boolean) from public, anon, authenticated;
grant execute on function public.excepcion_terceros_vigente(text, text, boolean) to service_role;

-- Registrar el cierre de una solicitud ya resuelta. La fecha y la referencia de la respuesta final son una
-- DECLARACIÓN de la propietaria (la base no prueba el envío): nunca se sustituyen por `now()`. Una vez por solicitud.
create function public.registrar_cierre_solicitud(p_studio_id text, p_solicitud_id text, p_actor uuid, p_respuesta_ref text, p_respuesta_el timestamptz, p_nota text)
returns date language plpgsql security definer set search_path = '' as $$
declare
  v public.solicitudes_derechos;
  v_sup public.supresiones;
  v_cierre date;
  v_terceros timestamptz;
  v_incidencias uuid[];
begin
  if not exists (select 1 from public.studios s where s.id = p_studio_id and s.owner_auth_user_id = p_actor) then
    raise exception 'SOLO_PROPIETARIA' using errcode = '42501';
  end if;
  select * into v from public.solicitudes_derechos d
   where d.id = p_solicitud_id and d.studio_id = p_studio_id and d.tipo = 'supresion' for update;
  if not found then raise exception 'NO_ENCONTRADA' using errcode = 'P0001'; end if;
  if v.respuesta_final_enviada_en is not null then raise exception 'YA_REGISTRADA' using errcode = 'P0001'; end if;
  if v.estado <> 'resuelta' then raise exception 'SIN_RESOLVER' using errcode = 'P0001'; end if;
  if p_respuesta_ref is null or p_respuesta_el is null or p_respuesta_el < v.solicitada_en or p_respuesta_el > now() then raise exception 'SIN_RESPUESTA' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_nota, ''))) < 30 then raise exception 'SIN_JUSTIFICACION' using errcode = 'P0001'; end if;
  if v.retenciones_segregadas_en is null then raise exception 'SIN_SEGREGAR' using errcode = 'P0001'; end if;
  select * into v_sup from public.supresiones sp where sp.studio_id = p_studio_id and sp.socio_id = v.socio_id;
  if v_sup.ejecutada_en is null then raise exception 'TERCEROS_PENDIENTES' using errcode = 'P0001'; end if;
  if v_sup.terceros_verificados_en is not null and v_sup.terceros_pendientes = '[]'::jsonb then
    v_terceros := v_sup.terceros_verificados_en;
  else
    -- Cada pendiente de AHORA tiene que estar cubierto por una excepción aprobada y sin vencer.
    v_terceros := public.excepcion_terceros_vigente(p_studio_id, v.id, false);
    if v_terceros is null then
      raise exception 'TERCEROS_PENDIENTES' using errcode = 'P0001';
    end if;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(73510, public.conservacion_casilla(p_studio_id, v.socio_id));
  select array_agg(x.id) into v_incidencias from public.conservacion_incidencias x
   where x.studio_id = p_studio_id and x.socio_id = v.socio_id and x.resuelta_en is null;
  perform public.conservacion_bloquear_de(p_studio_id, v.socio_id, coalesce(
    (select p.roles_fiscales from public.conservacion_politicas p where p.studio_id = p_studio_id and p.circuito = 'B2C_ESTUDIO' and p.activa),
    array['PROPIETARIO']), p_actor);
  update public.conservacion_incidencias set resuelta_en = now() where id = any (v_incidencias);
  update public.solicitudes_derechos set respuesta_final_enviada_en = p_respuesta_el, respuesta_final_ref = p_respuesta_ref, cierre_nota = btrim(p_nota)
   where id = v.id;
  -- El cierre es la última de las actuaciones, no el momento de anotarlo.
  v_cierre := (greatest(p_respuesta_el, v.retenciones_segregadas_en, v_sup.ejecutada_en, v_terceros)
               at time zone 'Europe/Madrid')::date;
  insert into public.conservacion_constancias (studio_id, circuito, recibida, respuesta_final, cierre_efectivo)
  values (p_studio_id, 'B2C_ESTUDIO', (v.solicitada_en at time zone 'Europe/Madrid')::date,
          (p_respuesta_el at time zone 'Europe/Madrid')::date, v_cierre);
  return v_cierre;
end $$;
revoke all on function public.registrar_cierre_solicitud(text, text, uuid, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.registrar_cierre_solicitud(text, text, uuid, text, timestamptz, text) to service_role;

-- ── Segregación y bloqueo de la lectura ordinaria (circuito B2C) ──
-- Tres situaciones distintas:
--   · pendiente de una obligación activa (cobro sin cerrar y su mandato): no se toca;
--   · FISCAL retenido (factura y recibo cobrado): lo leen los roles fiscales de la política, por su finalidad;
--   · BLOQUEADO, art. 32 LOPDGDD (pruebas de consentimiento, contrato, firmas, mandato ya sin uso): no lo lee nadie en
--     las vistas ordinarias, tampoco la propietaria. Solo el acceso excepcional auditado.
-- APAGADO: sin política B2C activa y aprobada no se segrega nada. No borra ni mueve datos.
create table public.conservacion_bloqueos (
  tabla text not null check (tabla in ('facturas', 'recibos', 'consentimientos_salud_eventos', 'aceptaciones_contrato_eventos',
    'consentimientos_marketing_eventos', 'firmas_acuerdos', 'mandatos_sepa', 'mandatos_sepa_historial', 'ventas_pos')),
  fila_id text not null,
  studio_id text not null,
  clase text not null check (clase in ('fiscal', 'bloqueado')),
  roles text[] not null default '{}',
  bloqueado_en timestamptz not null default now(),
  -- null = lo puso la propia base al llegar un dato nuevo de una ficha ya segregada.
  bloqueado_por uuid,
  -- Una corrección no quita el bloqueo: lo abre hasta esta hora y vuelve solo.
  abierto_hasta timestamptz,
  -- Soltado mientras vuelve a haber algo por cobrar. La fila queda; vuelve a bloquear sola.
  suelto boolean not null default false,
  -- Retirado para siempre por ser un bloqueo erróneo (dos personas). La fila queda; no vuelve a bloquear.
  anulado_en timestamptz,
  anulado_por uuid,
  primary key (tabla, fila_id)
);
create index conservacion_bloqueos_estudio on public.conservacion_bloqueos (studio_id, tabla, fila_id);
-- Lo que un disparador no pudo segregar. El cobro sigue adelante; esto se repara después.
create table public.conservacion_incidencias (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null,
  socio_id text,
  tabla text not null,
  codigo text not null,
  en timestamptz not null default now(),
  resuelta_en timestamptz
);
alter table public.conservacion_incidencias enable row level security;
revoke all on public.conservacion_incidencias from public, anon, authenticated, service_role;
grant select on public.conservacion_incidencias to service_role;
create policy exige_doble_factor on public.conservacion_incidencias as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
-- Acceso excepcional. Lo bloqueado solo se pone a disposición de las tres finalidades del art. 32.2 LOPDGDD, para un
-- organismo y expediente concretos, unas filas concretas y hasta una fecha; lo pide la propietaria y lo aprueba OTRA
-- persona (equipo de Tentare). `correccion` es para un bloqueo puesto por error: mismo circuito, sin finalidad legal.
create table public.conservacion_autorizaciones (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null,
  tipo text not null check (tipo in ('consulta', 'correccion', 'retirada')),
  finalidad text check (finalidad in ('juzgados_tribunales', 'ministerio_fiscal', 'administracion_competente')),
  organismo text check (length(btrim(organismo)) between 3 and 120),
  expediente text not null check (expediente ~ '^[A-Za-z0-9._/-]{3,80}$'),
  tabla text not null,
  filas text[] not null check (cardinality(filas) between 1 and 100),
  solicitada_por uuid not null,
  solicitada_en timestamptz not null default now(),
  aprobada_por uuid,
  aprobada_en timestamptz,
  caduca_en timestamptz,
  check ((tipo = 'consulta') = (finalidad is not null and organismo is not null)),
  check (aprobada_por is null or (aprobada_por <> solicitada_por and aprobada_en is not null and caduca_en is not null))
);
-- Cada uso de una autorización. Solo se añade.
create table public.conservacion_accesos (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null,
  autorizacion_id uuid not null,
  tabla text not null,
  fila_id text not null,
  accion text not null check (accion in ('consulta', 'levantamiento', 'retirada')),
  actor uuid not null,
  en timestamptz not null default now()
);
alter table public.conservacion_autorizaciones enable row level security;
revoke all on public.conservacion_autorizaciones from public, anon, authenticated, service_role;
grant select on public.conservacion_autorizaciones to service_role;
create policy exige_doble_factor on public.conservacion_autorizaciones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
alter table public.conservacion_bloqueos enable row level security;
alter table public.conservacion_accesos enable row level security;
revoke all on public.conservacion_bloqueos, public.conservacion_accesos from public, anon, authenticated, service_role;
grant select on public.conservacion_bloqueos, public.conservacion_accesos to service_role;
create policy exige_doble_factor on public.conservacion_bloqueos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.conservacion_accesos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Las políticas de RLS se evalúan con los permisos de quien lee: la consulta a la tabla va por aquí, y solo
-- responde del estudio de la sesión.
create function public.conservacion_cobro_activo(p_estado text, p_importe numeric, p_devuelto numeric)
returns boolean language sql immutable set search_path = '' as $$
  select p_estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO') or (p_estado = 'DEVUELTO' and coalesce(p_devuelto, 0) < p_importe);
$$;
revoke all on function public.conservacion_cobro_activo(text, numeric, numeric) from public, anon, authenticated;
grant execute on function public.conservacion_cobro_activo(text, numeric, numeric) to service_role;

-- La única regla de lectura, para la RLS y para las rutas de servidor. Lo ligado a un cobro vivo no se oculta nunca,
-- aunque el disparador que debía soltarlo haya fallado.
create view public.conservacion_vigentes with (security_invoker = true) as
  select b.studio_id, b.tabla, b.fila_id, b.clase, b.roles
    from public.conservacion_bloqueos b
   where b.anulado_en is null and not b.suelto and (b.abierto_hasta is null or b.abierto_hasta <= now())
     and not case b.tabla
       when 'recibos' then exists (select 1 from public.recibos r where r.studio_id = b.studio_id and r.id::text = b.fila_id
         and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto))
       when 'facturas' then exists (select 1 from public.facturas f join public.recibos r on r.id = f.recibo_id and r.studio_id = f.studio_id
         where f.studio_id = b.studio_id and f.id::text = b.fila_id and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto))
       when 'ventas_pos' then exists (select 1 from public.ventas_pos v join public.recibos r on r.id = v.recibo_id and r.studio_id = v.studio_id
         where v.studio_id = b.studio_id and v.id::text = b.fila_id and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto))
       when 'mandatos_sepa' then exists (select 1 from public.mandatos_sepa m join public.recibos r on r.socio_id = m.socio_id and r.studio_id = m.studio_id
         where m.studio_id = b.studio_id and m.id::text = b.fila_id and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto))
       when 'mandatos_sepa_historial' then exists (select 1 from public.mandatos_sepa_historial h join public.recibos r on r.socio_id = h.socio_id and r.studio_id = h.studio_id
         where h.studio_id = b.studio_id and h.id::text = b.fila_id and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto))
       else false
     end;
revoke all on public.conservacion_vigentes from public, anon, authenticated, service_role;
grant select on public.conservacion_vigentes to service_role;

create function public.conservacion_ocultas(p_tabla text)
returns setof text language sql stable security definer set search_path = '' as $$
  select b.fila_id from public.conservacion_vigentes b
   where b.studio_id = public.current_studio_id() and b.tabla = p_tabla
     and (b.clase = 'bloqueado' or not coalesce(public.current_rol() = any (b.roles), false));
$$;
revoke all on function public.conservacion_ocultas(text) from public, anon;
grant execute on function public.conservacion_ocultas(text) to authenticated, service_role;

-- Restrictivas: se suman a las políticas de lectura que ya hay. No cubren `service_role`: las rutas de servidor
-- filtran con `lib/socios/conservacion-acceso.ts`.
create policy conservacion_bloqueo on public.facturas as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('facturas')));
create policy conservacion_bloqueo on public.recibos as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('recibos')));
create policy conservacion_bloqueo on public.consentimientos_salud_eventos as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('consentimientos_salud_eventos')));
create policy conservacion_bloqueo on public.aceptaciones_contrato_eventos as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('aceptaciones_contrato_eventos')));
create policy conservacion_bloqueo on public.consentimientos_marketing_eventos as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('consentimientos_marketing_eventos')));
create policy conservacion_bloqueo on public.firmas_acuerdos as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('firmas_acuerdos')));
create policy conservacion_bloqueo on public.mandatos_sepa as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('mandatos_sepa')));
create policy conservacion_bloqueo on public.mandatos_sepa_historial as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('mandatos_sepa_historial')));
create policy conservacion_bloqueo on public.ventas_pos as restrictive for select to authenticated
  using (id::text not in (select public.conservacion_ocultas('ventas_pos')));

-- Obligación viva: aún puede cobrarse. Un DEVUELTO con todo el importe devuelto (reembolso) ya no lo es.

-- De quién es una factura: por su recibo, por su venta de Caja o, si rectifica a otra, por la original.
create function public.conservacion_socio_de_factura(p_studio_id text, p_factura_id text)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(r.socio_id, v.socio_id, ro.socio_id, vo.socio_id)
    from public.facturas f
    left join public.recibos r on r.id = f.recibo_id and r.studio_id = f.studio_id
    left join public.ventas_pos v on v.id = f.venta_pos_id and v.studio_id = f.studio_id
    left join public.facturas o on o.id = f.rectifica_a and o.studio_id = f.studio_id
    left join public.recibos ro on ro.id = o.recibo_id and ro.studio_id = f.studio_id
    left join public.ventas_pos vo on vo.id = o.venta_pos_id and vo.studio_id = f.studio_id
   where f.id = p_factura_id and f.studio_id = p_studio_id;
$$;
revoke all on function public.conservacion_socio_de_factura(text, text) from public, anon, authenticated;

-- Las facturas de una persona (mismos tres caminos) y si su cobro sigue vivo.
create function public.conservacion_facturas_de(p_studio_id text, p_socio_id text)
returns table (factura_id text, viva boolean) language sql stable security definer set search_path = '' as $$
  with suyas as (
    select f.id from public.facturas f join public.recibos r on r.id = f.recibo_id and r.studio_id = f.studio_id
     where r.studio_id = p_studio_id and r.socio_id = p_socio_id
    union select f.id from public.facturas f join public.ventas_pos v on v.id = f.venta_pos_id and v.studio_id = f.studio_id
     where v.studio_id = p_studio_id and v.socio_id = p_socio_id
  ), todas as (
    select s.id from suyas s
    union select f.id from public.facturas f join suyas s on s.id = f.rectifica_a where f.studio_id = p_studio_id
  )
  select t.id::text, coalesce(public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto), false)
    from todas t join public.facturas f on f.id = t.id
    left join public.recibos r on r.id = f.recibo_id and r.studio_id = f.studio_id;
$$;
revoke all on function public.conservacion_facturas_de(text, text) from public, anon, authenticated;

-- Se puede repetir: lo que ya está bloqueado no cambia; lo soltado vuelve cuando deja de estar vivo. No toca las
-- ventanas de corrección. La usan el registro de segregación y los disparadores de lo que llega después.
create function public.conservacion_bloquear_de(p_studio_id text, p_socio_id text, p_roles text[], p_actor uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_en_uso boolean;
  v_total integer := 0;
  v_n integer;
  v_tabla text;
begin
  v_en_uso := exists (select 1 from public.recibos r where r.studio_id = p_studio_id and r.socio_id = p_socio_id
                        and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto));
  -- Lo vivo se suelta (obligación activa): el cobro, su factura, su venta y los mandatos.
  update public.conservacion_bloqueos b set suelto = true
   where b.studio_id = p_studio_id and not b.suelto and (
        (b.tabla = 'recibos' and b.fila_id in (select r.id::text from public.recibos r where r.studio_id = p_studio_id
           and r.socio_id = p_socio_id and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto)))
     or (b.tabla = 'facturas' and b.fila_id in (select x.factura_id from public.conservacion_facturas_de(p_studio_id, p_socio_id) x where x.viva))
     or (b.tabla = 'ventas_pos' and b.fila_id in (select v.id::text from public.ventas_pos v join public.recibos r on r.id = v.recibo_id and r.studio_id = v.studio_id
           where v.studio_id = p_studio_id and v.socio_id = p_socio_id and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto)))
     or (v_en_uso and b.tabla = 'mandatos_sepa' and b.fila_id in (select m.id::text from public.mandatos_sepa m where m.studio_id = p_studio_id and m.socio_id = p_socio_id))
     or (v_en_uso and b.tabla = 'mandatos_sepa_historial' and b.fila_id in (select h.id::text from public.mandatos_sepa_historial h where h.studio_id = p_studio_id and h.socio_id = p_socio_id)));
  update public.conservacion_bloqueos b set suelto = false
   where b.studio_id = p_studio_id and b.suelto and (
        (b.tabla = 'recibos' and b.fila_id in (select r.id::text from public.recibos r where r.studio_id = p_studio_id
           and r.socio_id = p_socio_id and not public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto)))
     or (b.tabla = 'facturas' and b.fila_id in (select x.factura_id from public.conservacion_facturas_de(p_studio_id, p_socio_id) x where not x.viva))
     or (b.tabla = 'ventas_pos' and b.fila_id in (select v.id::text from public.ventas_pos v where v.studio_id = p_studio_id and v.socio_id = p_socio_id
           and not exists (select 1 from public.recibos r where r.id = v.recibo_id and r.studio_id = p_studio_id
                             and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto))))
     or (not v_en_uso and b.tabla = 'mandatos_sepa' and b.fila_id in (select m.id::text from public.mandatos_sepa m where m.studio_id = p_studio_id and m.socio_id = p_socio_id))
     or (not v_en_uso and b.tabla = 'mandatos_sepa_historial' and b.fila_id in (select h.id::text from public.mandatos_sepa_historial h where h.studio_id = p_studio_id and h.socio_id = p_socio_id)));
  -- Fiscal: lo cobrado (también lo cobrado y reembolsado entero) y sus facturas, incluidas las rectificativas.
  insert into public.conservacion_bloqueos (tabla, fila_id, studio_id, clase, roles, bloqueado_por)
  select 'facturas', x.factura_id, p_studio_id, 'fiscal', p_roles, p_actor
    from public.conservacion_facturas_de(p_studio_id, p_socio_id) x where not x.viva
  on conflict do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  -- Un ANULADO sin factura no tiene nada fiscal: bloqueado, no lo lee nadie.
  insert into public.conservacion_bloqueos (tabla, fila_id, studio_id, clase, roles, bloqueado_por)
  select 'recibos', r.id::text, p_studio_id,
         case when r.estado = 'ANULADO' and not exists (select 1 from public.facturas f where f.recibo_id = r.id) then 'bloqueado' else 'fiscal' end,
         p_roles, p_actor
    from public.recibos r
   where r.studio_id = p_studio_id and r.socio_id = p_socio_id
     and not public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto)
  on conflict do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  -- Ventas de la Caja: la pagada es fiscal; la anulada, bloqueada. Sin tocar la que espera pago o su cobro sigue vivo.
  insert into public.conservacion_bloqueos (tabla, fila_id, studio_id, clase, roles, bloqueado_por)
  select 'ventas_pos', v.id::text, p_studio_id, case when v.estado = 'ANULADA' then 'bloqueado' else 'fiscal' end, p_roles, p_actor
    from public.ventas_pos v
   where v.studio_id = p_studio_id and v.socio_id = p_socio_id and v.estado <> 'PENDIENTE_PAGO'
     and not exists (select 1 from public.recibos r where r.id = v.recibo_id and r.studio_id = p_studio_id
                       and public.conservacion_cobro_activo(r.estado, r.importe, r.importe_devuelto))
  on conflict do nothing;
  get diagnostics v_n = row_count; v_total := v_total + v_n;
  foreach v_tabla in array array['consentimientos_salud_eventos', 'aceptaciones_contrato_eventos',
      'consentimientos_marketing_eventos', 'firmas_acuerdos', 'mandatos_sepa', 'mandatos_sepa_historial'] loop
    -- El mandato sigue haciendo falta mientras quede algo por cobrar.
    continue when v_en_uso and v_tabla like 'mandatos_sepa%';
    execute format('insert into public.conservacion_bloqueos (tabla, fila_id, studio_id, clase, bloqueado_por)
      select %L, t.id::text, $1, ''bloqueado'', $3 from public.%I t where t.studio_id = $1 and t.socio_id = $2
      on conflict do nothing', v_tabla, v_tabla) using p_studio_id, p_socio_id, p_actor;
    get diagnostics v_n = row_count; v_total := v_total + v_n;
  end loop;
  return v_total;
end $$;
revoke all on function public.conservacion_bloquear_de(text, text, text[], uuid) from public, anon, authenticated;

-- Cobros, facturas, pruebas y mandatos que lleguen DESPUÉS de segregar. Solo actúa en fichas ya segregadas.
-- Cerrojo por persona (128 casillas, para no agotar la tabla de cerrojos en una carga grande). La segregación lo pide
-- entero y los disparadores compartido: o la fila nueva ya está confirmada cuando se busca, o su disparador ve la
-- ficha ya segregada.
create function public.conservacion_casilla(p_studio_id text, p_socio_id text)
returns integer language sql immutable set search_path = '' as $$
  select pg_catalog.hashtext(p_studio_id || '/' || p_socio_id) & 127;
$$;
revoke all on function public.conservacion_casilla(text, text) from public, anon, authenticated;

-- `lock_timeout` propio y captura de todo error: un fallo aquí NUNCA deshace ni detiene un cobro. Queda anotado.
create function public.conservacion_segregar_posterior() returns trigger
language plpgsql security definer set search_path = '' set lock_timeout = '200ms' as $$
declare
  v_fila jsonb := to_jsonb(new);
  v_studio text := v_fila ->> 'studio_id';
  v_socio text := v_fila ->> 'socio_id';
  v_roles text[];
begin
  begin
    if tg_table_name = 'facturas' then
      v_socio := public.conservacion_socio_de_factura(v_studio, v_fila ->> 'id');
    end if;
    if v_socio is null then return null; end if;
    perform pg_catalog.pg_advisory_xact_lock_shared(73510, public.conservacion_casilla(v_studio, v_socio));
    if not exists (select 1 from public.solicitudes_derechos d where d.studio_id = v_studio
         and d.socio_id = v_socio and d.tipo = 'supresion' and d.retenciones_segregadas_en is not null) then
      return null;
    end if;
    -- Sin política activa (desactivada después), lo fiscal queda solo para la propietaria.
    select p.roles_fiscales into v_roles from public.conservacion_politicas p
     where p.studio_id = v_studio and p.circuito = 'B2C_ESTUDIO' and p.activa;
    perform public.conservacion_bloquear_de(v_studio, v_socio, coalesce(v_roles, array['PROPIETARIO']), null);
  exception when others then
    raise warning 'conservacion: sin segregar en % (%)', tg_table_name, sqlstate;
    begin
      insert into public.conservacion_incidencias (studio_id, socio_id, tabla, codigo) values (v_studio, v_socio, tg_table_name, sqlstate);
    exception when others then
      raise warning 'conservacion: incidencia sin anotar (%)', sqlstate;
    end;
  end;
  return null;
end $$;
revoke all on function public.conservacion_segregar_posterior() from public, anon, authenticated;
create trigger trg_conservacion_posterior after insert or update of estado, socio_id, importe_devuelto on public.recibos
  for each row execute function public.conservacion_segregar_posterior();
create trigger trg_conservacion_posterior after insert on public.facturas
  for each row execute function public.conservacion_segregar_posterior();
create trigger trg_conservacion_posterior after insert on public.consentimientos_salud_eventos
  for each row execute function public.conservacion_segregar_posterior();
create trigger trg_conservacion_posterior after insert on public.aceptaciones_contrato_eventos
  for each row execute function public.conservacion_segregar_posterior();
create trigger trg_conservacion_posterior after insert on public.consentimientos_marketing_eventos
  for each row execute function public.conservacion_segregar_posterior();
create trigger trg_conservacion_posterior after insert on public.firmas_acuerdos
  for each row execute function public.conservacion_segregar_posterior();
create trigger trg_conservacion_posterior after insert on public.mandatos_sepa
  for each row execute function public.conservacion_segregar_posterior();
create trigger trg_conservacion_posterior after insert on public.mandatos_sepa_historial
  for each row execute function public.conservacion_segregar_posterior();
create trigger trg_conservacion_posterior after insert or update of estado, socio_id, recibo_id on public.ventas_pos
  for each row execute function public.conservacion_segregar_posterior();

-- Vuelve a segregar lo que un disparador no pudo. La llama el equipo de Tentare; repetirla no cambia nada.
create function public.conservacion_reparar_incidencias(p_actor uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  i record;
  v_roles text[];
  v_ids uuid[];
  v_n integer := 0;
begin
  if not public.es_equipo_tentare(p_actor) then raise exception 'SOLO_EQUIPO' using errcode = '42501'; end if;
  for i in select distinct x.studio_id, x.socio_id from public.conservacion_incidencias x
            where x.resuelta_en is null and x.socio_id is not null loop
    perform pg_catalog.pg_advisory_xact_lock(73510, public.conservacion_casilla(i.studio_id, i.socio_id));
    -- Las que había ANTES: una anotada mientras tanto se queda abierta para la siguiente pasada.
    select array_agg(x.id) into v_ids from public.conservacion_incidencias x
     where x.studio_id = i.studio_id and x.socio_id = i.socio_id and x.resuelta_en is null;
    if exists (select 1 from public.solicitudes_derechos d where d.studio_id = i.studio_id and d.socio_id = i.socio_id
                 and d.tipo = 'supresion' and d.retenciones_segregadas_en is not null) then
      select p.roles_fiscales into v_roles from public.conservacion_politicas p
       where p.studio_id = i.studio_id and p.circuito = 'B2C_ESTUDIO' and p.activa;
      perform public.conservacion_bloquear_de(i.studio_id, i.socio_id, coalesce(v_roles, array['PROPIETARIO']), p_actor);
    end if;
    update public.conservacion_incidencias set resuelta_en = now() where id = any (v_ids);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.conservacion_reparar_incidencias(uuid) from public, anon, authenticated;
grant execute on function public.conservacion_reparar_incidencias(uuid) to service_role;

create function public.registrar_segregacion_solicitud(p_studio_id text, p_solicitud_id text, p_actor uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v public.solicitudes_derechos;
  v_roles text[];
  v_total integer;
begin
  if not exists (select 1 from public.studios s where s.id = p_studio_id and s.owner_auth_user_id = p_actor) then
    raise exception 'SOLO_PROPIETARIA' using errcode = '42501';
  end if;
  select p.roles_fiscales into v_roles from public.conservacion_politicas p
   where p.studio_id = p_studio_id and p.circuito = 'B2C_ESTUDIO' and p.activa and p.aprobacion_ref is not null;
  if v_roles is null then raise exception 'SIN_POLITICA' using errcode = 'P0001'; end if;
  select * into v from public.solicitudes_derechos d
   where d.id = p_solicitud_id and d.studio_id = p_studio_id and d.tipo = 'supresion' for update;
  if not found then raise exception 'NO_ENCONTRADA' using errcode = 'P0001'; end if;
  if v.retenciones_segregadas_en is not null then raise exception 'YA_REGISTRADA' using errcode = 'P0001'; end if;
  if v.estado <> 'resuelta' or not exists (select 1 from public.supresiones sp
      where sp.studio_id = p_studio_id and sp.socio_id = v.socio_id and sp.ejecutada_en is not null) then
    raise exception 'SIN_SUPRESION' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(73510, public.conservacion_casilla(p_studio_id, v.socio_id));
  v_total := public.conservacion_bloquear_de(p_studio_id, v.socio_id, v_roles, p_actor);
  update public.solicitudes_derechos set retenciones_segregadas_en = now() where id = v.id;
  return v_total;
end $$;
revoke all on function public.registrar_segregacion_solicitud(text, text, uuid) from public, anon, authenticated;
grant execute on function public.registrar_segregacion_solicitud(text, text, uuid) to service_role;

create function public.solicitar_acceso_bloqueado(p_studio_id text, p_actor uuid, p_tipo text, p_finalidad text,
  p_organismo text, p_expediente text, p_tabla text, p_filas text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not exists (select 1 from public.studios s where s.id = p_studio_id and s.owner_auth_user_id = p_actor) then
    raise exception 'SOLO_PROPIETARIA' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(p_filas) f where not exists (select 1 from public.conservacion_bloqueos b
       where b.studio_id = p_studio_id and b.tabla = p_tabla and b.fila_id = f and b.anulado_en is null and not b.suelto and (b.abierto_hasta is null or b.abierto_hasta <= now()))) then
    raise exception 'NO_ENCONTRADA' using errcode = 'P0001';
  end if;
  insert into public.conservacion_autorizaciones (studio_id, tipo, finalidad, organismo, expediente, tabla, filas, solicitada_por)
  values (p_studio_id, p_tipo, p_finalidad, p_organismo, p_expediente, p_tabla, p_filas, p_actor) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.solicitar_acceso_bloqueado(text, uuid, text, text, text, text, text, text[]) from public, anon, authenticated;
grant execute on function public.solicitar_acceso_bloqueado(text, uuid, text, text, text, text, text, text[]) to service_role;

-- La versión de lo que se aprueba: su contenido, sin las columnas que pone la aprobación. Quien aprueba manda la que
-- ha visto; si algo cambió, no vale.
create function public.conservacion_version(p_fila jsonb) returns text language sql immutable set search_path = '' as $$
  select md5((p_fila - array['aprobada_por', 'aprobada_en', 'caduca_en', 'cerrada_por', 'cerrada_en', 'cierre_efectivo'])::text);
$$;
revoke all on function public.conservacion_version(jsonb) from public, anon, authenticated;

-- Caduca a los 7 días.
create function public.aprobar_acceso_bloqueado(p_id uuid, p_actor uuid, p_version text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  a public.conservacion_autorizaciones;
  v_hasta timestamptz := now() + interval '7 days';
begin
  if not public.es_equipo_tentare(p_actor) then raise exception 'SOLO_EQUIPO' using errcode = '42501'; end if;
  select * into a from public.conservacion_autorizaciones x where x.id = p_id for update;
  if not found or a.aprobada_por is not null or a.solicitada_por = p_actor then raise exception 'NO_ENCONTRADA' using errcode = 'P0001'; end if;
  if p_version is distinct from public.conservacion_version(to_jsonb(a)) then raise exception 'VERSION_CAMBIADA' using errcode = 'P0001'; end if;
  update public.conservacion_autorizaciones set aprobada_por = p_actor, aprobada_en = now(), caduca_en = v_hasta where id = p_id;
  return v_hasta;
end $$;
revoke all on function public.aprobar_acceso_bloqueado(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.aprobar_acceso_bloqueado(uuid, uuid, text) to service_role;

-- Una fila de una autorización aprobada y sin caducar, por quien la pidió. Deja constancia antes de devolver nada.
create function public.usar_acceso_bloqueado(p_studio_id text, p_autorizacion uuid, p_fila text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  a public.conservacion_autorizaciones;
  v jsonb;
begin
  select * into a from public.conservacion_autorizaciones x
   where x.id = p_autorizacion and x.studio_id = p_studio_id and x.solicitada_por = p_actor
     and x.aprobada_por is not null and x.caduca_en > now() and p_fila = any (x.filas);
  if not found or not exists (select 1 from public.studios s where s.id = p_studio_id and s.owner_auth_user_id = p_actor) then
    raise exception 'SIN_AUTORIZACION' using errcode = '42501';
  end if;
  if not exists (select 1 from public.conservacion_bloqueos b where b.studio_id = p_studio_id and b.tabla = a.tabla
                   and b.fila_id = p_fila and b.anulado_en is null and not b.suelto and (b.abierto_hasta is null or b.abierto_hasta <= now())) then
    raise exception 'NO_ENCONTRADA' using errcode = 'P0001';
  end if;
  insert into public.conservacion_accesos (studio_id, autorizacion_id, tabla, fila_id, accion, actor)
  values (p_studio_id, a.id, a.tabla, p_fila, case a.tipo when 'consulta' then 'consulta' when 'retirada' then 'retirada' else 'levantamiento' end, p_actor);
  if a.tipo = 'retirada' then
    update public.conservacion_bloqueos set anulado_en = now(), anulado_por = a.id where studio_id = p_studio_id and tabla = a.tabla and fila_id = p_fila;
    return '{}'::jsonb;
  end if;
  if a.tipo = 'correccion' then
    update public.conservacion_bloqueos set abierto_hasta = a.caduca_en where studio_id = p_studio_id and tabla = a.tabla and fila_id = p_fila;
    return '{}'::jsonb;
  end if;
  execute format('select to_jsonb(t) from public.%I t where t.id::text = $1 and t.studio_id = $2', a.tabla)
    into v using p_fila, p_studio_id;
  return v;
end $$;
revoke all on function public.usar_acceso_bloqueado(text, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.usar_acceso_bloqueado(text, uuid, text, uuid) to service_role;

-- Supresiones resueltas a las que les falta la respuesta final declarada (la lista de la pantalla).
create function public.supresiones_por_cerrar(p_studio_id text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.studios s where s.id = p_studio_id and s.owner_auth_user_id = p_actor) then
    raise exception 'SOLO_PROPIETARIA' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'solicitada_en', d.solicitada_en,
      'retenciones_segregadas_en', d.retenciones_segregadas_en,
      'terceros_pendientes', (select coalesce(sum(jsonb_array_length(sp.terceros_pendientes)), 0) from public.supresiones sp
          where sp.studio_id = d.studio_id and sp.socio_id = d.socio_id),
      'excepcion', (select case when bool_or(e.aprobada_por is not null) then 'aprobada' when count(*) > 0 then 'propuesta' end
          from public.conservacion_excepciones_terceros e where e.studio_id = d.studio_id and e.solicitud_id = d.id))
      order by d.solicitada_en)
    from public.solicitudes_derechos d
   where d.studio_id = p_studio_id and d.tipo = 'supresion' and d.estado = 'resuelta' and d.respuesta_final_enviada_en is null), '[]'::jsonb);
end $$;
revoke all on function public.supresiones_por_cerrar(text, uuid) from public, anon, authenticated;
grant execute on function public.supresiones_por_cerrar(text, uuid) to service_role;

-- ── Circuito SaaS (Tentare responsable; el estudio es el cliente) ──
-- Aparte de `solicitudes_derechos`: el estudio no lo ve. Sin ficha ni datos de la persona, solo fechas y referencias.
create table public.conservacion_solicitudes_saas (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null,
  recibida date not null,
  -- Lo que el estudio tenía en el Stripe de Tentare al darla de alta, leído por la base, para comprobarlo al cerrar.
  stripe_customer_id text,
  stripe_subscription_id text,
  supresiones_el date,
  supresiones_ref text,
  retenciones_el date,
  retenciones_ref text,
  terceros_el date,
  terceros_ref text,
  respuesta_el date,
  respuesta_ref text,
  nota text,
  -- Qué se afirma de Stripe. Faltar una referencia NO es que no haya nada: solo se da por bueno justificándolo.
  stripe_resultado text check (stripe_resultado in ('eliminado', 'retenido_fiscal', 'sin_referencia_justificada')),
  stripe_detalle text,
  propuesto_por uuid,
  propuesto_en timestamptz,
  cerrada_por uuid,
  cerrada_en timestamptz,
  cierre_efectivo date,
  check (cierre_efectivo is null or (propuesto_por is not null and cerrada_por is not null and cerrada_en is not null
    and cerrada_por <> propuesto_por and length(btrim(coalesce(nota, ''))) >= 30 and stripe_resultado is not null
    and (stripe_resultado = 'eliminado' or length(btrim(coalesce(stripe_detalle, ''))) >= 30)))
);
alter table public.conservacion_solicitudes_saas enable row level security;
revoke all on public.conservacion_solicitudes_saas from public, anon, authenticated, service_role;
grant select on public.conservacion_solicitudes_saas to service_role;
create policy exige_doble_factor on public.conservacion_solicitudes_saas as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Cierre del circuito Tentare en dos pasos y dos personas. Primero, las cuatro evidencias con la justificación.
create function public.proponer_cierre_saas(
  p_id uuid, p_actor uuid,
  p_supresiones_el date, p_supresiones_ref text,
  p_retenciones_el date, p_retenciones_ref text,
  p_terceros_el date, p_terceros_ref text,
  p_respuesta_el date, p_respuesta_ref text, p_nota text, p_stripe_resultado text, p_stripe_detalle text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.conservacion_solicitudes_saas;
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  if not public.es_equipo_tentare(p_actor) then raise exception 'SOLO_EQUIPO' using errcode = '42501'; end if;
  select * into v from public.conservacion_solicitudes_saas s where s.id = p_id for update;
  if not found then raise exception 'NO_ENCONTRADA' using errcode = 'P0001'; end if;
  if v.cierre_efectivo is not null then raise exception 'YA_REGISTRADA' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_nota, ''))) < 30 then raise exception 'SIN_JUSTIFICACION' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(array[p_supresiones_el, p_retenciones_el, p_terceros_el, p_respuesta_el]) f
              where f is null or f < v.recibida or f > v_hoy)
     or exists (select 1 from unnest(array[p_supresiones_ref, p_retenciones_ref, p_terceros_ref, p_respuesta_ref]) r
              where r is null or r !~ '^[A-Za-z0-9._-]{1,80}$') then
    raise exception 'SIN_EVIDENCIA' using errcode = 'P0001';
  end if;
  if p_stripe_resultado is null or p_stripe_resultado not in ('eliminado', 'retenido_fiscal', 'sin_referencia_justificada') then
    raise exception 'SIN_EVIDENCIA' using errcode = 'P0001';
  end if;
  -- Sin referencia de cliente no se puede afirmar nada sobre él; y «sin referencia» solo si no hay ninguna.
  if (p_stripe_resultado = 'sin_referencia_justificada' and (v.stripe_customer_id is not null or v.stripe_subscription_id is not null))
     or (p_stripe_resultado <> 'sin_referencia_justificada' and v.stripe_customer_id is null) then
    raise exception 'STRIPE_PENDIENTE' using errcode = 'P0001';
  end if;
  if p_stripe_resultado <> 'eliminado' and length(btrim(coalesce(p_stripe_detalle, ''))) < 30 then
    raise exception 'SIN_JUSTIFICACION' using errcode = 'P0001';
  end if;
  update public.conservacion_solicitudes_saas set
    stripe_resultado = p_stripe_resultado, stripe_detalle = btrim(p_stripe_detalle),
    supresiones_el = p_supresiones_el, supresiones_ref = p_supresiones_ref,
    retenciones_el = p_retenciones_el, retenciones_ref = p_retenciones_ref,
    terceros_el = p_terceros_el, terceros_ref = p_terceros_ref,
    respuesta_el = p_respuesta_el, respuesta_ref = p_respuesta_ref,
    nota = btrim(p_nota), propuesto_por = p_actor, propuesto_en = now()
   where id = p_id;
end $$;
revoke all on function public.proponer_cierre_saas(uuid, uuid, date, text, date, text, date, text, date, text, text, text, text) from public, anon, authenticated;
grant execute on function public.proponer_cierre_saas(uuid, uuid, date, text, date, text, date, text, date, text, text, text, text) to service_role;

-- Después, OTRA persona del equipo lo aprueba; queda quién y cuándo.
create function public.registrar_cierre_saas(p_id uuid, p_actor uuid, p_version text)
returns date language plpgsql security definer set search_path = '' as $$
declare
  v public.conservacion_solicitudes_saas;
  v_cierre date;
begin
  if not public.es_equipo_tentare(p_actor) then raise exception 'SOLO_EQUIPO' using errcode = '42501'; end if;
  select * into v from public.conservacion_solicitudes_saas s where s.id = p_id for update;
  if not found then raise exception 'NO_ENCONTRADA' using errcode = 'P0001'; end if;
  if v.cierre_efectivo is not null then raise exception 'YA_REGISTRADA' using errcode = 'P0001'; end if;
  if v.propuesto_por is null then raise exception 'SIN_PROPUESTA' using errcode = 'P0001'; end if;
  if v.propuesto_por = p_actor then raise exception 'MISMA_PERSONA' using errcode = '42501'; end if;
  if p_version is distinct from public.conservacion_version(to_jsonb(v)) then raise exception 'VERSION_CAMBIADA' using errcode = 'P0001'; end if;
  v_cierre := greatest(v.supresiones_el, v.retenciones_el, v.terceros_el, v.respuesta_el);
  update public.conservacion_solicitudes_saas set cerrada_por = p_actor, cerrada_en = now(), cierre_efectivo = v_cierre where id = p_id;
  insert into public.conservacion_constancias (studio_id, circuito, recibida, respuesta_final, cierre_efectivo)
  values (v.studio_id, 'SAAS_TENTARE', v.recibida, v.respuesta_el, v_cierre);
  return v_cierre;
end $$;
revoke all on function public.registrar_cierre_saas(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.registrar_cierre_saas(uuid, uuid, text) to service_role;

-- Alta de una solicitud del circuito Tentare: una abierta por estudio. La ruta comprueba antes que actúa el equipo.
create function public.registrar_alta_saas(p_studio_id text, p_actor uuid, p_recibida date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_actor is null or p_recibida is null or p_recibida > (now() at time zone 'Europe/Madrid')::date then
    raise exception 'SIN_EVIDENCIA' using errcode = 'P0001';
  end if;
  if not public.es_equipo_tentare(p_actor) then raise exception 'SOLO_EQUIPO' using errcode = '42501'; end if;
  perform 1 from public.studios s where s.id = p_studio_id for update;
  if not found then raise exception 'NO_ENCONTRADA' using errcode = 'P0001'; end if;
  if exists (select 1 from public.conservacion_solicitudes_saas s where s.studio_id = p_studio_id and s.cierre_efectivo is null) then
    raise exception 'YA_REGISTRADA' using errcode = 'P0001';
  end if;
  insert into public.conservacion_solicitudes_saas (studio_id, recibida, stripe_customer_id, stripe_subscription_id)
  select s.id, p_recibida, s.stripe_customer_id, s.subscription_id from public.studios s where s.id = p_studio_id
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.registrar_alta_saas(text, uuid, date) from public, anon, authenticated;
grant execute on function public.registrar_alta_saas(text, uuid, date) to service_role;

-- Lo que la pantalla interna necesita: solicitudes abiertas y accesos por aprobar. Sin datos bloqueados.
create function public.panel_conservacion_interno()
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'incidencias', (select count(*) from public.conservacion_incidencias i where i.resuelta_en is null),
    'solicitudes', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'studio_id', s.studio_id, 'recibida', s.recibida, 'propuesta', s.propuesto_por is not null, 'nota', s.nota,
       'stripe_resultado', s.stripe_resultado, 'stripe_detalle', s.stripe_detalle,
       'sin_referencia', s.stripe_customer_id is null and s.stripe_subscription_id is null,
       'supresiones_el', s.supresiones_el, 'supresiones_ref', s.supresiones_ref, 'retenciones_el', s.retenciones_el, 'retenciones_ref', s.retenciones_ref,
       'terceros_el', s.terceros_el, 'terceros_ref', s.terceros_ref, 'respuesta_el', s.respuesta_el, 'respuesta_ref', s.respuesta_ref,
       'version', public.conservacion_version(to_jsonb(s))) order by s.recibida)
       from public.conservacion_solicitudes_saas s where s.cierre_efectivo is null), '[]'::jsonb),
    'excepciones', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'studio_id', e.studio_id, 'motivo', e.motivo,
       'detalle', e.detalle, 'cubiertos', e.cubiertos, 'revisar_el', e.revisar_el,
       'solicitud_id', e.solicitud_id, 'version', public.conservacion_version(to_jsonb(e))) order by e.propuesta_en)
       from public.conservacion_excepciones_terceros e where e.aprobada_por is null), '[]'::jsonb),
    'autorizaciones', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'studio_id', a.studio_id, 'tipo', a.tipo,
       'finalidad', a.finalidad, 'organismo', a.organismo, 'expediente', a.expediente, 'tabla', a.tabla, 'filas', a.filas,
       'solicitada_en', a.solicitada_en, 'version', public.conservacion_version(to_jsonb(a))) order by a.solicitada_en)
       from public.conservacion_autorizaciones a where a.aprobada_por is null), '[]'::jsonb));
$$;
revoke all on function public.panel_conservacion_interno() from public, anon, authenticated;
grant execute on function public.panel_conservacion_interno() to service_role;

-- Para la propietaria: QUÉ está bloqueado (sin su contenido) y en qué está cada petición suya.
create function public.accesos_bloqueados(p_studio_id text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.studios s where s.id = p_studio_id and s.owner_auth_user_id = p_actor) then
    raise exception 'SOLO_PROPIETARIA' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'bloqueadas', coalesce((select jsonb_agg(jsonb_build_object('tabla', b.tabla, 'fila_id', b.fila_id, 'bloqueado_en', b.bloqueado_en) order by b.tabla, b.bloqueado_en)
       from public.conservacion_bloqueos b where b.studio_id = p_studio_id and b.anulado_en is null and not b.suelto and (b.abierto_hasta is null or b.abierto_hasta <= now()) and b.clase = 'bloqueado'), '[]'::jsonb),
    'autorizaciones', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'expediente', a.expediente, 'tabla', a.tabla,
       'filas', a.filas, 'caduca_en', a.caduca_en) order by a.solicitada_en desc)
       from public.conservacion_autorizaciones a where a.studio_id = p_studio_id and a.solicitada_por = p_actor
         and (a.caduca_en is null or a.caduca_en > now())), '[]'::jsonb));
end $$;
revoke all on function public.accesos_bloqueados(text, uuid) from public, anon, authenticated;
grant execute on function public.accesos_bloqueados(text, uuid) to service_role;

commit;

-- ── Reversión (solo antes de que haya datos que conservar; borrar constancias es irreversible) ──
-- drop policy conservacion_bloqueo en facturas, recibos, las tres de consentimientos/aceptaciones, firmas_acuerdos,
--   mandatos_sepa y mandatos_sepa_historial; drop function conservacion_ocultas, solicitar_/aprobar_/usar_acceso_bloqueado, supresiones_por_cerrar,
--   registrar_alta_saas, panel_conservacion_interno, accesos_bloqueados;
--   drop table public.conservacion_bloqueos, public.conservacion_accesos, public.conservacion_autorizaciones;
-- drop function public.registrar_segregacion_solicitud(text, text, uuid);
-- drop trigger trg_conservacion_posterior on recibos, facturas, las tres de consentimientos/aceptaciones, firmas_acuerdos,
--   mandatos_sepa y mandatos_sepa_historial; drop function conservacion_segregar_posterior, conservacion_bloquear_de, conservacion_version;
-- drop view public.conservacion_vigentes;
-- drop function conservacion_cobro_activo, conservacion_socio_de_factura, conservacion_facturas_de;
-- ventas_pos: su política y su disparador; drop function conservacion_reparar_incidencias, conservacion_casilla; drop table conservacion_incidencias;
-- drop function public.proponer_excepcion_terceros(text, text, uuid, text, text, date), public.aprobar_excepcion_terceros(uuid, uuid, text), public.excepcion_terceros_vigente(text, text, boolean);
-- drop table public.conservacion_excepciones_terceros;
-- drop function public.registrar_cierre_saas(uuid, uuid, text);
-- drop table public.conservacion_solicitudes_saas;
-- drop function public.registrar_cierre_solicitud(text, text, uuid, text, timestamptz, text);
-- drop trigger trg_solicitudes_derechos_hechos_de_cierre on public.solicitudes_derechos;
-- drop function public.solicitudes_derechos_hechos_de_cierre();
-- drop trigger trg_conservacion_politica_fija on public.conservacion_politicas; drop function public.conservacion_politica_fija();
-- drop table public.conservacion_constancias, public.conservacion_retenciones, public.conservacion_politicas;
-- alter table public.solicitudes_derechos drop column respuesta_final_enviada_en, drop column respuesta_final_ref,
--   drop column retenciones_segregadas_en, drop column cierre_nota;
-- drop trigger trg_solicitudes_derechos_cierre_justificado on public.solicitudes_derechos;
-- drop function solicitudes_derechos_cierre_justificado, es_equipo_tentare, proponer_cierre_saas;
