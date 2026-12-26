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
