-- ROOM 58 · (1) la huella de una versión del acuerdo ES el SHA-256 de su texto; (2) política de conservación
-- CONFIGURABLE del archivo de evidencia, apagada por defecto; (3) registro de auditoría del archivo.
-- Migración nueva: no reescribe las anteriores. Nada se activa: sin política activa y con plazo, no se fija ni se purga nada.

-- (1) Hasta ahora la huella solo se comprobaba con una expresión regular: se podía publicar una versión cuya huella
-- no correspondiera a su texto. NOT VALID = se exige a las versiones nuevas (hoy no hay ninguna publicada).
alter table public.dpa_versiones
  add constraint dpa_hash_es_sha256_del_texto
  check (hash = encode(sha256(convert_to(texto, 'UTF8')), 'hex')) not valid;

-- (2) Política de conservación: un plazo en meses por tipo de evidencia. NULL o inactiva = sin plazo (no se purga).
create table if not exists public.archivo_politica_conservacion (
  tipo text primary key check (tipo in ('DPA_ACEPTACION', 'MANDATO_SEPA')),
  plazo_meses integer check (plazo_meses is null or plazo_meses between 1 and 600),
  activa boolean not null default false,
  actualizada_en timestamptz not null default now(),
  actualizada_por text,
  constraint archivo_politica_activa_con_plazo check (not activa or plazo_meses is not null)
);
insert into public.archivo_politica_conservacion (tipo) values ('DPA_ACEPTACION'), ('MANDATO_SEPA') on conflict do nothing;

create table if not exists public.archivo_evidencia_auditoria (
  id bigint generated always as identity primary key,
  accion text not null,
  actor text not null default current_user,
  detalle jsonb not null default '{}'::jsonb,
  registrada_en timestamptz not null default now()
);

alter table public.archivo_politica_conservacion enable row level security;
alter table public.archivo_evidencia_auditoria enable row level security;
revoke all on table public.archivo_politica_conservacion, public.archivo_evidencia_auditoria from public, anon, authenticated;
grant all on table public.archivo_politica_conservacion, public.archivo_evidencia_auditoria to service_role;
create policy exige_doble_factor on public.archivo_politica_conservacion as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.archivo_evidencia_auditoria as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- La auditoría es append-only.
create or replace function public.archivo_auditoria_inmutable()
returns trigger language plpgsql set search_path = '' as $f$
begin
  raise exception 'archivo_evidencia_auditoria: el registro es inmutable' using errcode = 'insufficient_privilege';
end;
$f$;
revoke all on function public.archivo_auditoria_inmutable() from public, anon, authenticated;
create trigger archivo_auditoria_inmutable before update or delete on public.archivo_evidencia_auditoria
  for each row execute function public.archivo_auditoria_inmutable();

create or replace function public.archivo_configurar_politica(p_tipo text, p_plazo_meses integer, p_activa boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.archivo_politica_conservacion
     set plazo_meses = p_plazo_meses, activa = p_activa, actualizada_en = now(), actualizada_por = current_user
   where tipo = p_tipo;
  if not found then raise exception 'archivo_configurar_politica: tipo % desconocido', p_tipo; end if;
  insert into public.archivo_evidencia_auditoria (accion, detalle)
    values ('CONFIGURAR_POLITICA', jsonb_build_object('tipo', p_tipo, 'plazo_meses', p_plazo_meses, 'activa', p_activa));
end;
$$;

-- Aplica la política: SOLO rellena `retener_hasta` en filas que no lo tienen (nunca acorta ni alarga uno ya fijado
-- y nunca borra). p_ejecutar=false: informe. Sin política activa con plazo, no hace nada.
create or replace function public.archivo_aplicar_politica(p_ejecutar boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_a_fijar bigint := 0; v_fijadas bigint := 0; v_n bigint; r record;
begin
  for r in select tipo, plazo_meses from public.archivo_politica_conservacion where activa and plazo_meses is not null loop
    select count(*) into v_n from public.archivo_evidencia_contractual where tipo = r.tipo and retener_hasta is null;
    v_a_fijar := v_a_fijar + v_n;
    if p_ejecutar then
      perform set_config('tentare.archivo_gestion', 'on', true);
      update public.archivo_evidencia_contractual set retener_hasta = archivado_en + make_interval(months => r.plazo_meses)
        where tipo = r.tipo and retener_hasta is null;
      get diagnostics v_n = row_count;
      perform set_config('tentare.archivo_gestion', 'off', true);
      v_fijadas := v_fijadas + v_n;
    end if;
  end loop;
  if p_ejecutar then
    insert into public.archivo_evidencia_auditoria (accion, detalle) values ('APLICAR_POLITICA', jsonb_build_object('fijadas', v_fijadas));
  end if;
  return jsonb_build_object('modo', case when p_ejecutar then 'activa' else 'informe' end, 'a_fijar', v_a_fijar, 'fijadas', v_fijadas);
end;
$$;

-- (3) Las funciones de gestión existentes dejan rastro (mismo cuerpo que antes + auditoría).
create or replace function public.archivo_fijar_retencion(p_studio_id text, p_retener_hasta timestamptz)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare v_n bigint;
begin
  perform set_config('tentare.archivo_gestion', 'on', true);
  update public.archivo_evidencia_contractual set retener_hasta = p_retener_hasta where studio_id = p_studio_id;
  get diagnostics v_n = row_count;
  perform set_config('tentare.archivo_gestion', 'off', true);
  insert into public.archivo_evidencia_auditoria (accion, detalle)
    values ('FIJAR_RETENCION', jsonb_build_object('studio_id', p_studio_id, 'retener_hasta', p_retener_hasta, 'filas', v_n));
  return v_n;
end;
$$;

create or replace function public.archivo_suspender_purga(p_studio_id text, p_suspender boolean, p_motivo text default null)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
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
  insert into public.archivo_evidencia_auditoria (accion, detalle)
    values ('SUSPENDER_PURGA', jsonb_build_object('studio_id', p_studio_id, 'suspender', p_suspender, 'motivo', p_motivo, 'filas', v_n));
  return v_n;
end;
$$;

create or replace function public.archivo_purgar_vencidas(p_ahora timestamptz default now(), p_ejecutar boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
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
    insert into public.archivo_evidencia_auditoria (accion, detalle)
      values ('PURGAR_VENCIDAS', jsonb_build_object('ahora', p_ahora, 'purgadas', v_purgadas));
  end if;
  return jsonb_build_object('modo', case when p_ejecutar then 'activa' else 'informe' end,
    'sin_plazo_no_se_purgan', v_sin_plazo, 'plazo_no_vencido', v_no_vencidas,
    'vencidas_suspendidas_no_se_purgan', v_suspendidas, 'a_purgar', v_a_purgar, 'purgadas', v_purgadas);
end;
$$;

revoke all on function public.archivo_configurar_politica(text, integer, boolean) from public, anon, authenticated;
grant execute on function public.archivo_configurar_politica(text, integer, boolean) to service_role;
revoke all on function public.archivo_aplicar_politica(boolean) from public, anon, authenticated;
grant execute on function public.archivo_aplicar_politica(boolean) to service_role;
revoke all on function public.archivo_fijar_retencion(text, timestamptz) from public, anon, authenticated;
grant execute on function public.archivo_fijar_retencion(text, timestamptz) to service_role;
revoke all on function public.archivo_suspender_purga(text, boolean, text) from public, anon, authenticated;
grant execute on function public.archivo_suspender_purga(text, boolean, text) to service_role;
revoke all on function public.archivo_purgar_vencidas(timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.archivo_purgar_vencidas(timestamptz, boolean) to service_role;
