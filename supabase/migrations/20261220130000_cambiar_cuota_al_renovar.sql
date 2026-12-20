-- ─────────────────────────────────────────────────────────────────────────────
-- Cambiar de cuota SIN volver a cobrar el periodo ya pagado («el precio nuevo se
-- cobra al renovar»).
--
-- Cambiar de cuota desde la ficha («Asignar plan») daba de baja la cuota pagada y
-- creaba la nueva con un ciclo que empezaba HOY y su recibo entero: el trozo de mes
-- que ya estaba pagado se cobraba otra vez. La alternativa que había,
-- `cambiar_cuota_con_diferencia`, solo sirve para SUBIR y solo con el cobro
-- proporcional activado. Esta es la tercera opción, para bajar (o a igual precio): la cuota
-- nueva hereda la fecha de renovación de la antigua y no se crea ningún recibo; el
-- cron de renovaciones cobra el plan nuevo entero el día de siempre.
--
-- Misma forma que `cambiar_cuota_con_diferencia` (20261021175730 + cupo de
-- 20261217100000), sin el recibo:
--   · todo o nada en una transacción, con candado sobre la cuota que se cambia;
--   · idempotente: el id de la nueva sale de la antigua (`sus-renov-<id>`), así que
--     un doble clic o un reintento devuelve lo hecho en vez de duplicar;
--   · REVALIDA lo que la ruta leyó (fecha de renovación, recibos sin cobrar o devueltos, Stripe);
--   · solo para BAJAR o a igual precio (subir se cobraría sin el aviso de subida), sin baja
--     programada (la nueva no la heredaría) y sin sesiones repartidas por actividad (el saldo
--     se cuenta por cuota y volvería a empezar);
--   · la tarifa nueva respeta su máximo de altas (`tarifa_altas_exigir`);
--   · solo service_role: la llama `/api/suscripciones/cambiar-al-renovar`, que exige
--     `puedeMoverDinero` y toma el estudio de la sesión.
-- No crea tabla: no hay RLS nueva que poner.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.cambiar_cuota_al_renovar(
  p_studio_id text,
  p_socio_id text,
  p_sus_actual_id text,
  p_plan_nuevo_id text,
  p_hoy date,
  p_fecha_fin_esperada date
) returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $function$
declare
  v_actual public.suscripciones%rowtype;
  v_plan public.planes_tarifa%rowtype;
  v_plan_actual public.planes_tarifa%rowtype;
  v_nueva_id text := 'sus-renov-' || p_sus_actual_id;
