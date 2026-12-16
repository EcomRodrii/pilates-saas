-- TENTARE — firma de acuerdos al reservar, activable por estudio (15-dic-2026).
--
-- El estudio decide: si pide firma, con qué texto, y si la alumna firma en CADA reserva o UNA sola
-- vez (hasta que el estudio cambie el texto). APAGADO por defecto: encenderlo cambia lo que ve la alumna.
--
-- Prueba de la firma, en el servidor (como `aceptaciones_contrato_eventos`): fecha del servidor
-- (`now()`), huella HMAC de la IP (nunca la IP), user-agent recortado, versión exacta del texto
-- (hash + copia en `acuerdos_firma_versiones`) y el trazo en vectorial (sin imagen ni almacenamiento
-- de archivos). Solo se añade: `authenticated` solo lee, y la escritura es del servicio.
--
-- ⚠️ `authenticated` no tiene UPDATE de tabla sobre `studios`, solo por columnas (migr 20260910171150):
-- sin el grant de abajo el ajuste no se guardaría. El hash NO se concede: lo fija el trigger.

alter table public.studios
  add column if not exists firma_acuerdos_activa boolean not null default false,
  add column if not exists firma_acuerdos_modo text not null default 'una_vez',
  add column if not exists firma_acuerdos_texto text,
  add column if not exists firma_acuerdos_hash text;

alter table public.studios
  drop constraint if exists studios_firma_acuerdos_modo_check,
  add constraint studios_firma_acuerdos_modo_check check (firma_acuerdos_modo in ('cada_vez', 'una_vez')),
  drop constraint if exists studios_firma_acuerdos_texto_check,
  add constraint studios_firma_acuerdos_texto_check check (firma_acuerdos_texto is null or char_length(firma_acuerdos_texto) <= 20000),
  -- No se puede pedir firma sin texto que firmar.
  drop constraint if exists studios_firma_acuerdos_con_texto_check,
  add constraint studios_firma_acuerdos_con_texto_check check (not firma_acuerdos_activa or btrim(coalesce(firma_acuerdos_texto, '')) <> '');

comment on column public.studios.firma_acuerdos_activa is
  'Si true, la alumna firma el texto de acuerdos antes de reservar. Apagado por defecto.';
comment on column public.studios.firma_acuerdos_modo is
  '«cada_vez»: firma en cada reserva. «una_vez»: firma una vez y no vuelve a firmar hasta que cambie el texto.';
comment on column public.studios.firma_acuerdos_hash is
  'SHA-256 del texto vigente. Lo fija el trigger al guardar el texto; no se escribe a mano.';

-- Cada versión del texto que ha estado vigente: la prueba de QUÉ firmó cada alumna.
create table if not exists public.acuerdos_firma_versiones (
  studio_id text not null references public.studios(id) on delete cascade,
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  texto text not null check (btrim(texto) <> '' and char_length(texto) <= 20000),
  creada_en timestamptz not null default now(),
  primary key (studio_id, hash)
);

alter table public.acuerdos_firma_versiones enable row level security;
revoke all on table public.acuerdos_firma_versiones from anon;
revoke all on table public.acuerdos_firma_versiones from authenticated;
grant select on table public.acuerdos_firma_versiones to authenticated;
grant all on table public.acuerdos_firma_versiones to service_role;

drop policy if exists acuerdos_firma_versiones_lectura on public.acuerdos_firma_versiones;
create policy acuerdos_firma_versiones_lectura on public.acuerdos_firma_versiones
  for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) = 'PROPIETARIO');

-- El hash y la copia del texto los fija el servidor al guardar el texto: el navegador no puede
-- afirmar una versión que no existe. SECURITY DEFINER porque `authenticated` no escribe en la tabla.
create or replace function public.studios_firma_acuerdos_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if btrim(coalesce(new.firma_acuerdos_texto, '')) = '' then
    new.firma_acuerdos_hash := null;
  else
    new.firma_acuerdos_hash := encode(sha256(convert_to(new.firma_acuerdos_texto, 'UTF8')), 'hex');
  end if;
  return new;
