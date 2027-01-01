-- Fecha de operación de la factura (art. 6.1.i del RD 1619/2012): se consigna
-- cuando la operación es de un día distinto al de expedición. El IVA va al
-- periodo del devengo, no al de la factura: un cobro de diciembre facturado en
-- enero es del cuarto trimestre.
--
-- La pone la base de datos al nacer la factura, a partir de la fecha de cobro del
-- recibo: así vale para todos los caminos que emiten (panel, webhook, reintento,
-- TPV) sin cambiar la firma de reservar_numero_factura. No se rellena hacia
-- atrás: las facturas ya emitidas siguen como se imprimieron.
--
-- NULL = la operación es del mismo día que la factura (o no se conoce).

alter table public.facturas add column if not exists fecha_operacion date;

comment on column public.facturas.fecha_operacion is
  'Día de la operación (cobro) cuando es anterior a fecha_emision. NULL = mismo día. Manda en el periodo de IVA.';

create or replace function public.factura_fecha_operacion()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_cobro date;
begin
  -- Solo la factura de un cobro (serie A). Una rectificativa se declara en el
  -- periodo en que se rectifica: se queda sin fecha de operación.
  if coalesce(new.serie, 'A') = 'A' and new.recibo_id is not null then
    select r.fecha_cobro into v_cobro
      from public.recibos r
     where r.id = new.recibo_id and r.studio_id = new.studio_id;
    if v_cobro < new.fecha_emision then
      new.fecha_operacion := v_cobro;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.factura_fecha_operacion() from public, anon, authenticated;

drop trigger if exists trg_factura_fecha_operacion on public.facturas;
create trigger trg_factura_fecha_operacion
  before insert on public.facturas
  for each row execute function public.factura_fecha_operacion();

-- Una factura emitida (con o sin Veri*Factu) no cambia tampoco de fecha de
-- operación. Es la función vigente (20261002191517) con la columna añadida.
create or replace function public.factura_sellada_inmutable()
returns trigger
language plpgsql
set search_path to 'pg_catalog'
as $function$
begin
  if tg_op = 'DELETE' then
    if old.verifactu_hash is not null or old.verifactu_seq is null then
      raise exception 'FACTURA_SELLADA: una factura emitida no se borra (%); se anula o se rectifica', old.numero_completo;
    end if;
    return old;
  end if;
  if old.verifactu_hash is null and old.verifactu_seq is not null then return new; end if;
  if (new.studio_id, new.numero_completo, new.fecha_emision, new.fecha_operacion, new.receptor_nombre, new.receptor_nif,
      new.base_imponible, new.tipo_iva, new.cuota_iva, new.total,
      new.verifactu_hash, new.verifactu_prev_hash, new.verifactu_ts, new.verifactu_seq,
      new.serie, new.tipo, new.rectifica_a, new.tipo_rectificativa, new.importe_rectificacion, new.concepto)
     is distinct from
     (old.studio_id, old.numero_completo, old.fecha_emision, old.fecha_operacion, old.receptor_nombre, old.receptor_nif,
      old.base_imponible, old.tipo_iva, old.cuota_iva, old.total,
      old.verifactu_hash, old.verifactu_prev_hash, old.verifactu_ts, old.verifactu_seq,
      old.serie, old.tipo, old.rectifica_a, old.tipo_rectificativa, old.importe_rectificacion, old.concepto) then
    raise exception 'FACTURA_SELLADA: los datos fiscales de % no se modifican; se corrige con una rectificativa o una subsanación', old.numero_completo;
  end if;
  return new;
end;
$function$;
revoke all on function public.factura_sellada_inmutable() from public, anon, authenticated;

-- La API pública enseña `fecha_operacion`: el aviso de cambios la vigila. Es la función vigente
-- (20261016100000) con esa columna añadida.
create or replace function public.api_registrar_evento()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_studio  text;
  v_id      text;
  v_recurso text;
  v_accion  text;
  v_cols    text[];
  v_nueva   jsonb;
  v_vieja   jsonb;
  v_cambia  boolean;
  v_cadena  text;
