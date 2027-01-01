-- Regalar un plan (bono directo). Una tarjeta regalo puede llevar un bono concreto: al canjearla, el bono entra en la
-- ficha de quien la recibe en vez de quedar como saldo. Decisión del fundador, 1-ene-2027.
-- Sigue siendo una venta SIN recibo ni factura al comprarse (como el resto de tarjetas): cuándo se factura lo decide la
-- gestoría (docs/tarjeta-regalo.md). Por eso va apagado de serie, por estudio (`regala_planes`).

alter table public.regalo_ajustes add column regala_planes boolean not null default false;

alter table public.tarjetas_regalo
  -- Una tarifa con regalos vendidos no se borra (se desactiva). Diferida: restaurar una copia borra y repone las tarifas
  -- en la misma transacción.
  add column plan_id        text references public.planes_tarifa(id) deferrable initially deferred,
  -- Lo que se compró, congelado: cambiar la tarifa después no cambia el regalo.
  add column plan_sesiones     integer,
  add column plan_validez_dias integer,
  add column plan_nombre    text check (plan_nombre is null or char_length(plan_nombre) <= 200),
  add column suscripcion_id text,
  add constraint tarjetas_regalo_entrega_con_plan check (suscripcion_id is null or plan_id is not null);

grant select (plan_id, plan_nombre, plan_sesiones, plan_validez_dias, suscripcion_id) on public.tarjetas_regalo to authenticated;

