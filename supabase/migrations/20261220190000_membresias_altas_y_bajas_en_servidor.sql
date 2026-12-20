-- ─────────────────────────────────────────────────────────────────────────────
-- Membresías: el alta, las bajas y los cambios de cuota, decididos en la base
-- (20-dic-2026). Correcciones de la revisión independiente de #3192, sobre las
-- funciones ya en vigor (20261220130000…180000 NO se editan: ya están aplicadas).
--
-- 1) `asignar_plan_completo`:
--    · con una cuota mensual PAUSADA no se asigna otra mensual → CUOTA_PAUSADA;
--    · lo que se da de baja tiene que ser EXACTAMENTE las suscripciones activas de
--      la clienta que no conservan saldo (nunca dos cuotas activas por una ficha
--      desfasada) → PLAN_ANTERIOR_CAMBIADO; una cuota cobrada por Stripe no se
--      cancela aquí → CUOTA_STRIPE;
--    · la matrícula 'NO' es solo de una cortesía, y una cortesía no lleva recibo;
--    · candados en un único orden: clienta → estudio (capacidad) → lo demás;
--    · el cupo con `tarifa_altas_exigir` (la misma regla, sin duplicarla);
--    · un id que existe en otro estudio no se trata como reintento.
-- 2) `cambiar_cuota_al_renovar`: mismo orden de candados, rechaza cortesías y
--    comprueba la capacidad del estudio con la cuota nueva ya contada.
-- 3) `cambiar_cuota_con_diferencia`: rechaza cortesías (parche con ancla exacta).
-- 4) Suscripciones: las altas solo las crea el servidor. Desde el panel, una que ya
--    existe no cambia de clienta, plan ni Stripe, no gana sesiones (salvo al
--    reactivarla), su fecha queda en la ventana de la pantalla y no se reactiva una
--    segunda cuota mensual. Una cortesía no se alarga (sí se puede acortar).
--    `cambiar_cuota_con_diferencia` toma los candados en el mismo orden.
-- 6) La matrícula del alta cuenta también una venta de la Caja aún sin entregar.
-- 5) `registrar_venta_pos`: bloquea a la clienta antes de decidir la matrícula,
--    con el mismo candado que el alta del panel (parche con ancla exacta).
--
-- Re-ejecutable. Despliegue: aplicar ANTES de la app de este PR (que calcula el
-- importe del alta en el servidor y entiende los códigos nuevos).
-- Reversión: ver la descripción del PR.
-- ─────────────────────────────────────────────────────────────────────────────

set lock_timeout = '5s';

