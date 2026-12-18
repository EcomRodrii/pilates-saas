-- ═══════════════════════════════════════════════════════════════════════════
-- ROOM 58 · Archivo independiente de evidencia contractual (ENSAYO TÉCNICO).
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Qué resuelve: al cerrar un estudio, el justificante de que aceptó el acuerdo de
-- encargo y la evidencia de sus mandatos SEPA no pueden depender de la fila del
-- estudio (que las FK impiden borrar) ni quedar visibles para un estudio cerrado.
-- Este archivo guarda una COPIA mínima, con su huella de integridad, en una tabla
-- SIN clave ajena a `studios`, a la que solo llega service_role (custodia de Tentare).
--
-- Qué NO hace (a propósito):
--   · NO fija ningún plazo de conservación. `retener_hasta` nace NULL = «sin plazo
--     aprobado»: lo que no tiene fecha NO se purga nunca. Los plazos (6 años, 30 y
--     90 días…) son decisión de Marcos pendiente de validación jurídica y de
--     verificación técnica; nada aquí los activa y NINGÚN código de la aplicación
--     ni ningún cron llama a fijar la retención ni a purgar (lo comprueba un test).
--   · NO borra ni modifica las evidencias originales (dpa_aceptaciones,
--     mandatos_sepa y su historial siguen inmutables) ni toca `purgar_estudio_vencido`.
--   · NO borra estudios. Cerrar el acceso solo corta quién entra.
--
-- Qué se conserva (solo lo imprescindible para acreditar el consentimiento y el mandato):
--   DPA: id de la aceptación, versión (hash), quién firmó (usuario, nombre y cargo declarados,
--        correo y si estaba verificado), la identidad legal del estudio, la declaración de
--        representación, el nivel de autenticación, la fecha y la huella (HMAC) de la IP.
--        NO se copia el user-agent.
--   SEPA: id del mandato, socia (id opaco), referencia, fecha de firma, estado, 4 últimos
--        dígitos, evidencia (tipo/referencia/quién y cuándo la registró) y su historial.
--        NO se copia el IBAN (ni cifrado).
--   El texto exacto de cada versión del acuerdo vive en `dpa_versiones` (global, inmutable,
--   sin datos de estudios) y se reconstruye por `version_hash`.
--
-- Suspensión de purga («bloqueo por responsabilidades»): `archivo_suspender_purga` congela
-- las filas de un estudio; la purga las omite aunque su plazo haya vencido.
-- ═══════════════════════════════════════════════════════════════════════════

create table if not exists public.archivo_evidencia_contractual (
  id text primary key,
  -- SIN clave ajena: el archivo sobrevive a la fila del estudio.
  studio_id text not null,
  tipo text not null check (tipo in ('DPA_ACEPTACION', 'MANDATO_SEPA')),
  origen_id text not null,
  contenido jsonb not null,
  huella_sha256 text not null check (huella_sha256 ~ '^[0-9a-f]{64}$'),
  archivado_en timestamptz not null default now(),
  -- NULL = sin plazo aprobado → no se purga nunca.
  retener_hasta timestamptz,
  purga_suspendida boolean not null default false,
  suspension_motivo text,
  suspension_en timestamptz,
  constraint uq_archivo_evidencia_origen unique (tipo, origen_id),
  constraint archivo_retencion_posterior_al_archivo check (retener_hasta is null or retener_hasta >= archivado_en),
  constraint archivo_suspension_con_motivo check (not purga_suspendida or (suspension_motivo is not null and btrim(suspension_motivo) <> ''))
);
create index if not exists idx_archivo_evidencia_studio on public.archivo_evidencia_contractual (studio_id);

alter table public.archivo_evidencia_contractual enable row level security;
revoke all on table public.archivo_evidencia_contractual from public, anon, authenticated;
grant all on table public.archivo_evidencia_contractual to service_role;
-- Sin ninguna política permisiva: ni la propietaria ni nadie con sesión de usuario lee ni escribe aquí.
-- La restrictiva exige_doble_factor va igual que en el resto de tablas (invariante del repo): defensa en profundidad.
create policy exige_doble_factor on public.archivo_evidencia_contractual as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