-- Crea la tarjeta con su bono EN LA MISMA transacción: nunca hay un instante con saldo gastable y sin bono.
create function public.regalo_crear_plan(
  p_studio_id text, p_session_id text, p_payment_intent text, p_importe numeric,
  p_comprador_nombre text, p_comprador_email text, p_destinatario_nombre text, p_destinatario_email text,
  p_mensaje text, p_caducidad_meses integer, p_actor_id text, p_plan_id text, p_plan_nombre text
) returns table (tarjeta_id uuid, codigo text, creada boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  if p_plan_id is null or p_session_id is null then
    raise exception 'regalo_crear_plan: falta el bono o la sesión de pago';
  end if;
  select * into r from public.regalo_crear(p_studio_id, 'ONLINE', p_session_id, p_payment_intent, p_importe,
    p_comprador_nombre, p_comprador_email, p_destinatario_nombre, p_destinatario_email, p_mensaje,
    p_caducidad_meses, null, 'webhook', p_actor_id);
  if r.creada then
    update public.tarjetas_regalo t
       set plan_id = p_plan_id, plan_nombre = left(p_plan_nombre, 200), plan_sesiones = p.sesiones, plan_validez_dias = p.validez_dias
      from public.planes_tarifa p
     where t.id = r.tarjeta_id and p.id = p_plan_id and p.studio_id = p_studio_id;
    if not found then
      raise exception 'regalo_crear_plan: el bono no es de este estudio';
    end if;
  end if;
  return query select r.tarjeta_id, r.codigo, r.creada;
end;
$$;

-- Entrega el bono de una tarjeta ya vinculada. Candado de fila: dos canjes a la vez entregan uno. La suscripción y el
-- consumo del saldo van juntos; repetir devuelve la misma entrega.
create function public.regalo_entregar_plan(
  p_studio_id text, p_tarjeta_id uuid, p_socio_id text, p_suscripcion_id text,
  p_fecha_inicio date, p_fecha_fin date, p_derechos_desde date, p_sesiones integer
) returns table (ok boolean, motivo text, suscripcion_id text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tarjetas_regalo%rowtype;
  v_saldo numeric;
begin
  select * into t from public.tarjetas_regalo x
   where x.id = p_tarjeta_id and x.studio_id = p_studio_id for update;
  if not found or t.plan_id is null then
    return query select false, 'no-existe'::text, null::text; return;
  end if;
  if t.socio_id is distinct from p_socio_id then
    return query select false, 'ya-vinculada'::text, null::text; return;
  end if;
  if t.suscripcion_id is not null then
    return query select true, null::text, t.suscripcion_id; return;
  end if;
  if t.estado = 'ANULADA' then return query select false, 'anulada'::text, null::text; return; end if;
  if t.caduca_en < public.hoy_estudio() then return query select false, 'caducada'::text, null::text; return; end if;
  select coalesce(sum(m.delta), 0) into v_saldo from public.movimientos_regalo m where m.tarjeta_id = t.id;
  if v_saldo <> t.importe_inicial then return query select false, 'saldo-insuficiente'::text, null::text; return; end if;

  insert into public.suscripciones (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin, derechos_desde, sesiones_restantes)
  values (p_suscripcion_id, p_studio_id, p_socio_id, t.plan_id, 'ACTIVA', p_fecha_inicio, p_fecha_fin, p_derechos_desde, p_sesiones);
  insert into public.movimientos_regalo (studio_id, tarjeta_id, tipo, delta, idem_key, actor_tipo, actor_id, motivo)
  values (p_studio_id, t.id, 'USO', -v_saldo, 'entrega-del-bono', 'sistema', p_socio_id, 'Bono entregado');
  update public.tarjetas_regalo x set suscripcion_id = p_suscripcion_id where x.id = t.id;
  return query select true, null::text, p_suscripcion_id;
end;
$$;

-- El saldo de un bono no se gasta en el mostrador.
create or replace function public.regalo_usar(
  p_studio_id text, p_tarjeta_id uuid, p_importe numeric, p_idem_key text,
  p_actor_id text, p_nota text, p_recibo_id text
) returns table (ok boolean, motivo text, saldo numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tarjetas_regalo%rowtype;
  v_saldo numeric;
  v_previo numeric;
begin
  if p_importe is null or p_importe <= 0 or p_idem_key is null or length(p_idem_key) < 8 then
    return query select false, 'peticion-invalida'::text, null::numeric; return;
  end if;
  select * into t from public.tarjetas_regalo x
   where x.id = p_tarjeta_id and x.studio_id = p_studio_id for update;
  if not found then
    return query select false, 'no-existe'::text, null::numeric; return;
  end if;
  select coalesce(sum(m.delta), 0) into v_saldo from public.movimientos_regalo m where m.tarjeta_id = t.id;

  select m.delta into v_previo from public.movimientos_regalo m
   where m.tarjeta_id = t.id and m.idem_key = p_idem_key;
  if found then
    -- Mismo intento repetido: ya está hecho. Si el importe no coincide, no es el mismo intento.
    if -v_previo = p_importe then
      return query select true, null::text, v_saldo; return;
    end if;
    return query select false, 'clave-reutilizada'::text, v_saldo; return;
  end if;

  -- El de un bono no es saldo: se entrega entero al canjear, no se gasta en el mostrador.
  if t.plan_id is not null then return query select false, 'es-un-bono'::text, v_saldo; return; end if;
  if t.estado = 'ANULADA' then return query select false, 'anulada'::text, v_saldo; return; end if;
  if t.caduca_en < public.hoy_estudio() then return query select false, 'caducada'::text, v_saldo; return; end if;
  if v_saldo < p_importe then return query select false, 'saldo-insuficiente'::text, v_saldo; return; end if;

  insert into public.movimientos_regalo (studio_id, tarjeta_id, tipo, delta, idem_key, actor_tipo, actor_id, nota, recibo_id)
  values (p_studio_id, t.id, 'USO', -p_importe, p_idem_key, 'staff', p_actor_id, p_nota, p_recibo_id);
  return query select true, null::text, v_saldo - p_importe;
end;
$$;

-- Anular retira también el bono entregado.
create or replace function public.regalo_anular(p_studio_id text, p_tarjeta_id uuid, p_motivo text, p_actor_tipo text, p_actor_id text)
returns table (ok boolean, motivo text, saldo_retirado numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tarjetas_regalo%rowtype;
  v_saldo numeric;
begin
  if p_motivo is null or length(trim(p_motivo)) < 3 then
    return query select false, 'motivo-obligatorio'::text, null::numeric; return;
  end if;
  select * into t from public.tarjetas_regalo x
   where x.id = p_tarjeta_id and x.studio_id = p_studio_id for update;
  if not found then
    return query select false, 'no-existe'::text, null::numeric; return;
  end if;
  if t.estado = 'ANULADA' then
    return query select true, null::text, 0::numeric; return;
  end if;
  select coalesce(sum(m.delta), 0) into v_saldo from public.movimientos_regalo m where m.tarjeta_id = t.id;
  if v_saldo > 0 then
    insert into public.movimientos_regalo (studio_id, tarjeta_id, tipo, delta, actor_tipo, actor_id, motivo)
    values (p_studio_id, t.id, 'ANULACION', -v_saldo, p_actor_tipo, p_actor_id, left(trim(p_motivo), 300));
  end if;
  -- Bono ya entregado: la compra se deshace (reembolso, disputa o el estudio), así que el bono deja de valer.
  if t.suscripcion_id is not null then
    update public.suscripciones s set estado = 'CANCELADA', sesiones_restantes = 0
     where s.id = t.suscripcion_id and s.studio_id = p_studio_id;
  end if;
  update public.tarjetas_regalo
     set estado = 'ANULADA', anulada_motivo = left(trim(p_motivo), 300), anulada_en = now()
   where id = t.id;
  return query select true, null::text, v_saldo;
end;
$$;

revoke all on function public.regalo_crear_plan(text, text, text, numeric, text, text, text, text, text, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.regalo_crear_plan(text, text, text, numeric, text, text, text, text, text, integer, text, text, text) to service_role;

revoke all on function public.regalo_entregar_plan(text, uuid, text, text, date, date, date, integer) from public, anon, authenticated;
grant execute on function public.regalo_entregar_plan(text, uuid, text, text, date, date, date, integer) to service_role;

revoke all on function public.regalo_usar(text, uuid, numeric, text, text, text, text) from public, anon, authenticated;
grant execute on function public.regalo_usar(text, uuid, numeric, text, text, text, text) to service_role;

revoke all on function public.regalo_anular(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.regalo_anular(text, uuid, text, text, text) to service_role;
