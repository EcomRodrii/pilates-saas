-- Objetivos personales de la alumna: son de su CUENTA, no de un estudio (Tentare Alumna, fase 1).
-- Hasta 3 (el `hueco` los limita sin carreras). Ningún estudio los lee: solo el servidor.
-- Se van con la cuenta (cascade).
create table if not exists public.objetivos_personales (
  id           bigint generated always as identity primary key,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  hueco        smallint not null check (hueco between 1 and 3),
  periodo      text not null check (periodo in ('semana','mes')),
  meta         smallint not null check (meta between 1 and 31),
  pausado_en   timestamptz,
  creado_en    timestamptz not null default now(),
  -- Quitar no borra: un objetivo que cumplió sigue contando en su trayectoria.
  quitado_en   timestamptz
);
create unique index if not exists objetivos_personales_hueco_vivo
  on public.objetivos_personales (auth_user_id, hueco) where quitado_en is null;
create index if not exists idx_objetivos_personales_cuenta on public.objetivos_personales (auth_user_id);

alter table public.objetivos_personales enable row level security;
revoke all on table public.objetivos_personales from public, anon, authenticated;
grant select, insert, update, delete on table public.objetivos_personales to service_role;
create policy exige_doble_factor on public.objetivos_personales as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