comment on table public.archivo_evidencia_contractual is
  'Copia mínima de la evidencia contractual de estudios cerrados, sin FK a studios. Solo service_role. retener_hasta NULL = sin plazo aprobado (no se purga). Ver cabecera de 20261218150000.';

-- Inmutable fuera de las funciones de gestión: el contenido y la huella no cambian jamás; solo
-- retención y suspensión, y solo a través de archivo_fijar_retencion / archivo_suspender_purga.
-- Borrar solo lo hace archivo_purgar_vencidas.
create or replace function public.archivo_evidencia_proteger()
returns trigger language plpgsql set search_path = '' as $f$
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('tentare.archivo_purga', true), '') <> 'on' then
      raise exception 'archivo_evidencia_contractual: solo se borra con archivo_purgar_vencidas' using errcode = 'insufficient_privilege';
    end if;
    return old;
  end if;
  if coalesce(current_setting('tentare.archivo_gestion', true), '') <> 'on'
     or (to_jsonb(new) - 'retener_hasta' - 'purga_suspendida' - 'suspension_motivo' - 'suspension_en')
        is distinct from (to_jsonb(old) - 'retener_hasta' - 'purga_suspendida' - 'suspension_motivo' - 'suspension_en') then
    raise exception 'archivo_evidencia_contractual: el contenido es inmutable; la retención solo cambia con sus funciones' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$f$;
revoke all on function public.archivo_evidencia_proteger() from public, anon, authenticated;
drop trigger if exists archivo_evidencia_proteger on public.archivo_evidencia_contractual;
create trigger archivo_evidencia_proteger before update or delete on public.archivo_evidencia_contractual
  for each row execute function public.archivo_evidencia_proteger();

