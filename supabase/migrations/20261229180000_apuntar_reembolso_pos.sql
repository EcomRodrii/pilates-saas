-- Apuntar en la Caja un reembolso que Stripe YA tiene hecho, sin devolver dinero.
--
-- `devolver_venta_pos` suma al acumulado de la venta, y el aviso `charge.refunded` ya lo sube por su cuenta: si el aviso
-- llegó antes (o se reembolsó desde Stripe), no había forma de apuntar las líneas. Esta función reutiliza esa misma
-- función (líneas, stock, bono y caja) partiendo de lo que las LÍNEAS dan por devuelto, y deja el acumulado sin sumar
-- dos veces. Que el reembolso exista y esté confirmado lo comprueba el servidor contra Stripe antes de llamar.

create table public.pos_reembolsos_apuntados (
  stripe_refund_id text primary key check (stripe_refund_id ~ '^(re|pyr)_'),
  studio_id text not null references public.studios(id) on delete cascade,
  venta_id text not null references public.ventas_pos(id) on delete cascade,
  importe_centimos integer not null check (importe_centimos > 0),
  apuntado_por uuid not null,
  creado_en timestamptz not null default now()
);
create index pos_reembolsos_apuntados_venta on public.pos_reembolsos_apuntados(studio_id, venta_id);
alter table public.pos_reembolsos_apuntados enable row level security;
revoke all on public.pos_reembolsos_apuntados from public, anon, authenticated;
grant select, insert on public.pos_reembolsos_apuntados to service_role;
drop policy if exists exige_doble_factor on public.pos_reembolsos_apuntados;
create policy exige_doble_factor on public.pos_reembolsos_apuntados as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

create or replace function public.apuntar_reembolso_pos(
  p_refund_id text,
  p_venta_id text,
  p_studio_id text,
  p_lineas jsonb,
  p_importe_centimos integer,
  -- Lo que el servidor vio apuntado al comparar con Stripe: si cambió entretanto, no se apunta nada.
  p_en_lineas_centimos integer,
  p_caja_id text,
  p_por uuid,
  p_por_nombre text
)
returns table (r_importe_devuelto numeric, r_es_total boolean)
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_devuelto numeric(10,2);
  v_devuelta_en timestamptz;
  v_en_lineas numeric;
  v_importe numeric(10,2);
  v_total boolean;
  v_socio text;
  v_recibo text;
begin
  select coalesce(v.importe_devuelto, 0), v.devuelta_en, v.socio_id, v.recibo_id
    into v_devuelto, v_devuelta_en, v_socio, v_recibo
    from public.ventas_pos v where v.id = p_venta_id and v.studio_id = p_studio_id for update;
  if not found then raise exception 'VENTA_NO_ENCONTRADA'; end if;
  if exists (select 1 from public.pos_reembolsos_apuntados a where a.stripe_refund_id = p_refund_id) then
    raise exception 'REEMBOLSO_YA_APUNTADO';
  end if;
  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then raise exception 'LINEAS_OBLIGATORIAS'; end if;

  -- Mismo redondeo por línea que `devolver_venta_pos`.
  select coalesce(sum(case when l.devuelta_cantidad >= l.cantidad then l.total
                           else round(l.total / l.cantidad, 2) * l.devuelta_cantidad end), 0)
    into v_en_lineas from public.ventas_pos_lineas l where l.venta_id = p_venta_id and l.studio_id = p_studio_id;
  if round(v_en_lineas * 100) <> p_en_lineas_centimos then raise exception 'VENTA_CAMBIADA'; end if;

  -- `devuelta_en` no se toca: quitarlo haría ir y volver el estado del recibo de la venta.
  update public.ventas_pos set importe_devuelto = v_en_lineas where id = p_venta_id;

  select d.r_importe_devuelto, d.r_es_total into v_importe, v_total
    from public.devolver_venta_pos('stripe-' || p_refund_id, p_venta_id, p_studio_id, p_lineas,
      'Reembolso ya hecho en Stripe', p_caja_id, p_por, p_por_nombre, false) d;
  -- Las líneas elegidas tienen que valer exactamente lo reembolsado; si no, se deshace todo.
  if round(v_importe * 100) <> p_importe_centimos then raise exception 'IMPORTE_NO_COINCIDE:%', v_importe; end if;

  update public.ventas_pos
     set importe_devuelto = greatest(v_devuelto, coalesce(importe_devuelto, 0)),
         devuelta_en = coalesce(v_devuelta_en, devuelta_en)
   where id = p_venta_id;

  -- Con la venta entera devuelta se retiran los créditos que dio, EN ESTA MISMA transacción: si falla, no queda nada
  -- apuntado y repetir es seguro. Las dos funciones son idempotentes y solo tocan esta venta y su recibo.
  if v_total then
    -- El candado del recibo ANTES de tocar el saldo, en el mismo orden que `sincronizar_creditos_renovacion`: al revés,
    -- cruzarse con el aviso de Stripe podía acabar en bloqueo mutuo.
    if v_recibo is not null then
      perform pg_advisory_xact_lock(hashtextextended('creditos-renovacion|' || p_studio_id || '|' || v_recibo, 0));
    end if;
    perform public.retirar_creditos_compra(p_studio_id, v_socio, p_venta_id);
    if v_recibo is not null then
      perform public.sincronizar_creditos_renovacion(p_studio_id, v_recibo, false);
    end if;
  end if;

  insert into public.pos_reembolsos_apuntados
    (stripe_refund_id, studio_id, venta_id, importe_centimos, apuntado_por)
  values (p_refund_id, p_studio_id, p_venta_id, p_importe_centimos, p_por);

  return query select v_importe, v_total;
