-- Clases online (On Demand). Aditiva: tablas y columnas nuevas; ningún dato se cambia ni se borra.
--
-- Apagado de serie en cada estudio (`studios.ondemand_activo`). La alumna no tiene política en ninguna de estas
-- tablas: todo lo que ve lo entrega el servidor tras comprobar su acceso (`lib/ondemand/acceso.ts`).

alter table public.studios
  add column if not exists ondemand_activo boolean not null default false,
  add column if not exists directo_minutos_antes integer not null default 10
    check (directo_minutos_antes between 0 and 120);

-- Colecciones (en cualquier orden) y programas (en orden). El acceso se decide aquí y lo heredan sus vídeos.
create table public.ondemand_colecciones (
  id text primary key default (gen_random_uuid())::text,
  studio_id text not null references public.studios(id) on delete cascade,
  tipo text not null default 'COLECCION' check (tipo in ('COLECCION', 'PROGRAMA')),
  titulo text not null check (char_length(titulo) between 1 and 120),
  descripcion text check (char_length(descripcion) <= 2000),
  portada_url text,
  orden integer not null default 0,
  publicada boolean not null default false,
  destacada boolean not null default false,
  acceso text not null default 'CUOTA' check (acceso in ('TODAS', 'CUOTA', 'PLANES', 'PERSONAS')),
  plan_ids text[] not null default '{}',
  creado_en timestamptz not null default now(),
  unique (id, studio_id)
);
create index idx_ondemand_colecciones_studio on public.ondemand_colecciones (studio_id);

alter table public.videos_on_demand
  add column if not exists coleccion_id text,
  add column if not exists youtube_id text check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  add column if not exists orden integer not null default 0,
  add column if not exists zonas text[] not null default '{}',
  add column if not exists material text,
  add column if not exists portada_url text;
-- Con el estudio dentro de la clave: un vídeo no puede colgar de la colección de otro estudio.
alter table public.videos_on_demand
  add constraint videos_on_demand_coleccion_fk foreign key (coleccion_id, studio_id)
  references public.ondemand_colecciones (id, studio_id) on delete set null (coleccion_id);
create index idx_videos_on_demand_coleccion on public.videos_on_demand (coleccion_id);

-- Personas autorizadas a mano en una colección con acceso 'PERSONAS'.
create table public.ondemand_autorizadas (
  coleccion_id text not null,
  studio_id text not null,
  socio_id text not null references public.socios(id) on delete cascade,
  creado_en timestamptz not null default now(),
  primary key (coleccion_id, socio_id),
  foreign key (coleccion_id, studio_id) references public.ondemand_colecciones (id, studio_id) on delete cascade
);
create index idx_ondemand_autorizadas_socio on public.ondemand_autorizadas (socio_id);

-- «Seguir viendo», lo visto y los favoritos. Es de la alumna: el equipo del estudio no lo lee.
create table public.ondemand_progreso (
  socio_id text not null references public.socios(id) on delete cascade,
  video_id text not null references public.videos_on_demand(id) on delete cascade,
  studio_id text not null references public.studios(id) on delete cascade,
  segundos integer not null default 0 check (segundos >= 0),
  visto boolean not null default false,
  favorito boolean not null default false,
  actualizado_en timestamptz not null default now(),
  primary key (socio_id, video_id)
);
create index idx_ondemand_progreso_video on public.ondemand_progreso (video_id);
create index idx_ondemand_progreso_studio on public.ondemand_progreso (studio_id);

-- El enlace de una clase en directo va aparte de `sesiones` para que ninguna lectura de la agenda lo arrastre.
create table public.ondemand_directos (
  sesion_id text primary key references public.sesiones(id) on delete cascade,
  studio_id text not null references public.studios(id) on delete cascade,
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  creado_en timestamptz not null default now()
);
create index idx_ondemand_directos_studio on public.ondemand_directos (studio_id);

alter table public.ondemand_colecciones enable row level security;
alter table public.ondemand_autorizadas enable row level security;
alter table public.ondemand_progreso enable row level security;
alter table public.ondemand_directos enable row level security;

revoke all on table public.ondemand_colecciones, public.ondemand_autorizadas, public.ondemand_progreso, public.ondemand_directos
  from anon, authenticated;
grant select, insert, update, delete on table public.ondemand_colecciones, public.ondemand_autorizadas, public.ondemand_directos
  to authenticated;
grant select, insert, update, delete on table public.ondemand_colecciones, public.ondemand_autorizadas, public.ondemand_progreso, public.ondemand_directos
  to service_role;

create policy gestion_ondemand_colecciones on public.ondemand_colecciones for all to authenticated
  using (studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER'))
  with check (studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER'));
create policy gestion_ondemand_autorizadas on public.ondemand_autorizadas for all to authenticated
  using (studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER'))
  with check (
    studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER')
    and exists (select 1 from public.socios s where s.id = socio_id and s.studio_id = ondemand_autorizadas.studio_id)
  );
create policy gestion_ondemand_directos on public.ondemand_directos for all to authenticated
  using (studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER', 'RECEPCION'))
  with check (
    studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER', 'RECEPCION')
    and exists (select 1 from public.sesiones x where x.id = sesion_id and x.studio_id = ondemand_directos.studio_id)
  );

-- Los vídeos pasan a gestionarlos solo propietaria y gerencia (antes, todo el personal salvo instructoras).
alter policy admin_videos_on_demand on public.videos_on_demand
  using (studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER'))
  with check (studio_id = (select public.current_studio_id()) and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER'));

create policy exige_doble_factor on public.ondemand_colecciones as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.ondemand_autorizadas as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.ondemand_progreso as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.ondemand_directos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
