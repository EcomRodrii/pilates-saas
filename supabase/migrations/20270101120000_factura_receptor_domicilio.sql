-- Domicilio del destinatario en la factura (RD 1619/2012, art. 6.1.e).
--
-- La factura completa (F1) tiene que llevar el domicilio de quien la recibe y no había dónde guardarlo. Se copia de
-- la ficha AL EMITIR, como el nombre y el NIF, y ya no cambia. La simplificada (F2, sin NIF) no lo lleva.
-- Las facturas ya emitidas se quedan como están: no se rellenan. Se corrigen con rectificativa.
alter table public.facturas add column if not exists receptor_domicilio text;

create or replace function public.factura_receptor_domicilio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    new.receptor_domicilio := old.receptor_domicilio;
    return new;
  end if;
  new.receptor_domicilio := null;
  -- Solo al emitir (hoy o ayer, sin sellar): restaurar una copia antigua no puede inventar un domicilio.
  if coalesce(new.receptor_nif, '') = '' or new.verifactu_hash is not null
     or new.fecha_emision < (now() at time zone 'Europe/Madrid')::date - 1 then
    return new;
  end if;
  -- La rectificativa repite el de su original; si no tenía, toma el de la ficha (es como se corrige).
  if new.rectifica_a is not null then
    select f.receptor_domicilio into new.receptor_domicilio
      from public.facturas f where f.id = new.rectifica_a and f.studio_id = new.studio_id;
  end if;
  if new.receptor_domicilio is null then
    select nullif(btrim(s.direccion), '') into new.receptor_domicilio
      from public.recibos r
      join public.socios s on s.id = r.socio_id and s.studio_id = r.studio_id
     where r.studio_id = new.studio_id
       and r.id = coalesce(new.recibo_id,
         (select o.recibo_id from public.facturas o where o.id = new.rectifica_a and o.studio_id = new.studio_id));
  end if;
  return new;
end;
$$;

revoke all on function public.factura_receptor_domicilio() from public, anon, authenticated;

drop trigger if exists trg_factura_receptor_domicilio on public.facturas;
create trigger trg_factura_receptor_domicilio
  before insert or update on public.facturas
  for each row execute function public.factura_receptor_domicilio();
