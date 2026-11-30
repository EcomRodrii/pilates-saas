-- Los avisos por correo del margen del plan gratis (lib/billing/aviso-margen-gratis.ts): «has pasado del
-- límite» y «tu panel se cierra el …». Esta tabla es la memoria de lo ya enviado, con compare-and-set: la
-- fila se reclama ANTES de enviar, así que dos pasadas a la vez no mandan dos correos.
--
-- Uno por dueña, fecha de cierre y tipo: sus estudios gratis comparten margen, y un margen nuevo (otra
-- fecha) vuelve a avisar. NO cambia quién se cierra ni cuándo: solo apunta que se avisó. Aditiva.
create table if not exists public.avisos_margen_gratis (
  owner_auth_user_id uuid not null,
  cierra_el date not null,
  tipo text not null check (tipo in ('inicio', 'ultimo')),
  -- El estudio desde el que se avisó; se va con él.
  studio_id text not null references public.studios(id) on delete cascade,
  avisado_en timestamptz not null default now(),
  primary key (owner_auth_user_id, cierra_el, tipo)
);

create index if not exists avisos_margen_gratis_studio_id_idx on public.avisos_margen_gratis (studio_id);

alter table public.avisos_margen_gratis enable row level security;
-- Solo el servidor (cron, service-role) la lee y la escribe; sin política para authenticated/anon.
revoke all on public.avisos_margen_gratis from public, anon, authenticated;
grant select, insert, delete on public.avisos_margen_gratis to service_role;

-- Toda tabla con RLS lleva la política restrictiva del segundo paso (ver 20261003102845):
-- supabase/tests/rls-doble-factor.test.ts falla sin ella.
create policy exige_doble_factor on public.avisos_margen_gratis as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