-- ── 1) Archivar: copia mínima de lo que hoy hay en las evidencias originales ─────────────────
-- p_ejecutar=false: solo cuenta. Solo estudios con el contrato terminado (cierre).
create or replace function public.archivar_evidencia_estudio(p_studio_id text, p_ejecutar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cerrado timestamptz;
  v_dpa_total bigint; v_dpa_nuevas bigint; v_man_total bigint; v_man_nuevas bigint;
begin
  select s.contrato_terminado_en into v_cerrado from public.studios s where s.id = p_studio_id;
  if not found then raise exception 'archivar_evidencia_estudio: el estudio % no existe', p_studio_id; end if;
  if v_cerrado is null then
    raise exception 'archivar_evidencia_estudio: % no tiene el contrato terminado; no se archiva la evidencia de un estudio vivo', p_studio_id;
  end if;

  select count(*), count(*) filter (where not exists (select 1 from public.archivo_evidencia_contractual x where x.tipo = 'DPA_ACEPTACION' and x.origen_id = a.id))
    into v_dpa_total, v_dpa_nuevas from public.dpa_aceptaciones a where a.studio_id = p_studio_id;
  select count(*), count(*) filter (where not exists (select 1 from public.archivo_evidencia_contractual x where x.tipo = 'MANDATO_SEPA' and x.origen_id = m.id))
    into v_man_total, v_man_nuevas from public.mandatos_sepa m where m.studio_id = p_studio_id;

  if p_ejecutar then
    insert into public.archivo_evidencia_contractual (id, studio_id, tipo, origen_id, contenido, huella_sha256)
    select 'DPA_ACEPTACION:' || a.id, a.studio_id, 'DPA_ACEPTACION', a.id, c.contenido,
           encode(sha256(convert_to(c.contenido::text, 'UTF8')), 'hex')
      from public.dpa_aceptaciones a
     cross join lateral (select jsonb_build_object(
        'aceptacion_id', a.id, 'version_hash', a.version_hash, 'firmante_user_id', a.firmante_user_id,
        'firmante_nombre', a.firmante_nombre, 'firmante_cargo', a.firmante_cargo,
        'estudio_identidad', a.estudio_identidad, 'aceptada_en', a.aceptada_en, 'ip_huella', a.ip_huella,
        'declaracion_representacion', a.declaracion_representacion, 'nivel_autenticacion', a.nivel_autenticacion,
        'email_firmante', a.email_firmante, 'email_verificado', a.email_verificado) as contenido) c
     where a.studio_id = p_studio_id
    on conflict (tipo, origen_id) do nothing;

    insert into public.archivo_evidencia_contractual (id, studio_id, tipo, origen_id, contenido, huella_sha256)
    select 'MANDATO_SEPA:' || m.id, m.studio_id, 'MANDATO_SEPA', m.id, c.contenido,
           encode(sha256(convert_to(c.contenido::text, 'UTF8')), 'hex')
      from public.mandatos_sepa m
     cross join lateral (select jsonb_build_object(
        'mandato_id', m.id, 'socio_id', m.socio_id, 'ref_mandato', m.ref_mandato, 'fecha_firma', m.fecha_firma,
        'estado', m.estado, 'iban_ultimos4', m.iban_ultimos4, 'creada_en', m.creada_en,
        'evidencia_tipo', m.evidencia_tipo, 'evidencia_referencia', m.evidencia_referencia,
        'registrado_por', m.registrado_por, 'registrado_en', m.registrado_en,
        'historial', coalesce((
           select jsonb_agg(jsonb_build_object(
                    'evento', h.evento, 'datos_version', h.datos_version, 'ref_mandato', h.ref_mandato,
                    'fecha_firma', h.fecha_firma, 'iban_ultimos4', h.iban_ultimos4, 'estado', h.estado,
                    'evidencia_tipo', h.evidencia_tipo, 'evidencia_referencia', h.evidencia_referencia,
                    'registrado_por', h.registrado_por, 'registrado_en', h.registrado_en, 'en', h.en)
                  order by h.en, h.id)
             from public.mandatos_sepa_historial h where h.mandato_id = m.id and h.studio_id = m.studio_id), '[]'::jsonb)) as contenido) c
     where m.studio_id = p_studio_id
    on conflict (tipo, origen_id) do nothing;
  end if;

  return jsonb_build_object('modo', case when p_ejecutar then 'activa' else 'informe' end,
    'dpa', jsonb_build_object('en_origen', v_dpa_total, 'por_archivar', v_dpa_nuevas),
    'mandatos', jsonb_build_object('en_origen', v_man_total, 'por_archivar', v_man_nuevas));
end;
$$;

-- ── 2) Retención: SOLO existe el mecanismo; nadie lo llama hasta que haya plazos aprobados ─────
create or replace function public.archivo_fijar_retencion(p_studio_id text, p_retener_hasta timestamptz)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_n bigint;
begin
  perform set_config('tentare.archivo_gestion', 'on', true);
  update public.archivo_evidencia_contractual set retener_hasta = p_retener_hasta where studio_id = p_studio_id;
  get diagnostics v_n = row_count;
  perform set_config('tentare.archivo_gestion', 'off', true);
  return v_n;
end;
$$;

-- ── 3) Suspensión de purga («bloqueo por responsabilidades») ────────────────────────────────
create or replace function public.archivo_suspender_purga(p_studio_id text, p_suspender boolean, p_motivo text default null)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_n bigint;
begin
  if p_suspender and (p_motivo is null or btrim(p_motivo) = '') then
    raise exception 'archivo_suspender_purga: hace falta el motivo de la suspensión';
  end if;
  perform set_config('tentare.archivo_gestion', 'on', true);
  update public.archivo_evidencia_contractual
     set purga_suspendida = p_suspender,
         suspension_motivo = case when p_suspender then btrim(p_motivo) else null end,
         suspension_en = case when p_suspender then now() else null end
   where studio_id = p_studio_id;
  get diagnostics v_n = row_count;
  perform set_config('tentare.archivo_gestion', 'off', true);
  return v_n;
end;
$$;