end;
$$;

revoke all on function public.apuntar_reembolso_pos(text,text,text,jsonb,integer,integer,text,uuid,text) from public, anon, authenticated;
grant execute on function public.apuntar_reembolso_pos(text,text,text,jsonb,integer,integer,text,uuid,text) to service_role;

-- Devolver una venta cobrada por Stripe. `devolver_venta_pos` SUMA al acumulado, y el aviso `charge.refunded` lo escribe
-- en absoluto y puede haber llegado ya: se contaría dos veces (o DEVOLUCION_SUPERA_VENTA con el dinero ya fuera). Aquí
-- el servidor dice cuánto tiene Stripe devuelto en total (con esta devolución) y el acumulado queda en el mayor de eso y
-- lo que ya constaba. Efectivo y SumUp siguen con la función de siempre, que no cambia.
create or replace function public.devolver_venta_pos_stripe(
  p_devolucion_id text,
  p_venta_id text,
  p_studio_id text,
  p_lineas jsonb,
  p_motivo text,
  p_caja_id text,
  p_por uuid,
  p_por_nombre text,
  p_stripe_centimos integer
)
returns table (r_importe_devuelto numeric, r_total_acumulado numeric, r_es_total boolean)
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_devuelto numeric(10,2);
  v_importe numeric(10,2);
begin
  if p_stripe_centimos is null or p_stripe_centimos < 0 then raise exception 'IMPORTE_STRIPE_INVALIDO'; end if;
  select coalesce(v.importe_devuelto, 0) into v_devuelto
    from public.ventas_pos v where v.id = p_venta_id and v.studio_id = p_studio_id for update;
  if not found then raise exception 'VENTA_NO_ENCONTRADA'; end if;

  select d.r_importe_devuelto into v_importe
    from public.devolver_venta_pos(p_devolucion_id, p_venta_id, p_studio_id, p_lineas, p_motivo, p_caja_id,
      p_por, p_por_nombre, true) d;

  -- Punto de partida para que la suma de la función dé justo el acumulado bueno. Todo en esta transacción.
  update public.ventas_pos
     set importe_devuelto = greatest(greatest(v_devuelto, p_stripe_centimos / 100.0) - v_importe, 0)
   where id = p_venta_id;

  return query select d.r_importe_devuelto, d.r_total_acumulado, d.r_es_total
    from public.devolver_venta_pos(p_devolucion_id, p_venta_id, p_studio_id, p_lineas, p_motivo, p_caja_id,
      p_por, p_por_nombre, false) d;
end;
$$;

revoke all on function public.devolver_venta_pos_stripe(text,text,text,jsonb,text,text,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.devolver_venta_pos_stripe(text,text,text,jsonb,text,text,uuid,text,integer) to service_role;