end;
$function$;

-- La copia va en un AFTER: en un INSERT de `studios`, la FK necesita que la fila del estudio ya exista.
create or replace function public.studios_firma_acuerdos_copia()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.firma_acuerdos_hash is not null then
    insert into public.acuerdos_firma_versiones (studio_id, hash, texto)
    values (new.id, new.firma_acuerdos_hash, new.firma_acuerdos_texto)
    on conflict (studio_id, hash) do nothing;
  end if;
  return null;
end;
$function$;

revoke all on function public.studios_firma_acuerdos_copia() from public, anon, authenticated;

drop trigger if exists studios_firma_acuerdos_copia on public.studios;
create trigger studios_firma_acuerdos_copia
  after insert or update of firma_acuerdos_texto on public.studios
  for each row execute function public.studios_firma_acuerdos_copia();

revoke all on function public.studios_firma_acuerdos_version() from public, anon, authenticated;

drop trigger if exists studios_firma_acuerdos_version on public.studios;
create trigger studios_firma_acuerdos_version
  before insert or update of firma_acuerdos_texto on public.studios
  for each row execute function public.studios_firma_acuerdos_version();

grant update (firma_acuerdos_activa, firma_acuerdos_modo, firma_acuerdos_texto) on public.studios to authenticated;

-- Las firmas. Una fila por firma; no se editan (solo lee el propietario, escribe el servicio).
create table if not exists public.firmas_acuerdos (
  id uuid primary key default gen_random_uuid(),
  studio_id text not null references public.studios(id) on delete cascade,
  socio_id text not null references public.socios(id) on delete cascade,
  texto_hash text not null,
  -- Solo en «cada_vez»: la sesión (clase) para la que se firma.
  sesion_id text,
  -- El trazo: lista de trazos, cada uno una lista de puntos [x, y] normalizados 0..1000.
  trazo jsonb not null check (jsonb_typeof(trazo) = 'array' and octet_length(trazo::text) <= 60000),
  firmado_en timestamptz not null default now(),
  ip_hmac text check (ip_hmac is null or ip_hmac ~ '^[0-9a-f]{64}$'),
  user_agent text check (user_agent is null or char_length(user_agent) <= 256),
  constraint firmas_acuerdos_texto_fk
    foreign key (studio_id, texto_hash) references public.acuerdos_firma_versiones (studio_id, hash)
);

create index if not exists idx_firmas_acuerdos_socio
  on public.firmas_acuerdos (studio_id, socio_id, firmado_en desc);

alter table public.firmas_acuerdos enable row level security;
revoke all on table public.firmas_acuerdos from anon;
revoke all on table public.firmas_acuerdos from authenticated;
grant select on table public.firmas_acuerdos to authenticated;
grant all on table public.firmas_acuerdos to service_role;

drop policy if exists firmas_acuerdos_lectura on public.firmas_acuerdos;
create policy firmas_acuerdos_lectura on public.firmas_acuerdos
  for select to authenticated
  using (studio_id = (select current_studio_id()) and (select current_rol()) = 'PROPIETARIO');

-- Para las FKs (cascade de la socia y versión del texto).
create index if not exists idx_firmas_acuerdos_socio_id on public.firmas_acuerdos (socio_id);
create index if not exists idx_firmas_acuerdos_version on public.firmas_acuerdos (studio_id, texto_hash);

-- Como toda tabla con RLS: sin el segundo paso de la verificación, nada.
drop policy if exists exige_doble_factor on public.acuerdos_firma_versiones;
create policy exige_doble_factor on public.acuerdos_firma_versiones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
drop policy if exists exige_doble_factor on public.firmas_acuerdos;
create policy exige_doble_factor on public.firmas_acuerdos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
