-- Esquema MÍNIMO que imita Supabase (no es el esquema real). Datos ficticios.
do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$;
grant usage on schema public to anon, authenticated, service_role;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
create table auth.mfa_factors (user_id uuid, status text);
grant select on auth.mfa_factors to authenticated, service_role;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;
create table public.studios (id text primary key, nombre text);
create table public.perfiles (uid uuid primary key, studio_id text, rol text);
grant select on public.perfiles to authenticated, service_role;
create function public.current_studio_id() returns text language sql stable security definer set search_path='' as $$ select studio_id from public.perfiles where uid = auth.uid() $$;
create function public.current_rol() returns text language sql stable security definer set search_path='' as $$ select rol from public.perfiles where uid = auth.uid() $$;
grant execute on function public.current_studio_id(), public.current_rol() to authenticated, service_role;
create table public.socios (id text primary key, studio_id text not null references public.studios(id), nombre text, fecha_nacimiento date, campos_extra jsonb not null default '{}'::jsonb);
create table public.tipos_clase (id text primary key); create table public.instructores (id text primary key);
create table public.sesiones (id text primary key, tipo_clase_id text); create table public.valoraciones (id text primary key, studio_id text, socio_id text, instructor_id text, sesion_id text, creado_en timestamptz, puntuacion int, comentario text);
create table public.valoraciones_iniciales_salud (id text primary key, studio_id text not null references public.studios(id), socio_id text, dato text);
create table public.respuestas_cuestionario_salud (id text primary key, studio_id text not null references public.studios(id), socio_id text, dato text);
create table public.condiciones_salud (id text primary key, studio_id text not null references public.studios(id), socio_id text, dato text);
create table public.notas_progreso (id text primary key, studio_id text not null references public.studios(id), socio_id text, dato text);
create table public.consentimientos_salud_eventos (id text primary key, studio_id text not null references public.studios(id), socio_id text, tipo text not null check (tipo in ('OTORGADO','REVOCADO')));
do $$ declare t text; begin
 foreach t in array array['socios','valoraciones_iniciales_salud','respuestas_cuestionario_salud','condiciones_salud','notas_progreso','consentimientos_salud_eventos'] loop
  execute format('grant select,insert,update,delete on public.%I to authenticated, service_role', t);
  execute format('alter table public.%I enable row level security', t);
  execute format('create policy propio on public.%I for all to authenticated using (studio_id = (select public.current_studio_id())) with check (studio_id = (select public.current_studio_id()))', t);
 end loop; end $$;
grant select on public.studios to authenticated, service_role;
create table public.mandatos_sepa (id text primary key, studio_id text, socio_id text, estado text default 'VIGENTE', ref_mandato text, fecha_firma date, iban text, iban_ultimos4 text);
