-- Domicilio del destinatario en la factura (RD 1619/2012, art. 6.1.e).
--
-- La factura completa (F1) tiene que llevar el domicilio de quien la recibe y no había dónde guardarlo. Lo pasa el
-- servidor AL NUMERAR: el mismo que ha validado, leído en una sola fila junto al nombre y el NIF. La base no lo busca
-- en la ficha: entre la lectura y la numeración la ficha puede cambiar o vaciarse. Una vez puesto no cambia. La
-- simplificada (F2, sin NIF) no lo lleva. Las ya emitidas y las restauradas de una copia se quedan como estaban.
--
-- Antes de desplegar el código: aplicar esta migración. Reversión, con el código anterior ya desplegado:
--   drop trigger trg_factura_receptor_domicilio on public.facturas;
--   drop function public.factura_receptor_domicilio();
--   drop function public.reservar_factura_con_domicilio(text, text, text, date, text, text, numeric, numeric, numeric, numeric, text, text, text, text, numeric, text, text);
-- La columna se conserva: borrarla perdería domicilios de facturas ya emitidas.
alter table public.facturas add column if not exists receptor_domicilio text;

create or replace function public.factura_receptor_domicilio()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'UPDATE' then
    new.receptor_domicilio := old.receptor_domicilio;
  -- Con valor (una copia que lo traía) se respeta. Sin él, solo vale el de la numeración en curso.
  elsif new.receptor_domicilio is null and coalesce(new.receptor_nif, '') <> '' then
    new.receptor_domicilio := nullif(btrim(current_setting('tentare.receptor_domicilio', true)), '');
  end if;
  return new;
end;
$$;

revoke all on function public.factura_receptor_domicilio() from public, anon, authenticated;

drop trigger if exists trg_factura_receptor_domicilio on public.facturas;
create trigger trg_factura_receptor_domicilio
  before insert or update on public.facturas
  for each row execute function public.factura_receptor_domicilio();

-- Numera e inserta con el domicilio en la misma transacción. No toca `reservar_numero_factura`: la envuelve.
create or replace function public.reservar_factura_con_domicilio(
  p_factura_id text, p_studio_id text, p_recibo_id text, p_fecha_emision date,
  p_receptor_nombre text, p_receptor_nif text, p_base_imponible numeric, p_tipo_iva numeric,
  p_cuota_iva numeric, p_total numeric, p_serie text default 'A', p_tipo text default null,
  p_rectifica_a text default null, p_tipo_rectificativa text default null,
  p_importe_rectificacion numeric default null, p_concepto text default null,
  p_receptor_domicilio text default null)
returns table(numero_completo text, verifactu_seq bigint, verifactu_prev_hash text)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  perform set_config('tentare.receptor_domicilio', coalesce(p_receptor_domicilio, ''), true);
  return query select * from public.reservar_numero_factura(
    p_factura_id, p_studio_id, p_recibo_id, p_fecha_emision, p_receptor_nombre, p_receptor_nif,
    p_base_imponible, p_tipo_iva, p_cuota_iva, p_total, p_serie, p_tipo, p_rectifica_a,
    p_tipo_rectificativa, p_importe_rectificacion, p_concepto);
  perform set_config('tentare.receptor_domicilio', '', true);
end;
$$;

-- Solo el servidor (ver default ACL: revocar PUBLIC no basta).
revoke execute on function public.reservar_factura_con_domicilio(text, text, text, date, text, text, numeric, numeric, numeric, numeric, text, text, text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.reservar_factura_con_domicilio(text, text, text, date, text, text, numeric, numeric, numeric, numeric, text, text, text, text, numeric, text, text) to service_role;