-- ── 4) Purga: solo filas CON plazo vencido y SIN suspensión. p_ejecutar=false: informe. ───────
create or replace function public.archivo_purgar_vencidas(p_ahora timestamptz default now(), p_ejecutar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sin_plazo bigint; v_no_vencidas bigint; v_suspendidas bigint; v_a_purgar bigint; v_purgadas bigint := 0;
begin
  select count(*) filter (where retener_hasta is null),
         count(*) filter (where retener_hasta > p_ahora),
         count(*) filter (where retener_hasta <= p_ahora and purga_suspendida),
         count(*) filter (where retener_hasta <= p_ahora and not purga_suspendida)
    into v_sin_plazo, v_no_vencidas, v_suspendidas, v_a_purgar
    from public.archivo_evidencia_contractual;
  if p_ejecutar then
    perform set_config('tentare.archivo_purga', 'on', true);
    delete from public.archivo_evidencia_contractual where retener_hasta <= p_ahora and not purga_suspendida;
    get diagnostics v_purgadas = row_count;
    perform set_config('tentare.archivo_purga', 'off', true);
  end if;
  return jsonb_build_object('modo', case when p_ejecutar then 'activa' else 'informe' end,
    'sin_plazo_no_se_purgan', v_sin_plazo, 'plazo_no_vencido', v_no_vencidas,
    'vencidas_suspendidas_no_se_purgan', v_suspendidas, 'a_purgar', v_a_purgar, 'purgadas', v_purgadas);
end;
$$;

-- ── 5) Cerrar el acceso: nadie del estudio vuelve a entrar. Se niega si falta archivar algo. ───
create or replace function public.cerrar_acceso_estudio(p_studio_id text, p_ejecutar boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cerrado timestamptz;
  v_faltan bigint; v_sesiones bigint; v_equipo bigint; v_propietaria boolean;
begin
  select s.contrato_terminado_en, s.owner_auth_user_id is not null into v_cerrado, v_propietaria from public.studios s where s.id = p_studio_id;
  if not found then raise exception 'cerrar_acceso_estudio: el estudio % no existe', p_studio_id; end if;
  if v_cerrado is null then raise exception 'cerrar_acceso_estudio: % no tiene el contrato terminado', p_studio_id; end if;

  select (select count(*) from public.dpa_aceptaciones a where a.studio_id = p_studio_id
            and not exists (select 1 from public.archivo_evidencia_contractual x where x.tipo = 'DPA_ACEPTACION' and x.origen_id = a.id))
       + (select count(*) from public.mandatos_sepa m where m.studio_id = p_studio_id
            and not exists (select 1 from public.archivo_evidencia_contractual x where x.tipo = 'MANDATO_SEPA' and x.origen_id = m.id))
    into v_faltan;
  if v_faltan > 0 then
    raise exception 'cerrar_acceso_estudio: faltan % evidencia(s) por archivar en %; no se cierra el acceso sin el justificante', v_faltan, p_studio_id;
  end if;

  select count(*) into v_sesiones from public.sesion_activa where studio_id = p_studio_id;
  select count(*) into v_equipo from public.instructores where studio_id = p_studio_id and auth_user_id is not null;
  if p_ejecutar then
    update public.studios set owner_auth_user_id = null where id = p_studio_id;
    delete from public.sesion_activa where studio_id = p_studio_id;
    update public.instructores set auth_user_id = null where studio_id = p_studio_id and auth_user_id is not null;
  end if;
  return jsonb_build_object('modo', case when p_ejecutar then 'activa' else 'informe' end,
    'propietaria_con_acceso', v_propietaria, 'sesiones_activas', v_sesiones, 'equipo_con_cuenta', v_equipo);
end;
$$;

-- Solo service_role (escrito función a función: lo exige el guardián de contrato de EXECUTE por defecto).
revoke all on function public.archivar_evidencia_estudio(text, boolean) from public, anon, authenticated;
grant execute on function public.archivar_evidencia_estudio(text, boolean) to service_role;
revoke all on function public.archivo_fijar_retencion(text, timestamptz) from public, anon, authenticated;
grant execute on function public.archivo_fijar_retencion(text, timestamptz) to service_role;
revoke all on function public.archivo_suspender_purga(text, boolean, text) from public, anon, authenticated;
grant execute on function public.archivo_suspender_purga(text, boolean, text) to service_role;
revoke all on function public.archivo_purgar_vencidas(timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.archivo_purgar_vencidas(timestamptz, boolean) to service_role;
revoke all on function public.cerrar_acceso_estudio(text, boolean) from public, anon, authenticated;
grant execute on function public.cerrar_acceso_estudio(text, boolean) to service_role;
