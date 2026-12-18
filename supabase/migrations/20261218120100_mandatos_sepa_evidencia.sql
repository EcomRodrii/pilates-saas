-- ROOM 58 (18-dic-2026): evidencia del mandato SEPA firmado, LIGADA a los datos del mandato.
-- Antes solo había referencia y fecha tecleadas. Ahora la evidencia (tipo y dónde la conserva el estudio, quién
-- y cuándo la registró; el archivo firmado no se guarda en Tentare) vale solo para la versión de los datos a la
-- que se ligó: IBAN, referencia del mandato y fecha de firma. Si cambia cualquiera de los tres, `datos_version`
-- sube y la evidencia anterior queda OBSOLETA (se conserva, no se borra ni se vuelve a dar por vigente) hasta que
-- se acredite la modificación o se dé de alta un mandato nuevo. Editar sin cambiar esos datos no la invalida.
-- Todo cambio queda en `mandatos_sepa_historial` (append-only, sin IBAN: solo los 4 últimos dígitos).
alter table public.mandatos_sepa
  add column if not exists evidencia_tipo text,
  add column if not exists evidencia_referencia text,
  add column if not exists registrado_por uuid,
  add column if not exists registrado_en timestamptz,
  add column if not exists datos_version integer not null default 1,
  add column if not exists evidencia_datos_version integer;

alter table public.mandatos_sepa
  drop constraint if exists mandatos_sepa_evidencia_tipo_check,
  add constraint mandatos_sepa_evidencia_tipo_check
    check (evidencia_tipo is null or evidencia_tipo in ('PAPEL_FIRMADO_ARCHIVADO', 'ELECTRONICO_CONSERVADO')),
  drop constraint if exists mandatos_sepa_evidencia_referencia_check,
  add constraint mandatos_sepa_evidencia_referencia_check
    check (evidencia_referencia is null or char_length(btrim(evidencia_referencia)) between 3 and 300);

comment on column public.mandatos_sepa.evidencia_referencia is
  'Dónde conserva el estudio el mandato firmado (carpeta, expediente, id de la firma). No es el archivo.';
comment on column public.mandatos_sepa.evidencia_datos_version is
  'Versión de los datos (datos_version) a la que se ligó la evidencia. Vigente solo si coincide con datos_version.';

-- Versión de los datos y ligadura de la evidencia (en la BD, no en la ruta: no depende de quién escriba).
create or replace function public.mandatos_sepa_ligar_evidencia()
returns trigger
language plpgsql
set search_path = ''
as $f$
declare
  v_datos_cambiados boolean;
  v_evidencia_nueva boolean;
begin
  if tg_op = 'INSERT' then
    new.datos_version := 1;
    new.evidencia_datos_version := case when new.evidencia_tipo is not null then 1 end;
    return new;
  end if;

  -- La evidencia registrada nunca se borra ni se vacía: si llega sin ella, se conserva la que había.
  if new.evidencia_tipo is null and old.evidencia_tipo is not null then
    new.evidencia_tipo := old.evidencia_tipo;
    new.evidencia_referencia := old.evidencia_referencia;
    new.registrado_por := old.registrado_por;
    new.registrado_en := old.registrado_en;
  end if;

  v_datos_cambiados := new.ref_mandato is distinct from old.ref_mandato
                    or new.fecha_firma is distinct from old.fecha_firma
                    or new.iban is distinct from old.iban;
  v_evidencia_nueva := new.evidencia_tipo is not null
                   and (new.evidencia_tipo, new.evidencia_referencia, new.registrado_en)
                       is distinct from (old.evidencia_tipo, old.evidencia_referencia, old.registrado_en);

  new.datos_version := old.datos_version + case when v_datos_cambiados then 1 else 0 end;
  -- Evidencia nueva en este mismo cambio = acredita la versión nueva; si no, sigue ligada a la antigua (obsoleta).
  new.evidencia_datos_version := case when v_evidencia_nueva then new.datos_version else old.evidencia_datos_version end;
  return new;
end;
$f$;
revoke all on function public.mandatos_sepa_ligar_evidencia() from public, anon, authenticated;

