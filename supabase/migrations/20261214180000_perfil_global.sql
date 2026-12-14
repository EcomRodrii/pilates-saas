-- Identidad global de la alumna: color de nombre y marco, y si sus estudios pueden verlos.
-- El nivel NO se guarda: sale de sus asistencias. Nace OCULTO (nada personal se comparte sin un toque).
-- Solo servidor. Se va con la cuenta.
create table if not exists public.perfil_global (
  auth_user_id     uuid primary key references auth.users(id) on delete cascade,
  color            text,
  marco            text,
  titulo           text,
  visible_estudios boolean not null default false,
  actualizado_en   timestamptz not null default now()
);
alter table public.perfil_global enable row level security;
revoke all on table public.perfil_global from public, anon, authenticated;
grant select, insert, update, delete on table public.perfil_global to service_role;
create policy exige_doble_factor on public.perfil_global as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
