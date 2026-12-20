-- TENTARE — plantillas de acuerdos por estudio (fase 1, 19-dic-2026).
--
-- Hasta ahora un estudio tenía UN texto de acuerdos (`studios.firma_acuerdos_*`). Aquí se añade el motor
-- para tener VARIOS documentos, cada uno con su ámbito (todas las clases o tipos de clase concretos),
-- obligatorio u opcional (el opcional nunca bloquea) y su modo («una_vez» / «cada_vez»).
--
-- ADITIVA y sin cambio de comportamiento: la tabla nace vacía y el texto único actual sigue funcionando
-- tal cual (en el código es el documento «Acuerdos del estudio», `plantilla_id` null). No se migra ni se
-- toca ningún dato existente. Las firmas ya hechas siguen siendo válidas.
--
-- Las versiones se guardan en `acuerdos_firma_versiones` (la misma tabla de siempre, por hash): lo firmado
-- con una versión anterior se conserva exacto aunque la plantilla cambie. Solo escribe el servicio; el
-- panel de gestión llega en la fase 2.

-- Como el resto de migraciones: si la tabla está ocupada, falla pronto en vez de dejar escrituras en cola.
set lock_timeout = '5s';

create table if not exists public.plantillas_acuerdos (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null references public.studios(id) on delete cascade,
  nombre text not null check (btrim(nombre) <> '' and char_length(nombre) <= 80),
  texto text not null check (btrim(texto) <> '' and char_length(texto) <= 20000),
  -- SHA-256 del texto vigente: lo fija el trigger, no se escribe a mano.
  hash text check (hash is null or hash ~ '^[0-9a-f]{64}$'),
  -- null = todas las clases; si no, los `tipos_clase.id` a los que se aplica.
  tipos_clase_ids text[] check (tipos_clase_ids is null or (cardinality(tipos_clase_ids) between 1 and 200)),
  obligatoria boolean not null default true,
  modo text not null default 'una_vez' check (modo in ('cada_vez', 'una_vez')),
  activa boolean not null default true,
  orden integer not null default 0,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  -- Para la FK compuesta de las firmas: una firma solo puede apuntar a una plantilla de SU estudio.
  constraint plantillas_acuerdos_estudio_id_uk unique (studio_id, id)
);

create index if not exists idx_plantillas_acuerdos_estudio on public.plantillas_acuerdos (studio_id, activa, orden);

alter table public.plantillas_acuerdos enable row level security;
revoke all on table public.plantillas_acuerdos from anon;
revoke all on table public.plantillas_acuerdos from authenticated;
grant select on table public.plantillas_acuerdos to authenticated;
grant all on table public.plantillas_acuerdos to service_role;

drop policy if exists plantillas_acuerdos_lectura on public.plantillas_acuerdos;
create policy plantillas_acuerdos_lectura on public.plantillas_acuerdos
  for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) = 'PROPIETARIO');

drop policy if exists exige_doble_factor on public.plantillas_acuerdos;
create policy exige_doble_factor on public.plantillas_acuerdos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

-- Hash y fecha, en el servidor. Se recalcula en TODA escritura: el hash nunca puede quedar desfasado del texto.
create or replace function public.plantillas_acuerdos_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  new.hash := encode(sha256(convert_to(new.texto, 'UTF8')), 'hex');
  new.actualizada_en := now();
  return new;
end;
$function$;
revoke all on function public.plantillas_acuerdos_version() from public, anon, authenticated;

drop trigger if exists plantillas_acuerdos_version on public.plantillas_acuerdos;
create trigger plantillas_acuerdos_version
  before insert or update on public.plantillas_acuerdos
  for each row execute function public.plantillas_acuerdos_version();

-- La copia de cada versión se guarda tras fijar el hash (AFTER); las versiones antiguas no se borran nunca.
create or replace function public.plantillas_acuerdos_copia()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.acuerdos_firma_versiones (studio_id, hash, texto)
  values (new.studio_id, new.hash, new.texto)
  on conflict (studio_id, hash) do nothing;
  return null;
end;
$function$;
revoke all on function public.plantillas_acuerdos_copia() from public, anon, authenticated;

drop trigger if exists plantillas_acuerdos_copia on public.plantillas_acuerdos;
create trigger plantillas_acuerdos_copia
  after insert or update of texto, hash on public.plantillas_acuerdos
  for each row execute function public.plantillas_acuerdos_copia();

-- Qué plantilla firmó cada firma. null = el texto único histórico del estudio (todas las firmas de hoy).
-- Sin ON DELETE: una plantilla con firmas no se borra (se desactiva), porque son la prueba.
alter table public.firmas_acuerdos
  add column if not exists plantilla_id uuid;

-- FK compuesta (como la de la versión del texto): con `plantilla_id` null no se comprueba, y con valor exige
-- que la plantilla sea del mismo estudio.
alter table public.firmas_acuerdos
  drop constraint if exists firmas_acuerdos_plantilla_fk,
  add constraint firmas_acuerdos_plantilla_fk
    foreign key (studio_id, plantilla_id) references public.plantillas_acuerdos (studio_id, id);

create index if not exists idx_firmas_acuerdos_plantilla on public.firmas_acuerdos (plantilla_id);

comment on table public.plantillas_acuerdos is
  'Documentos que la alumna firma antes de reservar, por estudio: ámbito por tipo de clase, obligatorio u opcional.';
comment on column public.firmas_acuerdos.plantilla_id is
  'Plantilla firmada; null = el texto único histórico del estudio (studios.firma_acuerdos_*).';
