-- ROOM 58 (18-dic-2026): soporte de prueba del acuerdo de encargo (art. 28 RGPD) estudio–Tentare.
-- SOLO ESTRUCTURA: no se publica ninguna versión ni hay pantalla de aceptación. Una versión solo puede
-- insertarse (service_role) cuando el texto esté completo y revisado por asesoría de privacidad; mientras no
-- exista ninguna, no hay nada que aceptar. Distinto de `acuerdos_firma_versiones` (estudio–clienta).
--   · dpa_versiones: cada texto vigente, inmutable (hash SHA-256 + copia) y subencargados congelados. Texto genérico:
--     NO puede contener datos de ningún estudio (esos van en dpa_aceptaciones.estudio_identidad).
--   · dpa_aceptaciones: append-only. Quién (usuario, nombre, cargo declarados), por qué estudio, cuándo
--     (now() del servidor), qué versión exacta (hash), huella de IP y user-agent. Ni UPDATE ni DELETE.

create table if not exists public.dpa_versiones (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  version text not null unique check (btrim(version) <> ''),
  texto text not null check (btrim(texto) <> ''),
  subencargados jsonb not null,           -- lista congelada, la misma para todos: proveedor, finalidad, ubicación, garantía
  publicada_en timestamptz not null default now()
);

create table if not exists public.dpa_aceptaciones (
  id text primary key,
  studio_id text not null references public.studios(id),
  version_hash text not null references public.dpa_versiones(hash),
  firmante_user_id uuid not null,
  firmante_nombre text not null check (btrim(firmante_nombre) <> ''),
  firmante_cargo text not null check (btrim(firmante_cargo) <> ''),
  -- Datos legales de ESTE estudio (razón social, NIF, domicilio, representante): solo aquí, nunca en la versión.
  estudio_identidad jsonb not null,
  aceptada_en timestamptz not null default now(),
  ip_huella text,
  user_agent text
);
create unique index if not exists uq_dpa_aceptacion_estudio_version on public.dpa_aceptaciones (studio_id, version_hash);

alter table public.dpa_versiones enable row level security;
alter table public.dpa_aceptaciones enable row level security;
revoke all on table public.dpa_versiones, public.dpa_aceptaciones from public, anon, authenticated;
grant select on table public.dpa_versiones to authenticated;
grant select on table public.dpa_aceptaciones to authenticated;
grant all on table public.dpa_versiones, public.dpa_aceptaciones to service_role;

-- Lectura mínima: la versión (texto genérico, SIN datos de ningún estudio) solo la lee la propietaria de un
-- estudio; su aceptación (con los datos legales de SU estudio) solo la propietaria de ese estudio.
create policy dpa_versiones_lectura on public.dpa_versiones for select to authenticated
  using ((select current_rol()) = 'PROPIETARIO');
create policy dpa_aceptaciones_lectura on public.dpa_aceptaciones for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) = 'PROPIETARIO');
-- Verificación en dos pasos exigida igual que en el resto de tablas (migr 20261003102845).
create policy exige_doble_factor on public.dpa_versiones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.dpa_aceptaciones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

create or replace function public.dpa_inmutable()
returns trigger language plpgsql set search_path = '' as $f$
begin
  raise exception 'dpa: los registros son inmutables' using errcode = 'insufficient_privilege';
end;
$f$;
create trigger dpa_versiones_inmutable before update or delete on public.dpa_versiones
  for each row execute function public.dpa_inmutable();
create trigger dpa_aceptaciones_inmutable before update or delete on public.dpa_aceptaciones
  for each row execute function public.dpa_inmutable();