-- ── 1) Alta completa ────────────────────────────────────────────────────────
create or replace function public.asignar_plan_completo(
  p_studio_id text,
  p_socio_id text,
  p_suscripcion jsonb,
  p_recibo_cuota jsonb,
  p_matricula text,
  p_matricula_recibo_id text,
  p_cancelar text[],
  p_auditoria jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cols text;
  v_plan public.planes_tarifa%rowtype;
  v_sus_id text := p_suscripcion ->> 'id';
  v_primera boolean;
  v_importe_matricula numeric := 0;
  v_canceladas int;
  v_cancelar text[] := coalesce(p_cancelar, '{}');
  v_anulados jsonb := '[]'::jsonb;
  v_pendientes text[];
  v_estudio_existente text;
  v_esperadas text[];
begin
  if p_matricula is null or p_matricula not in ('COBRAR_SI_TOCA', 'EXIMIR', 'NO') then
    raise exception 'modo de matrícula no válido' using errcode = '22023';
  end if;
  if jsonb_typeof(p_suscripcion) is distinct from 'object' or coalesce(v_sus_id, '') = ''
     or p_suscripcion ->> 'studio_id' is distinct from p_studio_id
     or p_suscripcion ->> 'socio_id' is distinct from p_socio_id
     or p_suscripcion ->> 'estado' is distinct from 'ACTIVA' then
    raise exception 'suscripción no válida' using errcode = '22023';
  end if;
  if p_recibo_cuota is not null and (
       jsonb_typeof(p_recibo_cuota) is distinct from 'object'
       or p_recibo_cuota ->> 'studio_id' is distinct from p_studio_id
       or p_recibo_cuota ->> 'socio_id' is distinct from p_socio_id
       or p_recibo_cuota ->> 'suscripcion_id' is distinct from v_sus_id
       or p_recibo_cuota ->> 'estado' is distinct from 'PENDIENTE'
       or coalesce((p_recibo_cuota ->> 'importe')::numeric, 0) <= 0) then
    raise exception 'recibo de la cuota no válido' using errcode = '22023';
  end if;
  if p_auditoria is null or (
       jsonb_typeof(p_auditoria) is distinct from 'object'
       or p_auditoria ->> 'tabla' is distinct from 'suscripciones'
       or p_auditoria ->> 'fila_id' is distinct from v_sus_id
       or p_auditoria ->> 'studio_id' is distinct from p_studio_id
       or p_auditoria ->> 'socio_id' is distinct from p_socio_id
       or coalesce(p_auditoria -> 'contexto' ->> 'accion', '') = '') then
    raise exception 'la auditoría no corresponde a la suscripción' using errcode = '22023';
  end if;
  if v_sus_id = any(v_cancelar) then
    raise exception 'no se puede dar de baja el plan que se asigna' using errcode = '22023';
  end if;
  -- La matrícula 'NO' es la de una cortesía y solo la suya; y una cortesía no lleva recibo.
  if (p_matricula = 'NO') is distinct from coalesce((p_suscripcion ->> 'es_cortesia')::boolean, false)
     or (p_matricula = 'NO' and p_recibo_cuota is not null) then
    raise exception 'modo de matrícula no válido' using errcode = '22023';
  end if;

  -- Candado sobre la clienta: dos altas a la vez se serializan (la matrícula, una vez).
  perform 1 from public.socios where id = p_socio_id and studio_id = p_studio_id for update;
  if not found then
    raise exception 'SOCIA_NO_ENCONTRADA' using errcode = 'P0002';
  end if;
  -- Y el del estudio, ANTES de tocar ninguna suscripción ni tarifa (ver cabecera).
  perform pg_advisory_xact_lock(hashtextextended('capacidad:' || p_studio_id, 0));

  -- Reintento de un alta ya guardada: DUPLICADO antes que nada (ver cabecera). Un id
  -- de otro estudio no es un reintento: no se dice que existe.
  select s.studio_id into v_estudio_existente from public.suscripciones s where s.id = v_sus_id;
  if found then
    if v_estudio_existente = p_studio_id then
      raise exception 'DUPLICADO' using errcode = '23505';
    end if;
    raise exception 'suscripción no válida' using errcode = '22023';
  end if;

  select * into v_plan from public.planes_tarifa
   where id = p_suscripcion ->> 'plan_id' and studio_id = p_studio_id;
  if not found or v_plan.activo is not true then
    raise exception 'PLAN_NO_VALIDO' using errcode = 'P0001';
  end if;

  -- ¿Primer plan de pago? Misma condición que `registrar_venta_pos` (20261220140000).
  v_primera := not exists (
    select 1 from public.suscripciones s
      left join public.planes_tarifa pt on pt.id = s.plan_id
     where s.studio_id = p_studio_id and s.socio_id = p_socio_id
       and (pt.id is null or (not pt.es_prueba and pt.tipo <> 'PUNTUAL' and not s.es_cortesia)))
    -- Una venta de la Caja con un plan de pago aún sin entregar (cobrada o esperando el
    -- cobro con tarjeta) ya decidió la matrícula: la suscripción llega después, en otra
    -- transacción, y el alta del panel no debe cobrarla otra vez.
    and not exists (
    select 1 from public.ventas_pos v
      join public.ventas_pos_lineas l on l.venta_id = v.id
      join public.planes_tarifa pt on pt.id = l.referencia_id
     where v.studio_id = p_studio_id and v.socio_id = p_socio_id
       and v.estado in ('PAGADA', 'PENDIENTE_PAGO')
       and l.tipo = 'PLAN' and l.suscripcion_id is null
       and not pt.es_prueba and pt.tipo <> 'PUNTUAL');
  -- Una cuota PAUSADA vuelve a estar activa al reanudarse: con otra mensual nueva
  -- quedarían dos y la renovación cobraría las dos. Antes, se reanuda o se da de baja.
  if v_plan.tipo = 'MENSUAL' and exists (
       select 1 from public.suscripciones s join public.planes_tarifa pt on pt.id = s.plan_id
        where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'PAUSADA' and pt.tipo = 'MENSUAL') then
    raise exception 'CUOTA_PAUSADA' using errcode = 'P0001';
  end if;
  if p_matricula = 'EXIMIR' and not (v_primera and coalesce(v_plan.matricula, 0) > 0) then
    raise exception 'NADA_QUE_EXIMIR' using errcode = 'P0001';
  end if;

  -- Lo que se da de baja: nunca saldo ya pagado (bono con sesiones, clase suelta)...
  if exists (
    select 1 from public.suscripciones s join public.planes_tarifa pt on pt.id = s.plan_id
     where s.id = any(v_cancelar) and s.studio_id = p_studio_id and s.socio_id = p_socio_id
       and (pt.tipo = 'PUNTUAL' or (pt.tipo = 'BONO' and coalesce(s.sesiones_restantes, 0) > 0))) then
    raise exception 'SALDO_EN_PLAN_ANTERIOR' using errcode = 'P0001';
  end if;
  -- ...y EXACTAMENTE sus activas sin saldo (ver cabecera): ni una más ni una menos.
  select coalesce(array_agg(s.id order by s.id), '{}') into v_esperadas
    from public.suscripciones s left join public.planes_tarifa pt on pt.id = s.plan_id
   where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
     and not coalesce(pt.tipo = 'PUNTUAL' or (pt.tipo = 'BONO' and coalesce(s.sesiones_restantes, 0) > 0), false);
  if v_esperadas is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(v_cancelar) as x) then
    raise exception 'PLAN_ANTERIOR_CAMBIADO' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.suscripciones s
              where s.id = any(v_cancelar) and s.studio_id = p_studio_id and s.stripe_subscription_id is not null) then
    raise exception 'CUOTA_STRIPE' using errcode = 'P0001';
  end if;
  if cardinality(v_cancelar) > 0 then
    -- Los recibos pendientes de lo que se da de baja: la política del estudio puede
    -- anularlos (trigger al cancelar) y eso queda en la auditoría de este alta.
    select coalesce(array_agg(r.id), '{}') into v_pendientes from public.recibos r
     where r.suscripcion_id = any(v_cancelar) and r.studio_id = p_studio_id and r.estado = 'PENDIENTE';
    update public.suscripciones set estado = 'CANCELADA'
     where id = any(v_cancelar) and studio_id = p_studio_id and socio_id = p_socio_id and estado = 'ACTIVA';
    get diagnostics v_canceladas = row_count;
    if v_canceladas <> cardinality(v_cancelar) then
      raise exception 'PLAN_ANTERIOR_CAMBIADO' using errcode = 'P0001';
    end if;
    select coalesce(jsonb_agg(r.id), '[]'::jsonb) into v_anulados from public.recibos r
     where r.id = any(v_pendientes) and r.estado = 'ANULADO';
  end if;

  -- Cupo de altas de la tarifa (lo de `tarifa_altas_trg_alta` con el JWT del personal),
  -- con el candado del estudio ya cogido arriba.
  perform public.tarifa_altas_exigir(v_plan.id, p_studio_id);

  -- La suscripción (columnas que trae; las demás, su valor por defecto).
  select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_suscripcion) as t(k);
  execute format('insert into public.suscripciones (%s) select %s from jsonb_populate_record(null::public.suscripciones, $1)', v_cols, v_cols)
    using p_suscripcion;
  -- Con la nueva ya contada: si no cabe, se deshace todo (`capacidad_trg_bloqueo` con JWT).
  if coalesce(v_plan.controla_capacidad, false) then
    perform public.capacidad_exigir(v_plan.id, p_studio_id, null, false);
  end if;

  if p_recibo_cuota is not null then
    select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_recibo_cuota) as t(k);
    execute format('insert into public.recibos (%s) select %s from jsonb_populate_record(null::public.recibos, $1)', v_cols, v_cols)
      using p_recibo_cuota;
  end if;

  -- Matrícula: recibo APARTE y sin suscripción (no es de ningún ciclo).
  if p_matricula = 'COBRAR_SI_TOCA' and v_primera and coalesce(v_plan.matricula, 0) > 0 then
    if coalesce(p_matricula_recibo_id, '') !~ '^rec-[A-Za-z0-9_-]{4,120}$' then
      raise exception 'id del recibo de matrícula no válido' using errcode = '22023';
    end if;
    v_importe_matricula := public.reservar_matricula(v_plan.id, p_studio_id);
    if v_importe_matricula > 0 then
      insert into public.recibos
        (id, studio_id, socio_id, suscripcion_id, concepto, importe, estado,
         fecha_vencimiento, fecha_cobro, fecha_devolucion, intentos_reintento)
      values
        (p_matricula_recibo_id, p_studio_id, p_socio_id, null, 'Matrícula — ' || v_plan.nombre, v_importe_matricula, 'PENDIENTE',
         (p_suscripcion ->> 'fecha_inicio')::date, null, null, 0);
    end if;
  end if;

  -- La auditoría del alta, con lo que decidió la base (matrícula) y lo que se dio de
  -- baja. Va en la misma transacción: sin ella no hay alta. (El trigger de auditoría
  -- de la base solo registra sesiones del navegador; esto es su relevo con actor.)
  p_auditoria := jsonb_set(p_auditoria, '{despues}',
    coalesce(p_auditoria -> 'despues', '{}'::jsonb) || jsonb_build_object(
      'importe_matricula', v_importe_matricula,
      'recibo_matricula_id', case when v_importe_matricula > 0 then p_matricula_recibo_id end,
      'recibo_cuota_id', p_recibo_cuota ->> 'id',
      'importe_cuota', (p_recibo_cuota ->> 'importe')::numeric,
      'canceladas', to_jsonb(v_cancelar),
      'recibos_anulados', v_anulados));
  select string_agg(quote_ident(t.k), ', ') into v_cols from jsonb_object_keys(p_auditoria) as t(k);
  execute format('insert into public.auditoria_estudio (%s) select %s from jsonb_populate_record(null::public.auditoria_estudio, $1)', v_cols, v_cols)
    using p_auditoria;

  return jsonb_build_object(
    'importe_matricula', v_importe_matricula,
    'recibo_matricula_id', case when v_importe_matricula > 0 then p_matricula_recibo_id end,
    'matricula_eximida', p_matricula = 'EXIMIR');