drop trigger if exists mandatos_sepa_ligar_evidencia on public.mandatos_sepa;
create trigger mandatos_sepa_ligar_evidencia before insert or update on public.mandatos_sepa
  for each row execute function public.mandatos_sepa_ligar_evidencia();

-- Supresión (RGPD): CONSERVAR. Es la prueba del mandato (versión de datos, evidencia, quién y cuándo) por si un cargo se
-- devuelve o se reclama; solo lleva el id de la ficha y los 4 últimos dígitos del IBAN, nunca el IBAN completo, y
-- `anonimizar_socio` no la toca. El plazo de retención y su purga son una decisión pendiente de la asesoría legal.
-- Historial append-only (sin IBAN). Sin FK a studios/socios a propósito: no debe bloquear su borrado; la purga de
-- un estudio tiene que vaciarlo (pendiente de añadir a la purga, ver PR).
create table if not exists public.mandatos_sepa_historial (
  id bigint generated always as identity primary key,
  mandato_id text not null,
  studio_id text not null,
  socio_id text not null,
  evento text not null check (evento in ('ALTA', 'DATOS_CAMBIADOS', 'EVIDENCIA_REGISTRADA', 'ESTADO_CAMBIADO', 'OTRO')),
  datos_version integer not null,
  ref_mandato text,
  fecha_firma date,
  iban_ultimos4 text,
  estado text,
  evidencia_tipo text,
  evidencia_referencia text,
  evidencia_datos_version integer,
  registrado_por uuid,
  registrado_en timestamptz,
  en timestamptz not null default now()
);
create index if not exists idx_mandatos_sepa_historial_mandato on public.mandatos_sepa_historial (studio_id, mandato_id, en);

alter table public.mandatos_sepa_historial enable row level security;
revoke all on table public.mandatos_sepa_historial from public, anon, authenticated;
grant select on table public.mandatos_sepa_historial to authenticated;
grant all on table public.mandatos_sepa_historial to service_role;
create policy mandatos_sepa_historial_lectura on public.mandatos_sepa_historial for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) = 'PROPIETARIO');
create policy exige_doble_factor on public.mandatos_sepa_historial as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

create or replace function public.mandatos_sepa_historial_inmutable()
returns trigger language plpgsql set search_path = '' as $f$
begin
  raise exception 'mandatos_sepa_historial: los registros son inmutables' using errcode = 'insufficient_privilege';
end;
$f$;
revoke all on function public.mandatos_sepa_historial_inmutable() from public, anon, authenticated;
create trigger mandatos_sepa_historial_inmutable before update or delete on public.mandatos_sepa_historial
  for each row execute function public.mandatos_sepa_historial_inmutable();

create or replace function public.mandatos_sepa_anotar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $f$
declare v_evento text;
begin
  if tg_op = 'INSERT' then v_evento := 'ALTA';
  elsif new.datos_version is distinct from old.datos_version then v_evento := 'DATOS_CAMBIADOS';
  elsif new.evidencia_datos_version is distinct from old.evidencia_datos_version
     or new.registrado_en is distinct from old.registrado_en then v_evento := 'EVIDENCIA_REGISTRADA';
  elsif new.estado is distinct from old.estado then v_evento := 'ESTADO_CAMBIADO';
  else return new; end if;
  insert into public.mandatos_sepa_historial
    (mandato_id, studio_id, socio_id, evento, datos_version, ref_mandato, fecha_firma, iban_ultimos4, estado,
     evidencia_tipo, evidencia_referencia, evidencia_datos_version, registrado_por, registrado_en)
  values (new.id, new.studio_id, new.socio_id, v_evento, new.datos_version, new.ref_mandato, new.fecha_firma,
     new.iban_ultimos4, new.estado, new.evidencia_tipo, new.evidencia_referencia, new.evidencia_datos_version,
     new.registrado_por, new.registrado_en);
  return new;
end;
$f$;
revoke all on function public.mandatos_sepa_anotar() from public, anon, authenticated;
drop trigger if exists mandatos_sepa_anotar on public.mandatos_sepa;
create trigger mandatos_sepa_anotar after insert or update on public.mandatos_sepa
  for each row execute function public.mandatos_sepa_anotar();
