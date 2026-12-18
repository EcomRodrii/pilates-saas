-- ROOM 58: ciclo de vida REAL de una remesa SEPA y conciliación con ficheros del banco.
-- Antes, «Enviado al banco» se afirmaba al preparar el fichero. Ahora cada paso tiene su evidencia y su origen:
--   GENERADA (sistema) → DESCARGADA (el navegador del estudio inició la descarga) → ENVIADA (REGISTRO MANUAL del estudio:
--   no es una confirmación del banco) → ACEPTADA / PROCESADA / RECHAZADA (solo desde un fichero del banco importado).
-- Escritura solo por service_role (API); lectura para quien mueve dinero del estudio. Eventos y líneas del banco: append-only.
-- RETENCIÓN: son datos OPERATIVOS del estudio (derivan de sus recibos), no la evidencia contractual del acuerdo de encargo
-- (esa vive aparte, en dpa_*). Por eso las FK son ON DELETE CASCADE: al eliminar un estudio se van con él. Mientras el estudio
-- exista son inmutables: el trigger solo deja borrar una fila cuando su estudio YA no existe (el borrado en cascada).

create table if not exists public.remesas_sepa (
  id text primary key,
  studio_id text not null references public.studios(id) on delete cascade,
  mensaje_id text not null,
  estado text not null check (estado in ('GENERADA','DESCARGADA','ENVIADA','ACEPTADA','PROCESADA','RECHAZADA')),
  n_recibos integer not null check (n_recibos > 0),
  total_centimos bigint not null check (total_centimos >= 0),
  fecha_cargo date,
  xml_sha256 text check (xml_sha256 is null or xml_sha256 ~ '^[0-9a-f]{64}$'),
  creada_en timestamptz not null default now(),
  creada_por uuid
);
create index if not exists idx_remesas_sepa_estudio on public.remesas_sepa (studio_id, creada_en desc);

create table if not exists public.remesas_sepa_recibos (
  remesa_id text not null references public.remesas_sepa(id) on delete cascade,
  recibo_id text not null,
  studio_id text not null references public.studios(id) on delete cascade,
  end_to_end_id text not null,
  importe_centimos bigint not null check (importe_centimos >= 0),
  primary key (remesa_id, recibo_id)
);
create index if not exists idx_remesas_sepa_recibos_e2e on public.remesas_sepa_recibos (studio_id, end_to_end_id);

create table if not exists public.remesas_sepa_eventos (
  id bigint generated always as identity primary key,
  remesa_id text not null references public.remesas_sepa(id) on delete cascade,
  studio_id text not null references public.studios(id) on delete cascade,
  estado text not null check (estado in ('GENERADA','DESCARGADA','ENVIADA','ACEPTADA','PROCESADA','RECHAZADA')),
  origen text not null check (origen in ('sistema','registro_manual','fichero_banco')),
  registrado_por uuid,
  fichero_sha256 text,
  detalle jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now()
);
create index if not exists idx_remesas_sepa_eventos on public.remesas_sepa_eventos (remesa_id, creado_en);

-- Ficheros del banco ya importados (huella única por estudio: importar dos veces el mismo no hace nada)
create table if not exists public.banco_importaciones (
  id text primary key,
  studio_id text not null references public.studios(id) on delete cascade,
  tipo text not null check (tipo in ('pain.002','camt.054')),
  fichero_sha256 text not null check (fichero_sha256 ~ '^[0-9a-f]{64}$'),
  n_lineas integer not null default 0,
  n_aplicadas integer not null default 0,
  importada_en timestamptz not null default now(),
  importada_por uuid,
  unique (studio_id, fichero_sha256)
);

-- Una fila por hecho del banco ya aplicado (idempotencia entre ficheros que se solapan)
create table if not exists public.banco_lineas (
  studio_id text not null references public.studios(id) on delete cascade,
  clave text not null,
  importacion_id text not null,  -- sin FK a propósito: las líneas se aplican antes de cerrar la importación (si se corta, se reintenta sin duplicar)
  tipo text not null,
  end_to_end_id text,
  recibo_id text,
  remesa_id text,
  resultado text not null,
  motivo text,
  importe_centimos bigint,
  fecha_banco date,
  creada_en timestamptz not null default now(),
  primary key (studio_id, clave)
);

