-- ─────────────────────────────────────────────────────────────────────────────
-- Asignar un plan desde el panel, TODO O NADA, en el servidor (20-dic-2026).
--
-- Antes el navegador encadenaba hasta cinco escrituras sueltas: la suscripción, el
-- recibo de la cuota, la reserva y el recibo de la matrícula, la baja del plan
-- anterior y (cortesía / matrícula eximida) la auditoría. Un fallo a medias dejaba
-- dinero sin rastro: un plan sin su recibo, dos cuotas activas, una exención sin alta
-- o una cortesía sin auditar. Aquí es una transacción: o queda todo, o nada,
-- incluida la auditoría del alta (quién, qué plan, qué recibos, qué se dio de baja).
--
-- Y la MATRÍCULA la decide la base, bajo candado sobre la clienta, con la misma
-- regla que el TPV (`registrar_venta_pos`): la tiene que pagar quien no ha tenido
-- ningún plan de pago (ni prueba, ni clase suelta, ni cortesía cuentan; un plan
-- borrado sí cuenta). Dos altas a la vez se serializan y solo la primera la cobra.
--   · p_matricula = 'COBRAR_SI_TOCA' → alta normal; el importe final lo decide
--     `reservar_matricula` (promoción de matrícula gratis);
--   · 'EXIMIR' → solo si de verdad tocaba (si no, NADA_QUE_EXIMIR) y con auditoría;
--   · 'NO'     → cortesía: ni se cobra ni gasta la promoción ni cuenta como primer plan.
--
-- Quién puede, el motivo, los importes y las filas los arma y valida el servidor
-- (`lib/billing/cortesia-servidor.ts` → `asignarPlan`). Esta función revalida aquí lo
-- que es dinero: que todo es de esta clienta y este estudio, que el recibo es de la
-- suscripción nueva y nace PENDIENTE, y que lo que se da de baja sigue ACTIVO y no
-- es un bono con saldo ni una clase suelta. Solo service_role.
--
-- CUPO Y CAPACIDAD: los triggers de suscripciones solo frenan escrituras con el JWT
-- del personal (con service_role dan por hecho que el dinero ya entró). Esta función
-- escribe como service_role, así que los aplica ella misma, igual que se aplicaban al
-- alta desde el navegador: cupo de altas de la tarifa y capacidad del estudio.
--
-- REINTENTOS: si la suscripción ya existe (la respuesta del primer intento se perdió)
-- se responde DUPLICADO (23505) ANTES de cualquier otra comprobación, para que el
-- servidor devuelva lo hecho en lugar de un «ya no toca» que invitaría a repetir.
--
-- LO QUE SE DA DE BAJA lo decide la base, no la pantalla: bajo el candado, las ACTIVAS
-- de la clienta que no conservan saldo (ni bono con sesiones ni clase suelta) tienen
-- que ser EXACTAMENTE las que pide la petición. Con la ficha desfasada (otra pestaña,
-- otra persona) no se guarda nada (PLAN_ANTERIOR_CAMBIADO): nunca dos cuotas activas.
-- Una cuota cobrada por Stripe no se da de baja aquí (Stripe seguiría cobrando).
--
-- CANDADOS, siempre en este orden en las funciones de membresías: la clienta, el del
-- estudio (capacidad) y, después, las suscripciones y la tarifa. Dar de baja dispara
-- triggers que bloquean la tarifa antigua; con el del estudio ya cogido no se cruzan.
-- ─────────────────────────────────────────────────────────────────────────────

-- La versión anterior (solo en esta rama, nunca aplicada en remoto) queda sustituida.
drop function if exists public.insertar_suscripcion_con_auditoria(jsonb, jsonb);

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
       and (pt.id is null or (not pt.es_prueba and pt.tipo <> 'PUNTUAL' and not s.es_cortesia)));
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
