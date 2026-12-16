-- Inicio general de la app: publicaciones que el estudio saca fuera y estudios que una cuenta sigue.
-- Todo aditivo. Nada de lo publicado antes sale fuera (nace en false).

-- 1. «Que se vea fuera». La escribe SOLO el servidor: `authenticated` no tiene INSERT en la tabla
--    y su UPDATE es por columnas (migr 20261006014416), donde esta no está.
alter table public.posts_comunidad
  add column if not exists visible_fuera boolean not null default false;

-- Una publicación dirigida a un segmento nunca sale: si le cambian la audiencia, deja de verse fuera.
create or replace function public.posts_comunidad_fuera_solo_para_todas()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.visible_fuera := new.visible_fuera and new.audiencia = 'TODAS';
  return new;
end $$;

create or replace trigger trg_posts_comunidad_fuera_solo_para_todas
  before insert or update on public.posts_comunidad
  for each row execute function public.posts_comunidad_fuera_solo_para_todas();

create index if not exists posts_comunidad_fuera_idx
  on public.posts_comunidad (studio_id, creado_en desc) where visible_fuera;

-- 2. A quién sigue cada cuenta. Seguir no crea ficha ni le da nada al estudio.
--    Sin ningún permiso para el navegador: lee y escribe el servidor.
create table if not exists public.estudios_seguidos (
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  studio_id text not null references public.studios (id) on delete cascade,
  creado_en timestamptz not null default now(),
  primary key (auth_user_id, studio_id)
);
create index if not exists estudios_seguidos_studio_idx on public.estudios_seguidos (studio_id);

alter table public.estudios_seguidos enable row level security;
revoke all on table public.estudios_seguidos from public, anon, authenticated;
grant select, insert, update, delete on table public.estudios_seguidos to service_role;

create policy exige_doble_factor on public.estudios_seguidos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