end;
$function$;

revoke all on function public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb) from public;
revoke all on function public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb) from anon;
revoke all on function public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb) from authenticated;
grant execute on function public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb) to service_role;

do $verifica$
declare
  f constant regprocedure := 'public.asignar_plan_completo(text, text, jsonb, jsonb, text, text, text[], jsonb)'::regprocedure;
begin
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
    raise exception 'asignar_plan_completo es ejecutable desde el cliente';
  end if;
  if not has_function_privilege('service_role', f, 'EXECUTE') then
    raise exception 'asignar_plan_completo no es ejecutable por service_role';
  end if;
end
$verifica$;

-- ── 2) Cambiar la cuota al renovar ───────────────────────────────────────────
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

-- ── 3) Cambiar la cuota cobrando la diferencia: sin cortesías ──────────────
do $$
declare
  v_def text;
  c_antes constant text := E'     or coalesce(v_plan.periodicidad_meses, 1) <> 1 then\n    raise exception \'plan nuevo no válido\' using errcode = \'P0001\';\n  end if;\n';
  c_ahora constant text := c_antes || E'  -- Una cortesía no se cambia a una cuota de pago heredando su periodo.\n  if v_actual.es_cortesia then\n    raise exception \'la cuota es una cortesía\' using errcode = \'P0001\';\n  end if;\n';
  v_veces int;
