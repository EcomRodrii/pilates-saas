-- Antes de cerrar una cuenta vinculada del plan gratis (lib/billing/aviso-cierre-vinculo.ts): aviso 48 h antes y
-- revisión manual de los vínculos dudosos. Aditiva. Hay que aplicarla ANTES de desplegar el código.
alter table public.vinculos_cuentas_gratis
  add column if not exists revisado_en timestamptz,
  add column if not exists revisado_por text;

create table if not exists public.avisos_cierre_vinculo (
  owner_auth_user_id uuid not null,
  -- La fecha de cierre heredada: un margen nuevo vuelve a avisar.
  cierra_el date not null,
  -- AVISO_CIERRE_VINCULADAS_DESDE con la que salió: cada encendido avisa de nuevo y las filas anteriores quedan de historial.
  activacion timestamptz not null,
  studio_id text not null references public.studios(id) on delete cascade,
  -- El plazo que dice el correo: 48 h, o el margen entero con un vínculo dudoso.
  horas integer not null,
  reclamado_en timestamptz not null default now(),
  -- El plazo cuenta desde aquí.
  enviado_en timestamptz,
  primary key (owner_auth_user_id, cierra_el, activacion)
);

create index if not exists avisos_cierre_vinculo_studio_id_idx on public.avisos_cierre_vinculo (studio_id);

alter table public.avisos_cierre_vinculo enable row level security;
revoke all on public.avisos_cierre_vinculo from public, anon, authenticated;
grant select, insert, update on public.avisos_cierre_vinculo to service_role;

create policy exige_doble_factor on public.avisos_cierre_vinculo as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
