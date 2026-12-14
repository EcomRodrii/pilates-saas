-- Invitar a una amiga a una clase deja constancia y admite respuesta (Tentare Alumna, fase 1).
-- «Se apunta» no se guarda: sale de sus reservas. Solo el «no puedo» es un dato nuevo.
-- Solo servidor (service-role), como `socio_companeras`.
create table if not exists public.invitaciones_clase (
  id            text primary key,
  studio_id     text not null references public.studios(id) on delete cascade,
  sesion_id     text not null references public.sesiones(id) on delete cascade,
  de_socio_id   text not null references public.socios(id) on delete cascade,
  para_socio_id text not null references public.socios(id) on delete cascade,
  declinada_en  timestamptz,
  creado_en     timestamptz not null default now(),
  check (de_socio_id <> para_socio_id),
  unique (sesion_id, de_socio_id, para_socio_id)
);
create index if not exists idx_invitaciones_clase_para on public.invitaciones_clase (studio_id, para_socio_id);
create index if not exists idx_invitaciones_clase_de on public.invitaciones_clase (studio_id, de_socio_id);

alter table public.invitaciones_clase enable row level security;
revoke all on table public.invitaciones_clase from public, anon, authenticated;
grant all on table public.invitaciones_clase to service_role;