begin
  -- Candados en el mismo orden que `asignar_plan_completo`: la clienta, el estudio
  -- (capacidad) y después la cuota y las tarifas. Así un alta y un cambio de la misma
  -- clienta a la vez se esperan en vez de bloquearse entre sí.
  perform 1 from public.socios where id = p_socio_id and studio_id = p_studio_id for update;
  perform pg_advisory_xact_lock(hashtextextended('capacidad:' || p_studio_id, 0));
  -- Candado sobre la cuota que se cambia: dos peticiones a la vez se serializan.
  select * into v_actual from public.suscripciones
   where id = p_sus_actual_id and studio_id = p_studio_id
   for update;
  if not found then
    raise exception 'cuota no encontrada' using errcode = 'P0002';
  end if;

  -- Reintento: el cambio ya se hizo (la antigua está CANCELADA y la nueva es de ESTA
  -- clienta y de ESTE plan). Si la nueva existe pero la antigua volvió a estar
  -- activa, no es un reintento: se rechaza para no dejar dos cuotas activas.
  if exists (select 1 from public.suscripciones where id = v_nueva_id and studio_id = p_studio_id) then
    if v_actual.estado = 'CANCELADA'
       and exists (select 1 from public.suscripciones
                    where id = v_nueva_id and studio_id = p_studio_id
                      and socio_id = p_socio_id and plan_id = p_plan_nuevo_id) then
      return jsonb_build_object('ya_hecho', true, 'suscripcion_id', v_nueva_id);
    end if;
    raise exception 'este cambio ya se hizo con otro plan o la cuota se reactivó' using errcode = 'P0001';
  end if;

  if v_actual.estado <> 'ACTIVA' or v_actual.socio_id is distinct from p_socio_id then
    raise exception 'la cuota ya no está activa o no es de esta clienta' using errcode = 'P0001';
  end if;
  -- Una cuota gestionada por Stripe se cancelaría aquí sin avisar a Stripe.
  if v_actual.stripe_subscription_id is not null then
    raise exception 'cuota gestionada por Stripe' using errcode = 'P0001';
  end if;
  -- Una cortesía no se cambia a una cuota de pago heredando su periodo: no pagaría la
  -- matrícula y seguiría contando como «sin plan de pago». Se le asigna un plan.
  if v_actual.es_cortesia then
    raise exception 'la cuota es una cortesía' using errcode = 'P0001';
  end if;
  if v_actual.plan_id = p_plan_nuevo_id then
    raise exception 'ya tiene ese plan' using errcode = 'P0001';
  end if;
  select * into v_plan_actual from public.planes_tarifa
   where id = v_actual.plan_id and studio_id = p_studio_id;
  if not found or v_plan_actual.tipo <> 'MENSUAL' then
    raise exception 'la cuota actual no es una cuota mensual' using errcode = 'P0001';
  end if;
  -- La nueva no hereda la baja (a fin de periodo o con preaviso fuera de plazo):
  -- renovaría y la baja se perdería. Se quita antes, a la vista.
  if coalesce(v_actual.baja_al_vencer, false) or v_actual.baja_efectiva_en is not null then
    raise exception 'la cuota tiene la baja programada' using errcode = 'P0001';
  end if;
  -- Lo que la ruta decidió vale solo si la cuota sigue como la leyó, y el periodo que
  -- se hereda tiene que seguir en curso.
  if v_actual.fecha_fin is distinct from p_fecha_fin_esperada then
    raise exception 'la fecha de renovación ha cambiado' using errcode = 'P0001';
  end if;
  if v_actual.fecha_fin is null or v_actual.fecha_fin < p_hoy then
    raise exception 'la cuota no tiene un periodo en curso' using errcode = 'P0001';
  end if;
  -- Heredar el periodo da por hecho que está pagado: con un recibo sin cobrar,
  -- cancelar la antigua le aplicaría la política de recibos al cancelar una cuota.
  if exists (select 1 from public.recibos
              where studio_id = p_studio_id and suscripcion_id = p_sus_actual_id
                and estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO', 'DEVUELTO')) then
    raise exception 'la cuota tiene un recibo sin cobrar' using errcode = 'P0001';
  end if;

  select * into v_plan from public.planes_tarifa
   where id = p_plan_nuevo_id and studio_id = p_studio_id;
  if not found or v_plan.tipo <> 'MENSUAL' or v_plan.activo is not true
     or coalesce(v_plan.periodicidad_meses, 1) <> 1 then
    raise exception 'plan nuevo no válido' using errcode = 'P0001';
  end if;
  -- Subir al renovar cobraría el precio nuevo sin el aviso de subida (el cron lo busca
  -- en el último cobro de ESA cuota). Para subir: cobrar la diferencia o ciclo nuevo.
  if v_plan.precio > v_plan_actual.precio then
    raise exception 'subida de precio al renovar' using errcode = 'P0001';
  end if;
  -- El saldo de una cuota con sesiones repartidas se cuenta por cuota: la nueva
  -- empezaría el mismo periodo con el cupo entero.
  if v_plan.reparto_sesiones is not null or v_plan_actual.reparto_sesiones is not null then
    raise exception 'cuota con sesiones repartidas' using errcode = 'P0001';
  end if;

  -- La nueva es un alta en su tarifa: respeta su máximo de altas.
  perform public.tarifa_altas_exigir(p_plan_nuevo_id, p_studio_id);

  insert into public.suscripciones
    (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin,
     sesiones_restantes, stripe_subscription_id, baja_al_vencer)
  values
    (v_nueva_id, p_studio_id, p_socio_id, p_plan_nuevo_id, 'ACTIVA', p_hoy, v_actual.fecha_fin,
     null, null, coalesce(v_actual.baja_al_vencer, false));
  -- Con service_role el trigger de capacidad no la frena: se comprueba aquí, con la
  -- nueva ya contada y la antigua ya dada de baja. Si no cabe, se deshace todo.
  update public.suscripciones set estado = 'CANCELADA'
   where id = p_sus_actual_id and studio_id = p_studio_id;
  perform public.capacidad_exigir(p_plan_nuevo_id, p_studio_id, null, false);

  return jsonb_build_object('ya_hecho', false, 'suscripcion_id', v_nueva_id);
end;
$function$;

revoke execute on function public.cambiar_cuota_al_renovar(text, text, text, text, date, date) from public;
revoke execute on function public.cambiar_cuota_al_renovar(text, text, text, text, date, date) from anon;
revoke execute on function public.cambiar_cuota_al_renovar(text, text, text, text, date, date) from authenticated;
grant execute on function public.cambiar_cuota_al_renovar(text, text, text, text, date, date) to service_role;

-- Verificación: nadie del cliente puede ejecutarla (no se fía del comentario).
do $verifica$
declare
  f oid := 'public.cambiar_cuota_al_renovar(text, text, text, text, date, date)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
    raise exception 'cambiar_cuota_al_renovar es ejecutable desde el cliente';
  end if;
  if not has_function_privilege('service_role', f, 'EXECUTE') then
    raise exception 'cambiar_cuota_al_renovar no es ejecutable por service_role';
  end if;
end
$verifica$;
