-- Modo de prueba de Tentare Payments (docs/producto/modo-prueba.md): un interruptor por estudio y la marca de los cobros
-- hechos con tarjetas de prueba. El interruptor solo lo cambia el servidor: `studios` da UPDATE columna a columna y
-- estas no se conceden a nadie.
alter table public.studios
  add column if not exists pagos_modo_prueba boolean not null default false,
  add column if not exists pagos_modo_prueba_cambiado_en timestamptz,
  add column if not exists pagos_modo_prueba_cambiado_por uuid;

alter table public.recibos add column if not exists es_prueba boolean not null default false;

create or replace function public.recibos_es_prueba_guardia()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.es_prueba is distinct from old.es_prueba then
      raise exception 'La marca de prueba de un recibo no se cambia' using errcode = '42501';
    end if;
  elsif new.es_prueba and coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'Solo el servidor crea cobros de prueba' using errcode = '42501';
  end if;
  return new;
end $$;

revoke all on function public.recibos_es_prueba_guardia() from public, anon, authenticated;

drop trigger if exists recibos_es_prueba_guardia on public.recibos;
create trigger recibos_es_prueba_guardia
  before insert or update on public.recibos
  for each row execute function public.recibos_es_prueba_guardia();

-- Pedidos y avisos del modo de prueba, APARTE de recibos, suscripciones y reservas: nada de producción los lee.
create table if not exists public.pagos_prueba_pedidos (
  id text primary key check (id ~ '^psbx_[A-Za-z0-9_-]{8,64}$'),
  studio_id text not null references public.studios(id) on delete cascade,
  importe_centimos integer not null check (importe_centimos > 0),
  moneda text not null default 'eur',
  estado text not null default 'PENDIENTE' check (estado in ('PENDIENTE', 'PAGADO', 'RECHAZADO')),
  creado_en timestamptz not null default now()
);

create table if not exists public.pagos_prueba_eventos (
  cuenta text not null,
  evento_id text not null,
  studio_id text not null references public.studios(id) on delete cascade,
  pedido_id text not null references public.pagos_prueba_pedidos(id) on delete cascade,
  tipo text not null,
  recibido_en timestamptz not null default now(),
  primary key (cuenta, evento_id)
);

-- Solo el servidor: sin políticas y sin permisos para el navegador.
alter table public.pagos_prueba_pedidos enable row level security;
alter table public.pagos_prueba_eventos enable row level security;
revoke all on table public.pagos_prueba_pedidos, public.pagos_prueba_eventos from anon, authenticated;

-- Regla del repo (supabase/tests/rls-doble-factor.test.ts): toda tabla con RLS lleva la restrictiva, aunque hoy
-- `authenticated` no tenga permisos sobre ella.
drop policy if exists exige_doble_factor on public.pagos_prueba_pedidos;
create policy exige_doble_factor on public.pagos_prueba_pedidos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
drop policy if exists exige_doble_factor on public.pagos_prueba_eventos;
create policy exige_doble_factor on public.pagos_prueba_eventos as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));
