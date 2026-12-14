-- Adopción de producto (14-dic-2026): eventos de uso del panel y lo que aprendió cada persona.
--
-- · `activacion_eventos`: una fila por estudio, persona, tipo, clave y DÍA de Madrid (idempotente: repetir el
--   mismo día no cuesta nada). Sin datos personales: `usuario_id` es el id opaco de la cuenta y `clave` sale de
--   una lista cerrada (lib/activacion/eventos.ts). Alimenta embudo, fricción y adopción en /interno.
-- · `activacion_aprendizaje`: el estado de cada ayuda o recomendación PARA CADA PERSONA (vista, cerrada,
--   descartada, aplazada hasta…). Separa el progreso del estudio (que sale de los datos) del aprendizaje de quien
--   mira: la propietaria, la recepción y las instructoras no comparten lo que ya vieron.
--
-- Aditiva, sin datos que migrar. Solo service_role: el estudio y la persona salen siempre de la sesión, nunca del
-- cuerpo de la petición (app/api/activacion/*).
create table if not exists public.activacion_eventos (
  studio_id text not null references public.studios(id) on delete cascade,
  usuario_id text not null,
  tipo text not null check (tipo in (
    'visita', 'configuracion', 'uso', 'abandono', 'recomendacion_mostrada', 'recomendacion_descartada',
    'recomendacion_aplazada', 'recomendacion_usada', 'ayuda_vista', 'ayuda_cerrada'
  )),
  clave text not null check (clave ~ '^[a-z0-9][a-z0-9_.:-]{0,59}$'),
  dia date not null default public.hoy_estudio(),
  ocurrido_en timestamptz not null default now(),
  primary key (studio_id, usuario_id, tipo, clave, dia)
);
create index if not exists activacion_eventos_estudio_dia_idx on public.activacion_eventos (studio_id, dia desc);

create table if not exists public.activacion_aprendizaje (
  studio_id text not null references public.studios(id) on delete cascade,
  usuario_id text not null,
  clave text not null check (clave ~ '^[a-z0-9][a-z0-9_.:-]{0,59}$'),
  estado text not null check (estado in ('vista', 'cerrada', 'descartada', 'aplazada', 'hecha')),
  -- Solo con `aplazada`: no volver a enseñarla hasta este día (inclusive).
  hasta date,
  actualizado_en timestamptz not null default now(),
  primary key (studio_id, usuario_id, clave),
  check ((estado = 'aplazada') = (hasta is not null))
);

alter table public.activacion_eventos enable row level security;
alter table public.activacion_aprendizaje enable row level security;
revoke all on public.activacion_eventos, public.activacion_aprendizaje from public, anon, authenticated;
grant select, insert, update, delete on public.activacion_eventos, public.activacion_aprendizaje to service_role;

create policy exige_doble_factor on public.activacion_eventos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
create policy exige_doble_factor on public.activacion_aprendizaje as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