begin
  if tg_op = 'DELETE' then
    v_studio := old.studio_id;
    v_id := old.id;
  else
    v_studio := new.studio_id;
    v_id := new.id;
  end if;

  -- La API es de todos: solo la desactivación explícita (/interno) la corta.
  -- Y solo se registra si alguien puede leerlos: un webhook activo, o una clave
  -- o un token vivos (las claves, también las de la cadena). Sin eso nadie vería el evento y
  -- `reservas` pagaría una escritura por nada.
  if v_studio is null or exists (
    select 1 from public.api_acceso_estudios a
     where a.studio_id = v_studio and a.desactivada_en is not null
  ) then
    return null;
  end if;
  select s.cadena_id into v_cadena from public.studios s where s.id = v_studio;
  if not (
    exists (select 1 from public.api_webhooks w where w.studio_id = v_studio and w.desactivado_en is null)
    or exists (select 1 from public.api_claves c
                where c.revocada_en is null and (c.expira_en is null or c.expira_en > now())
                  and (c.studio_id = v_studio or (v_cadena is not null and c.cadena_id = v_cadena)))
    or exists (select 1 from public.oauth_tokens t
                where t.revocado_en is null and t.refresh_token_expira_en > now()
                  and t.studio_id = v_studio)
  ) then
    return null;
  end if;

  v_recurso := case tg_table_name
    when 'recibos' then 'recibo'
    when 'facturas' then 'factura'
    when 'devoluciones' then 'devolucion'
    when 'ventas_pos' then 'venta'
    when 'socios' then 'clienta'
    when 'reservas' then 'reserva'
    when 'suscripciones' then 'suscripcion'
  end;
  if v_recurso is null then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    v_cols := case tg_table_name
      when 'recibos' then array[
        'socio_id', 'suscripcion_id', 'concepto', 'importe', 'importe_devuelto', 'estado',
        'fecha_vencimiento', 'fecha_cobro', 'fecha_devolucion', 'metodo_cobro', 'es_renovacion',
        'stripe_payment_intent_id', 'anulado_en', 'reembolso_stripe_id', 'reembolso_solicitado_en']
      when 'facturas' then array[
        'recibo_id', 'venta_pos_id', 'numero_completo', 'serie', 'tipo', 'tipo_rectificativa',
        'rectifica_a', 'importe_rectificacion', 'fecha_emision', 'fecha_operacion', 'receptor_nombre', 'receptor_nif',
        'concepto', 'base_imponible', 'tipo_iva', 'cuota_iva', 'total', 'verifactu_estado',
        'verifactu_csv', 'verifactu_qr_url']
      when 'devoluciones' then array[
        'recibo_id', 'venta_pos_id', 'socio_id', 'origen', 'importe_cobrado', 'importe_devuelto',
        'estado', 'stripe_charge_id', 'detectada_en', 'resuelta_en']
      when 'ventas_pos' then array[
        'numero', 'socio_id', 'recibo_id', 'realizada_en', 'estado', 'metodo_pago', 'subtotal',
        'descuento', 'base_imponible', 'iva_total', 'total', 'importe_devuelto', 'devuelta_en',
        'anulada_en']
      when 'socios' then array[
        'nombre', 'apellidos', 'email', 'telefono', 'activo', 'fecha_alta', 'nif', 'direccion']
      when 'reservas' then array[
        'sesion_id', 'socio_id', 'estado', 'spot_id', 'creado_en', 'check_in_en', 'origen',
        'cancelada_tardia']
      when 'suscripciones' then array[
        'socio_id', 'plan_id', 'estado', 'fecha_inicio', 'fecha_fin', 'sesiones_restantes',
        'baja_al_vencer']
    end;
    v_nueva := to_jsonb(new);
    v_vieja := to_jsonb(old);
    select coalesce(bool_or((v_nueva -> c) is distinct from (v_vieja -> c)), false)
      into v_cambia
      from unnest(v_cols) as c;
    if not v_cambia then
      return null;
    end if;
  end if;

  v_accion := case tg_op when 'INSERT' then 'creado' when 'UPDATE' then 'actualizado' else 'eliminado' end;
  if v_recurso <> 'recibo' then
    v_accion := left(v_accion, -1) || 'a';
  end if;

  begin
    insert into public.api_eventos (studio_id, tipo, recurso, recurso_id)
    values (v_studio, v_recurso || '.' || v_accion, v_recurso, v_id);
  exception when others then
    raise warning 'api_registrar_evento(%, %): % %', tg_table_name, v_id, sqlstate, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.api_registrar_evento() from public, anon, authenticated;
grant execute on function public.api_registrar_evento() to service_role, postgres;