begin
  v_def := pg_get_functiondef('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure);
  if position('la cuota es una cortesía' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de cambiar_cuota_con_diferencia (cortesía): se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;


do $$
declare
  v_def text;
  c_antes constant text := E'  -- Candado sobre la cuota que se cambia: dos peticiones a la vez se serializan.\n';
  c_ahora constant text := E'  -- Candados en el mismo orden que `asignar_plan_completo`: la clienta, el estudio\n  -- (capacidad) y después la cuota y las tarifas.\n  perform 1 from public.socios where id = p_socio_id and studio_id = p_studio_id for update;\n  perform pg_advisory_xact_lock(hashtextextended(\'capacidad:\' || p_studio_id, 0));\n' || c_antes;
  v_veces int;
begin
  v_def := pg_get_functiondef('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure);
  if position('Candados en el mismo orden que `asignar_plan_completo`' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de cambiar_cuota_con_diferencia (candados): se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;

-- ── 4) Suscripciones: altas solo por servidor; la cortesía, intocable ───────
create or replace function public.suscripciones_cortesia_solo_servidor()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.es_cortesia)
     or (tg_op = 'UPDATE' and new.es_cortesia is distinct from old.es_cortesia) then
    -- PostgREST entra como `authenticated`/`anon`; el servidor, como `service_role`;
    -- las funciones SECURITY DEFINER, como su dueña. Solo las dos primeras se frenan.
    if current_user in ('authenticated', 'anon') then
      raise exception 'CORTESIA_SOLO_SERVIDOR' using errcode = '42501';
    end if;
  end if;
  -- Una cortesía no pasa a ser de pago desde el navegador: quitarle la baja al
  -- vencer («Deshacer») o reactivarla haría que la renovación la cobrara sin
  -- matrícula y seguiría contando como «sin plan de pago». Para seguir, se le
  -- asigna un plan de pago (que es cuando se cobra la matrícula).
  -- Tampoco se alarga ni se cambia de plan desde el navegador (seguiría sin cobrarse).
  if tg_op = 'UPDATE' and old.es_cortesia and current_user in ('authenticated', 'anon')
     and ((old.baja_al_vencer and not coalesce(new.baja_al_vencer, false))
          or (old.estado = 'CANCELADA' and new.estado is distinct from 'CANCELADA')
          or new.plan_id is distinct from old.plan_id
          or (new.fecha_fin is distinct from old.fecha_fin
              and (new.fecha_fin is null or old.fecha_fin is null or new.fecha_fin > old.fecha_fin))) then
    raise exception 'CORTESIA_NO_SE_RENUEVA' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function public.suscripciones_cortesia_solo_servidor() from public, anon, authenticated;

drop trigger if exists trg_suscripciones_cortesia_solo_servidor on public.suscripciones;
create trigger trg_suscripciones_cortesia_solo_servidor
  before insert or update of es_cortesia, baja_al_vencer, estado, plan_id, fecha_fin on public.suscripciones
  for each row execute function public.suscripciones_cortesia_solo_servidor();

-- El personal ya no da de alta suscripciones con su JWT: el panel las crea en el
-- servidor (`asignar_plan_completo`, con recibo, matrícula, permiso de cortesía y
-- auditoría). Con el INSERT abierto, cualquiera que mueva dinero (también recepción sin
-- el permiso de cortesías) podía crear por la API un plan sin recibo ni auditoría:
-- una cortesía encubierta que además contaría como «plan de pago» para la matrícula.
-- Las demás vías (TPV, checkout, importación, clase suelta) ya escriben con service_role.
drop policy if exists suscripciones_escritura_insert on public.suscripciones;

-- Desde el panel (JWT del personal) una suscripción que ya existe solo se cancela, se
-- programa o quita su baja, se reactiva o se le mueve la fecha de renovación dentro de
-- la ventana de la pantalla. No cambia de clienta, plan, estudio, inicio o Stripe, no
-- gana sesiones (salvo al reactivarla, con las de su plan) y no queda una segunda cuota
-- mensual activa. Lo demás lo hace el servidor (service_role) o las funciones de la base.
create or replace function public.suscripciones_panel_limites()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_plan public.planes_tarifa%rowtype;
  v_reactiva boolean;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.studio_id is distinct from old.studio_id or new.socio_id is distinct from old.socio_id
     or new.plan_id is distinct from old.plan_id or new.fecha_inicio is distinct from old.fecha_inicio
     or new.stripe_subscription_id is distinct from old.stripe_subscription_id then
    raise exception 'SUSCRIPCION_SOLO_SERVIDOR' using errcode = '42501';
  end if;
  select * into v_plan from public.planes_tarifa where id = new.plan_id and studio_id = new.studio_id;
  v_reactiva := old.estado = 'CANCELADA' and new.estado in ('ACTIVA', 'PAUSADA');
  if coalesce(new.sesiones_restantes, 0) > coalesce(old.sesiones_restantes, 0)
     and not (v_reactiva and new.sesiones_restantes <= coalesce(v_plan.sesiones, 1)) then
    raise exception 'SUSCRIPCION_SOLO_SERVIDOR' using errcode = '42501';
  end if;
  if new.fecha_fin is distinct from old.fecha_fin and new.fecha_fin is not null
     and (new.fecha_fin < public.hoy_estudio() or new.fecha_fin > public.hoy_estudio() + 400) then
    raise exception 'FECHA_FUERA_DE_PLAZO' using errcode = '42501';
  end if;
  if v_reactiva and v_plan.tipo = 'MENSUAL' and exists (
       select 1 from public.suscripciones s join public.planes_tarifa pt on pt.id = s.plan_id
        where s.studio_id = new.studio_id and s.socio_id = new.socio_id and s.id <> new.id
          and s.estado in ('ACTIVA', 'PAUSADA') and pt.tipo = 'MENSUAL') then
    raise exception 'CUOTA_DUPLICADA' using errcode = '42501';
  end if;
  return new;
end
$$;

revoke all on function public.suscripciones_panel_limites() from public, anon, authenticated;

drop trigger if exists trg_suscripciones_panel_limites on public.suscripciones;
create trigger trg_suscripciones_panel_limites
  before update on public.suscripciones
  for each row execute function public.suscripciones_panel_limites();

-- ── 5) TPV: candado sobre la clienta antes de decidir la matrícula ──────────
do $$
declare
  f constant regprocedure := 'public.registrar_venta_pos(text,text,text,jsonb,text,numeric,text,text,text,uuid,text,numeric,text,text,text,numeric,boolean)'::regprocedure;
  v_def text;
  c_antes constant text := E'        v_matricula_evaluada := true;\n';
  c_ahora constant text := c_antes || E'        -- El mismo candado sobre la clienta que `asignar_plan_completo`: una venta en la\n        -- Caja y un alta en el panel a la vez no ven las dos «primer plan».\n        PERFORM 1 FROM public.socios WHERE id = p_socio_id AND studio_id = p_studio_id FOR UPDATE;\n';
  v_veces int;
begin
  v_def := pg_get_functiondef(f);
  if position('PERFORM 1 FROM public.socios WHERE id = p_socio_id AND studio_id = p_studio_id FOR UPDATE' in v_def) > 0 then return; end if;
  v_veces := (length(v_def) - length(replace(v_def, c_antes, ''))) / length(c_antes);
  if v_veces <> 1 then
    raise exception 'parche de registrar_venta_pos (candado): se esperaba 1 coincidencia y hay %', v_veces;
  end if;
  execute replace(v_def, c_antes, c_ahora);
end $$;

-- ── Verificación final (no se fía de los comentarios) ───────────────────────
do $verifica$
declare
  r constant regprocedure := 'public.registrar_venta_pos(text,text,text,jsonb,text,numeric,text,text,text,uuid,text,numeric,text,text,text,numeric,boolean)'::regprocedure;
  d constant regprocedure := 'public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)'::regprocedure;
begin
  if position('FROM public.socios WHERE id = p_socio_id AND studio_id = p_studio_id FOR UPDATE' in pg_get_functiondef(r)) = 0 then
    raise exception 'registrar_venta_pos sin candado sobre la clienta';
  end if;
  if has_function_privilege('anon', r, 'EXECUTE') or has_function_privilege('authenticated', r, 'EXECUTE')
     or not has_function_privilege('service_role', r, 'EXECUTE') then
    raise exception 'registrar_venta_pos con permisos cambiados';
  end if;
  if position('la cuota es una cortesía' in pg_get_functiondef(d)) = 0 then
    raise exception 'cambiar_cuota_con_diferencia sigue aceptando cortesías';
  end if;
  if has_function_privilege('anon', d, 'EXECUTE') or has_function_privilege('authenticated', d, 'EXECUTE')
     or not has_function_privilege('service_role', d, 'EXECUTE') then
    raise exception 'cambiar_cuota_con_diferencia con permisos cambiados';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'suscripciones'
              and permissive = 'PERMISSIVE' and cmd in ('INSERT', 'ALL')
              and ('authenticated' = any(roles) or 'public' = any(roles))) then
    raise exception 'el personal todavía puede insertar suscripciones con su JWT';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_suscripciones_panel_limites'
                   and tgrelid = 'public.suscripciones'::regclass) then
    raise exception 'falta el trigger de límites del panel sobre suscripciones';
  end if;
  if position('Candados en el mismo orden que `asignar_plan_completo`' in pg_get_functiondef(d)) = 0 then
    raise exception 'cambiar_cuota_con_diferencia sin el orden de candados';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_suscripciones_cortesia_solo_servidor'
                   and tgrelid = 'public.suscripciones'::regclass) then
    raise exception 'falta el trigger de las cortesías';
  end if;
end
$verifica$;