alter table public.remesas_sepa enable row level security;
alter table public.remesas_sepa_recibos enable row level security;
alter table public.remesas_sepa_eventos enable row level security;
alter table public.banco_importaciones enable row level security;
alter table public.banco_lineas enable row level security;
revoke all on table public.remesas_sepa, public.remesas_sepa_recibos, public.remesas_sepa_eventos, public.banco_importaciones, public.banco_lineas from public, anon, authenticated;
grant select on table public.remesas_sepa, public.remesas_sepa_recibos, public.remesas_sepa_eventos, public.banco_importaciones, public.banco_lineas to authenticated;
grant all on table public.remesas_sepa, public.remesas_sepa_recibos, public.remesas_sepa_eventos, public.banco_importaciones, public.banco_lineas to service_role;

create policy remesas_sepa_lectura on public.remesas_sepa for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) in ('PROPIETARIO','RECEPCION'));
create policy remesas_sepa_recibos_lectura on public.remesas_sepa_recibos for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) in ('PROPIETARIO','RECEPCION'));
create policy remesas_sepa_eventos_lectura on public.remesas_sepa_eventos for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) in ('PROPIETARIO','RECEPCION'));
create policy banco_importaciones_lectura on public.banco_importaciones for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) in ('PROPIETARIO','RECEPCION'));
create policy banco_lineas_lectura on public.banco_lineas for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) in ('PROPIETARIO','RECEPCION'));
do $p$
declare t text;
begin
  foreach t in array array['remesas_sepa','remesas_sepa_recibos','remesas_sepa_eventos','banco_importaciones','banco_lineas'] loop
    execute format('create policy exige_doble_factor on public.%I as restrictive for all to authenticated using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()))', t);
  end loop;
end $p$;

create or replace function public.remesas_sepa_registro_inmutable()
returns trigger language plpgsql set search_path = '' as $f$
begin
  -- Único borrado permitido: el de la cascada al eliminar el estudio (su fila ya no existe).
  if tg_op = 'DELETE' and not exists (select 1 from public.studios where id = old.studio_id) then return old; end if;
  raise exception 'remesas_sepa: el registro es inmutable (solo se añaden eventos)' using errcode = 'insufficient_privilege';
end;
$f$;
create trigger remesas_sepa_eventos_inmutable before update or delete on public.remesas_sepa_eventos
  for each row execute function public.remesas_sepa_registro_inmutable();
create trigger remesas_sepa_recibos_inmutable before update or delete on public.remesas_sepa_recibos
  for each row execute function public.remesas_sepa_registro_inmutable();
-- Las líneas del banco son inmutables salvo UNA transición: PENDIENTE_APLICAR (la intención, escrita ANTES de tocar el
-- recibo) → su resultado final. Así datos y evidencia no quedan en operaciones sueltas sin rastro: si se corta a medias,
-- la línea pendiente lo dice y el reintento la completa. Nunca se borran.
create or replace function public.banco_lineas_solo_cierre()
returns trigger language plpgsql set search_path = '' as $f$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.studios where id = old.studio_id) then return old; end if;
    raise exception 'banco_lineas: las líneas no se borran' using errcode = 'insufficient_privilege';
  end if;
  if old.resultado <> 'PENDIENTE_APLICAR' or new.resultado = 'PENDIENTE_APLICAR'
     or new.studio_id <> old.studio_id or new.clave <> old.clave or new.importacion_id <> old.importacion_id
     or new.recibo_id is distinct from old.recibo_id or new.end_to_end_id is distinct from old.end_to_end_id then
    raise exception 'banco_lineas: solo se puede cerrar una línea pendiente' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$f$;
create trigger banco_lineas_solo_cierre before update or delete on public.banco_lineas
  for each row execute function public.banco_lineas_solo_cierre();
