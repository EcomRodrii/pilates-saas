-- Máximo de clases AL MES en las cuotas mensuales (`planes_tarifa.limite_mensual`).
--
-- Pedido por un estudio: una cuota de «1 clase a la semana» no deja a las alumnas a turnos adelantar una clase
-- cuando saben que otra semana no vienen, y sin tope semanal nada frena que vengan a más de las contratadas al
-- mes. Decisiones del fundador (cerradas): el mes es el NATURAL en hora de Madrid (del día 1 al último), una
-- recuperación NO paga lo que pasa del tope mensual (si no, serían una vía para superar lo contratado) y se
-- combina con el semanal (los dos son opcionales).
--
-- Una sola regla, `calcular_excede_limite_mensual`, y la llaman las cuatro funciones que deciden una plaza:
-- `evaluar_reserva` (y por ella `reservar_plaza`: app, /reservar, widget, API y mostrador),
-- `resolver_reserva_pendiente`, `promocionar_siguiente_espera` y `aceptar_oferta_lista_espera`. Va ANTES que el
-- semanal en todas: el semanal puede pagarlo una recuperación y el mensual no, y si se mirara después, el
-- semanal habría consumido una recuperación para un rechazo que luego no se puede evitar.
--
-- No toca las plazas fijas (`materializar_plazas_fijas_interno` es un derecho preaprobado a propósito) ni el
-- código de ninguna otra función. Mismas firmas que las vigentes: `create or replace` conserva los grants, y se
-- comprueban al final.

alter table public.planes_tarifa
  add column if not exists limite_mensual integer;

-- Solo una cuota MENSUAL tiene «máximo al mes»: un bono ya lleva su número de sesiones. Nacen todas a NULL
-- (sin máximo), así que el CHECK no puede rechazar ninguna fila existente.
alter table public.planes_tarifa
  add constraint planes_tarifa_limite_mensual_valido
  check (limite_mensual is null or (limite_mensual > 0 and tipo = 'MENSUAL'));

comment on column public.planes_tarifa.limite_mensual is
  'Máximo de clases por mes natural (hora de Madrid) de una cuota MENSUAL. NULL = sin máximo. Lo aplica calcular_excede_limite_mensual; una recuperación no paga lo que lo supera.';

-- ¿Esta reserva superaría el máximo mensual de alguna cuota ACTIVA de la socia que cubre la clase?
-- Cuenta lo mismo que el tope semanal (confirmada, asistida y no-show de clases no canceladas, de los tipos que
-- cubre la cuota) dentro del mes de la clase. Con varias cuotas aplicables manda el máximo más estricto.
create or replace function public.calcular_excede_limite_mensual(
  p_studio_id text, p_socio_id text, p_tipo_clase_id text, p_inicio timestamp with time zone)
returns boolean
language plpgsql
stable
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_limite int;
  v_plan text;
  v_mes_ini timestamptz;
  v_mes_fin timestamptz;
  v_mes int;
begin
  if p_inicio is null then
    return false;
  end if;

  select p.id, p.limite_mensual into v_plan, v_limite
    from public.suscripciones as s
    join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
   where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
     and p.tipo = 'MENSUAL'
     and p.limite_mensual is not null
     and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
     and public.plan_cubre_tipo_clase(p.id, p_tipo_clase_id)
   order by p.limite_mensual asc, p.id collate "C"
   limit 1;
  if v_limite is null then
    return false;
  end if;

  -- El mes de la CLASE, en hora de Madrid (nunca el de UTC: una clase de las 00:30 del día 1 es del mes nuevo).
  v_mes_ini := date_trunc('month', p_inicio at time zone 'Europe/Madrid') at time zone 'Europe/Madrid';
  v_mes_fin := (date_trunc('month', p_inicio at time zone 'Europe/Madrid') + interval '1 month') at time zone 'Europe/Madrid';

  select count(*) into v_mes
    from public.reservas as r
    join public.sesiones as ss on ss.id = r.sesion_id
   where r.socio_id = p_socio_id and r.studio_id = p_studio_id
     and r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')
     and coalesce(ss.cancelada, false) = false
     and ss.inicio >= v_mes_ini
     and ss.inicio <  v_mes_fin
     and public.plan_cubre_tipo_clase(v_plan, ss.tipo_clase_id);

  return v_mes >= v_limite;
end;
$function$;

-- Solo el servidor (ver «REVOKE FROM PUBLIC no basta»: los tres pasos explícitos).
revoke all on function public.calcular_excede_limite_mensual(text, text, text, timestamp with time zone) from public;
revoke all on function public.calcular_excede_limite_mensual(text, text, text, timestamp with time zone) from anon;
revoke all on function public.calcular_excede_limite_mensual(text, text, text, timestamp with time zone) from authenticated;
grant execute on function public.calcular_excede_limite_mensual(text, text, text, timestamp with time zone) to service_role;

-- ── evaluar_reserva ──────────────────────────────────────────────────────────────────────────────────────────
-- Misma versión vigente (20261127130000); solo se añade el tope mensual antes del semanal.
create or replace function public.evaluar_reserva(p_studio_id text, p_sesion_id text, p_socio_id text, p_opciones jsonb default '{}'::jsonb)
 returns jsonb
 language plpgsql
 stable
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_permite_espera boolean := coalesce((p_opciones ->> 'permite_lista_espera')::boolean, true);
  v_requiere_aprobacion boolean := coalesce((p_opciones ->> 'requiere_aprobacion')::boolean, false);
  v_spot_id text := nullif(p_opciones ->> 'spot_id', '');
  v_saltar_impago boolean := coalesce((p_opciones ->> 'saltar_gate_impago')::boolean, false);
  v_exigir_entitlement boolean := coalesce((p_opciones ->> 'exigir_entitlement')::boolean, true);
  v_aplicar_max_por_dia boolean := coalesce((p_opciones ->> 'aplicar_max_por_dia')::boolean, false);
  v_inicio timestamptz;
  v_fin timestamptz;
  v_sala_id text;
  v_instructor_id text;
  v_tipo_clase_id text;
  v_requiere_autorizacion boolean;
  v_bloquea_impago boolean;
  v_ofertas_reservan boolean;
  v_aforo int;
  v_ocupadas int;
  v_espera int;
  v_estado text;
  v_pos int;
  v_max_por_dia int;
  v_reservas_dia int;
  v_spot_sala_id text;
  v_spot_activo boolean;
  v_spot_existe boolean;
  v_spot_ocupado text;
  v_excede_total boolean := false;
  v_excede_tipo boolean := false;
  v_recuperacion text;
  v_paga_recuperacion_sin_plan text;
  v_bono text;
  v_cuota text;
  v_pagador jsonb := jsonb_build_object('origen', 'ninguno');
begin
  if not public.es_llamada_servicio() and p_studio_id is distinct from public.current_studio_id() then
    return jsonb_build_object('puede', false, 'codigo', 'no-autorizado', 'detalle', 'NO_AUTORIZADO');
  end if;
  if not exists (select 1 from public.socios as so where so.id = p_socio_id and so.studio_id = p_studio_id) then
    return jsonb_build_object('puede', false, 'codigo', 'no-autorizado', 'detalle', 'NO_AUTORIZADO');
  end if;

  select ss.inicio, ss.fin, ss.instructor_id, ss.sala_id, ss.tipo_clase_id
    into v_inicio, v_fin, v_instructor_id, v_sala_id, v_tipo_clase_id
    from public.sesiones as ss
   where ss.id = p_sesion_id and ss.studio_id = p_studio_id;
  if not found then
    return jsonb_build_object('puede', false, 'codigo', 'sesion-no-encontrada', 'detalle', 'SESION_NO_ENCONTRADA');
  end if;

  if public.fecha_en_cierre(p_studio_id, (v_inicio at time zone 'Europe/Madrid')::date) then
    return jsonb_build_object('puede', false, 'codigo', 'estudio-cerrado', 'detalle', 'ESTUDIO_CERRADO');
  end if;

  if not v_saltar_impago and public.current_rol() is null then
    select coalesce(st.bloquear_reserva_impago, false) into v_bloquea_impago
      from public.studios as st where st.id = p_studio_id;
    if v_bloquea_impago and public.socio_tiene_impago(p_studio_id, p_socio_id) then
      return jsonb_build_object('puede', false, 'codigo', 'impago', 'detalle', 'RESERVA_BLOQUEADA_IMPAGO');
    end if;
  end if;

  if public.current_rol() = 'INSTRUCTOR' and v_instructor_id is distinct from public.current_instructor_id() then
    return jsonb_build_object('puede', false, 'codigo', 'no-autorizado', 'detalle', 'NO_AUTORIZADO');
  end if;

  if v_tipo_clase_id is not null then
    select tc.requiere_autorizacion into v_requiere_autorizacion
      from public.tipos_clase as tc
     where tc.id = v_tipo_clase_id and tc.studio_id = p_studio_id;
    if coalesce(v_requiere_autorizacion, false) and not exists (
      select 1 from public.socio_tipos_clase_autorizados as a
       where a.socio_id = p_socio_id and a.tipo_clase_id = v_tipo_clase_id and a.studio_id = p_studio_id
    ) then
      return jsonb_build_object('puede', false, 'codigo', 'necesita-autorizacion', 'detalle', 'NECESITA_AUTORIZACION');
    end if;
  end if;

  if v_exigir_entitlement and v_tipo_clase_id is not null then
    if not public.socio_tiene_entitlement_activo(p_studio_id, p_socio_id, v_tipo_clase_id, public.hoy_estudio()) then
      -- Sin plan que la cubra, una recuperación la paga (la que caduca antes, no caducada). Sin ninguna, `sin-plan`.
      select rc.id into v_paga_recuperacion_sin_plan
        from public.recuperaciones as rc
       where rc.socio_id = p_socio_id and rc.studio_id = p_studio_id
         and rc.estado = 'DISPONIBLE' and rc.caduca_el >= public.hoy_estudio()
       order by rc.caduca_el asc
       limit 1;
      if v_paga_recuperacion_sin_plan is null then
        return jsonb_build_object('puede', false, 'codigo', 'sin-plan', 'detalle', 'SIN_ENTITLEMENT');
      end if;
    end if;
  end if;

  if exists (
    select 1 from public.reservas as r
     where r.sesion_id = p_sesion_id and r.socio_id = p_socio_id
       and r.estado in ('CONFIRMADA', 'LISTA_ESPERA', 'ASISTIDA', 'PENDIENTE_APROBACION')
  ) then
    return jsonb_build_object('puede', false, 'codigo', 'ya-reservada', 'detalle', 'YA_RESERVADA');
  end if;

  -- Gate opcional para reserva pública de alumna. `reservar_plaza_con_max_diario`
  -- toma antes el advisory lock por socia y hace esta evaluación en una sentencia
  -- nueva; así dos clases distintas del mismo día no pueden superar el límite.
  -- El resto de canales no pasa esta opción y conserva su comportamiento actual.
  if v_aplicar_max_por_dia then
    select st.reserva_max_por_dia into v_max_por_dia
      from public.studios as st where st.id = p_studio_id;
    if v_max_por_dia is not null then
      select count(*)::int into v_reservas_dia
        from public.reservas as r
        join public.sesiones as s on s.id = r.sesion_id and s.studio_id = r.studio_id
       where r.studio_id = p_studio_id
         and r.socio_id = p_socio_id
         and r.sesion_id <> p_sesion_id
         and r.estado <> 'CANCELADA'
         and not coalesce(s.cancelada, false)
         and (s.inicio at time zone 'Europe/Madrid')::date = (v_inicio at time zone 'Europe/Madrid')::date;
      if v_reservas_dia >= v_max_por_dia then
        return jsonb_build_object(
          'puede', false,
          'codigo', 'max-por-dia',
          'detalle', 'MAX_POR_DIA',
          'max_por_dia', jsonb_build_object('tiene', v_reservas_dia, 'maximo', v_max_por_dia)
        );
      end if;
    end if;
  end if;

  if v_spot_id is not null then
    select true, sp.sala_id, coalesce(sp.activo, true) into v_spot_existe, v_spot_sala_id, v_spot_activo
      from public.spots as sp
     where sp.id = v_spot_id and sp.studio_id = p_studio_id;
    if v_spot_existe is not true or v_spot_sala_id is distinct from v_sala_id then
      return jsonb_build_object('puede', false, 'codigo', 'spot-no-disponible', 'detalle', 'SPOT_NO_PERTENECE_A_LA_SALA');
    end if;
    if not v_spot_activo then
      return jsonb_build_object('puede', false, 'codigo', 'spot-no-disponible', 'detalle', 'SPOT_NO_DISPONIBLE');
    end if;
    select r.id into v_spot_ocupado
      from public.reservas as r
     where r.sesion_id = p_sesion_id and r.spot_id = v_spot_id and r.estado in ('CONFIRMADA', 'ASISTIDA')
     limit 1;
    if v_spot_ocupado is not null then
      return jsonb_build_object('puede', false, 'codigo', 'spot-ocupado', 'detalle', 'SPOT_OCUPADO');
    end if;
  end if;

  if v_requiere_aprobacion then
    v_estado := 'PENDIENTE_APROBACION';
    v_pos := null;
  else
    v_aforo := public.aforo_efectivo(p_sesion_id);
    select count(*) into v_ocupadas
      from public.reservas as r
     where r.sesion_id = p_sesion_id and r.estado in ('CONFIRMADA', 'ASISTIDA');

    -- Elección del estudio (`lista_espera_reserva_plaza_ofrecida`, de serie NO: como siempre).
    -- Con ella, una plaza que se le ha OFRECIDO a alguien de la lista de espera y sigue dentro
    -- de su plazo cuenta como ocupada para quien llega ahora: no se la lleva quien reserva en
    -- ese momento, y la oferta se puede aceptar. Sin ella, la ofrecida está libre y la primera
    -- persona que reserve la toma.
    select coalesce(st.lista_espera_reserva_plaza_ofrecida, false) into v_ofertas_reservan
      from public.studios as st where st.id = p_studio_id;
    if v_ofertas_reservan then
      v_ocupadas := v_ocupadas + (
        select count(*) from public.reservas as r
         where r.sesion_id = p_sesion_id and r.estado = 'LISTA_ESPERA'
           and r.oferta_expira_en is not null and r.oferta_expira_en > now()
      );
    end if;

    -- Las plazas APARTADAS para una plataforma que vende a mano (ClassPass) no son
    -- de los canales de Tentare hasta que se liberan (`plazas_apartadas`, decisión
    -- del fundador del 7-oct-2026): la clase sale completa o a lista de espera.
    if v_aforo is not null then
      v_ocupadas := v_ocupadas + public.plazas_apartadas(p_sesion_id);
    end if;

    if v_aforo is null or v_ocupadas < v_aforo then
      v_estado := 'CONFIRMADA';
      v_pos := null;
    else
      if not v_permite_espera then
        return jsonb_build_object('puede', false, 'codigo', 'aforo-lleno', 'detalle', 'AFORO_LLENO_SIN_ESPERA');
      end if;
      select count(*) into v_espera
        from public.reservas as r
       where r.sesion_id = p_sesion_id and r.estado = 'LISTA_ESPERA';
      v_estado := 'LISTA_ESPERA';
      v_pos := v_espera + 1;
    end if;
  end if;

  -- La recuperación sin plan paga una PLAZA: en la espera o pendiente de aprobar, promocionar y aprobar volverían a
  -- pedir el plan y la saltarían.
  if v_paga_recuperacion_sin_plan is not null and v_estado <> 'CONFIRMADA' then
    return jsonb_build_object('puede', false, 'codigo', 'sin-plan', 'detalle', 'SIN_ENTITLEMENT');
  end if;

  if v_estado in ('CONFIRMADA', 'PENDIENTE_APROBACION') and v_inicio is not null and v_fin is not null then
    if public.socio_tiene_conflicto_horario(p_studio_id, p_socio_id, p_sesion_id, v_inicio, v_fin) then
      return jsonb_build_object('puede', false, 'codigo', 'conflicto-horario', 'detalle', 'CONFLICTO_HORARIO');
    end if;
  end if;

  if v_estado = 'CONFIRMADA' and v_paga_recuperacion_sin_plan is not null then
    v_pagador := jsonb_build_object('origen', 'recuperacion', 'recuperacion_id', v_paga_recuperacion_sin_plan);
  elsif v_estado = 'CONFIRMADA' then
    -- El máximo MENSUAL, antes que el semanal: ninguna recuperación lo paga.
    if public.calcular_excede_limite_mensual(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio) then
      return jsonb_build_object('puede', false, 'codigo', 'limite-mensual', 'detalle', 'LIMITE_MENSUAL');
    end if;

    select ce.excede_total, ce.excede_tipo into v_excede_total, v_excede_tipo
      from public.calcular_excede_limite_semanal(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio) as ce;

    if v_excede_total or v_excede_tipo then
      -- Mismo criterio que `intentar_consumir_recuperacion_semanal`: la que caduca antes, y no caducada.
      select rc.id into v_recuperacion
        from public.recuperaciones as rc
       where rc.socio_id = p_socio_id and rc.studio_id = p_studio_id
         and rc.estado = 'DISPONIBLE' and rc.caduca_el >= public.hoy_estudio()
       order by rc.caduca_el asc
       limit 1;
      if v_recuperacion is null then
        return jsonb_build_object(
          'puede', false,
          'codigo', case when v_excede_tipo then 'limite-semanal-actividad' else 'limite-semanal' end,
          'detalle', case when v_excede_tipo then 'LIMITE_SEMANAL_ACTIVIDAD' else 'LIMITE_SEMANAL' end,
          'tope', jsonb_build_object('excede_total', v_excede_total, 'excede_tipo', v_excede_tipo)
        );
      end if;
      v_pagador := jsonb_build_object('origen', 'recuperacion', 'recuperacion_id', v_recuperacion);
    else
      v_bono := public.elegir_bono_consumible(p_studio_id, p_socio_id, v_tipo_clase_id);
      if v_bono is not null then
        v_pagador := jsonb_build_object('origen', 'bono', 'suscripcion_id', v_bono);
      else
        select s.id into v_cuota
          from public.suscripciones as s
          join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
         where s.studio_id = p_studio_id and s.socio_id = p_socio_id and s.estado = 'ACTIVA'
           and p.tipo = 'MENSUAL'
           and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
           and v_tipo_clase_id is not null
           and public.plan_cubre_tipo_clase(p.id, v_tipo_clase_id)
         order by s.id collate "C"
         limit 1;
        if v_cuota is not null then
          v_pagador := jsonb_build_object('origen', 'cuota', 'suscripcion_id', v_cuota);
        end if;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'puede', true,
    'codigo', null,
    'estado', v_estado,
    'posicion_espera', v_pos,
    'pagador', v_pagador,
    'tope', jsonb_build_object('excede_total', v_excede_total, 'excede_tipo', v_excede_tipo)
  );
end;
$function$;

-- Mismos permisos que la vigente (solo el servidor); se comprueban abajo y al final.
revoke all on function public.evaluar_reserva(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.evaluar_reserva(text, text, text, jsonb) to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.evaluar_reserva(text,text,text,jsonb)'::regprocedure, 'EXECUTE')
     or has_function_privilege('authenticated', 'public.evaluar_reserva(text,text,text,jsonb)'::regprocedure, 'EXECUTE')
     or not has_function_privilege('service_role', 'public.evaluar_reserva(text,text,text,jsonb)'::regprocedure, 'EXECUTE') then
    raise exception 'evaluar_reserva no es solo del servidor';
  end if;
end $$;

-- ── resolver_reserva_pendiente ───────────────────────────────────────────────────────────────────────────────
-- Misma versión vigente; solo se añade el tope mensual antes del semanal.
create or replace function public.resolver_reserva_pendiente(p_studio_id text, p_reserva_id text, p_aprobar boolean)
 returns table(estado text, posicion_espera integer)
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  v_sesion_id text;
  v_socio_id text;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_tipo_clase_id text;
  v_aforo int;
  v_ocupadas int;
  v_espera int;
  v_estado text;
  v_pos int;
  v_excede_total boolean := false;
  v_excede_tipo boolean := false;
begin
  perform public.validar_studio_mismatch(p_studio_id);

  if not public.es_llamada_servicio() and not public.puede_gestionar_calendario() then
    raise exception 'NO_AUTORIZADO';
  end if;

  -- Descuento en la transacción: el candado de la socia ANTES de las filas,
  -- como `reservar_plaza`. Se lee su id sin candado; el orden reserva → sesión
  -- de abajo no cambia (al revés chocaría con cancelar esta misma pendiente).
  select r.socio_id into v_socio_id
    from reservas as r
   where r.id = p_reserva_id and r.studio_id = p_studio_id and r.estado = 'PENDIENTE_APROBACION';
  if found and v_socio_id is not null then
    perform pg_advisory_xact_lock(hashtext(p_studio_id || ':' || v_socio_id));
  end if;

  select sesion_id, socio_id into v_sesion_id, v_socio_id
    from reservas
   where id = p_reserva_id and studio_id = p_studio_id and estado = 'PENDIENTE_APROBACION'
   for update;
  if not found then
    raise exception 'NO_ENCONTRADA_O_YA_RESUELTA';
  end if;

  -- R-8: defensa en profundidad — v_sesion_id ya viene de una reserva acotada
  -- a p_studio_id, pero la propia sesión también se filtra ahora por escrito.
  select inicio, fin, tipo_clase_id into v_inicio, v_fin, v_tipo_clase_id
    from sesiones where id = v_sesion_id and studio_id = p_studio_id for update;

  if public.fecha_en_cierre(p_studio_id, (v_inicio at time zone 'Europe/Madrid')::date) then
    raise exception 'ESTUDIO_CERRADO';
  end if;

  if v_inicio is null or v_inicio <= now() then
    update reservas set estado = 'CANCELADA' where id = p_reserva_id;
    return query select 'CANCELADA'::text, null::int;
    return;
  end if;

  if not p_aprobar then
    update reservas set estado = 'CANCELADA' where id = p_reserva_id;
    return query select 'CANCELADA'::text, null::int;
    return;
  end if;

  v_aforo := aforo_efectivo(v_sesion_id);
  select count(*) into v_ocupadas
    from reservas where sesion_id = v_sesion_id and estado in ('CONFIRMADA', 'ASISTIDA');
  -- Aprobarla no le da una plaza apartada para ClassPass (`plazas_apartadas`).
  if v_aforo is not null then
    v_ocupadas := v_ocupadas + public.plazas_apartadas(v_sesion_id);
  end if;

  if v_aforo is null or v_ocupadas < v_aforo then
    v_estado := 'CONFIRMADA';
    v_pos := null;
  else
    select count(*) into v_espera
      from reservas where sesion_id = v_sesion_id and estado = 'LISTA_ESPERA';
    v_estado := 'LISTA_ESPERA';
    v_pos := v_espera + 1;
  end if;

  if v_estado = 'CONFIRMADA' then
    -- D-2, solo si el estudio exige plan a esta clase Y vende algo
    -- (`reserva_exige_plan`): la misma regla con la que `reservar_plaza` dejó
    -- entrar la reserva.
    if v_tipo_clase_id is not null
       and public.reserva_exige_plan(p_studio_id, v_tipo_clase_id)
       and not public.socio_tiene_entitlement_activo(p_studio_id, v_socio_id, v_tipo_clase_id, public.hoy_estudio()) then
      raise exception 'SIN_ENTITLEMENT';
    end if;

    if public.socio_tiene_conflicto_horario(p_studio_id, v_socio_id, v_sesion_id, v_inicio, v_fin) then
      raise exception 'CONFLICTO_HORARIO';
    end if;

    -- El máximo MENSUAL, antes que el semanal: ninguna recuperación lo paga.
    if public.calcular_excede_limite_mensual(p_studio_id, v_socio_id, v_tipo_clase_id, v_inicio) then
      raise exception 'LIMITE_MENSUAL';
    end if;

    select ce.excede_total, ce.excede_tipo into v_excede_total, v_excede_tipo
      from public.calcular_excede_limite_semanal(p_studio_id, v_socio_id, v_tipo_clase_id, v_inicio) ce;

    if v_excede_total or v_excede_tipo then
      if not public.intentar_consumir_recuperacion_semanal(p_studio_id, v_socio_id, p_reserva_id) then
        if v_excede_tipo then
          raise exception 'LIMITE_SEMANAL_ACTIVIDAD';
        else
          raise exception 'LIMITE_SEMANAL';
        end if;
      end if;
    end if;
  end if;

  update reservas set estado = v_estado, posicion_espera = v_pos where id = p_reserva_id;

  -- Descuento en la transacción, como `reservar_plaza`: los rechazos defensivos
  -- de `consumir_bono_interno` no tumban una plaza ya válida.
  if v_estado = 'CONFIRMADA' then
    begin
      perform public.consumir_bono_interno(
        p_reserva_id, public.elegir_bono_consumible(p_studio_id, v_socio_id, v_tipo_clase_id), p_studio_id);
    exception when raise_exception then
      null;
    end;
  end if;

  return query select v_estado, v_pos;
end;
$function$;

-- ── promocionar_siguiente_espera ─────────────────────────────────────────────────────────────────────────────
-- Misma versión vigente; en la promoción directa, quien superaría su máximo mensual se salta (sigue en la espera).
create or replace function public.promocionar_siguiente_espera(p_studio_id text, p_sesion_id text, p_plazo_minutos integer)
 returns table(promovida_socio_id text, oferta_socio_id text, oferta_expira_en timestamp with time zone)
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_expira timestamptz;
  v_aforo int; v_ocupadas int;
  v_tipo text; v_requiere boolean;
  v_inicio timestamptz; v_fin timestamptz;
  v_excede_total boolean; v_excede_tipo boolean;
  v_conflicto boolean;
  v_exige_plan boolean;
  v_cand record;
begin
  if not exists (
    select 1 from public.sesiones s
     where s.id = p_sesion_id
       and s.studio_id = p_studio_id
       and coalesce(s.cancelada, false) = false
       and s.inicio > now()
       and not public.fecha_en_cierre(s.studio_id, (s.inicio at time zone 'Europe/Madrid')::date)
  ) then
    return query select null::text, null::text, null::timestamptz;
    return;
  end if;

  -- D-4: candado de la sesión AQUÍ, antes de leer aforo/ocupadas — para que
  -- cualquier llamante (los ya existentes y los que vengan) quede
  -- serializado contra `reservar_plaza` sobre la MISMA sesión.
  select s.tipo_clase_id, s.inicio, s.fin into v_tipo, v_inicio, v_fin
    from public.sesiones s where s.id = p_sesion_id
    for update;
  select tc.requiere_autorizacion into v_requiere
    from public.tipos_clase tc where tc.id = v_tipo;

  -- D-2, solo si el estudio exige plan a esta clase Y vende algo. Una vez por
  -- llamada: no depende de la candidata.
  v_exige_plan := v_tipo is not null and public.reserva_exige_plan(p_studio_id, v_tipo);

  v_aforo := aforo_efectivo(p_sesion_id);
  select count(*) into v_ocupadas from reservas as r
   where r.sesion_id = p_sesion_id and r.estado in ('CONFIRMADA', 'ASISTIDA');
  -- Una plaza apartada para ClassPass no se da a la lista de espera: si la que se
  -- libera es de ClassPass, vuelve a ClassPass (`plazas_apartadas`).
  if v_aforo is not null then
    v_ocupadas := v_ocupadas + public.plazas_apartadas(p_sesion_id);
  end if;
  if v_aforo is not null and v_ocupadas >= v_aforo then
    return query select null::text, null::text, null::timestamptz;
    return;
  end if;

  -- PR-13: el mismo orden que `renumerar_lista_espera` (quien pagó y se quedó sin
  -- plaza, primero; el resto por `creado_en`).
  for v_cand in
    select r.id, r.socio_id from reservas as r
     where r.sesion_id = p_sesion_id and r.estado = 'LISTA_ESPERA' and r.oferta_expira_en is null
       and (
         not coalesce(v_requiere, false)
         or exists (
           select 1 from socio_tipos_clase_autorizados a
            where a.studio_id = p_studio_id
              and a.socio_id = r.socio_id
              and a.tipo_clase_id = v_tipo
         )
       )
     order by (select min(pc.prioridad_espera_desde) from public.pagos_clase as pc
                where pc.reserva_id = r.id and pc.estado = 'COMPENSADA'
                  and pc.prioridad_espera_desde is not null) asc nulls last,
              r.creado_en asc, r.id asc
     for update
  loop
    -- Descuento en la transacción: en la promoción directa, el candado de la
    -- candidata ANTES de sus comprobaciones (solape, plan, límite), como
    -- `reservar_plaza`. La oferta con plazo no confirma nada: no lo necesita.
    if coalesce(p_plazo_minutos, 0) <= 0 then
      perform pg_advisory_xact_lock(hashtext(p_studio_id || ':' || v_cand.socio_id));
    end if;

    v_conflicto := public.socio_tiene_conflicto_horario(p_studio_id, v_cand.socio_id, p_sesion_id, v_inicio, v_fin);
    if v_conflicto then
      continue;
    end if;

    if v_exige_plan
       and not public.socio_tiene_entitlement_activo(p_studio_id, v_cand.socio_id, v_tipo, public.hoy_estudio()) then
      continue;
    end if;

    if coalesce(p_plazo_minutos, 0) <= 0 then
      -- El máximo MENSUAL, antes que el semanal: ninguna recuperación lo paga.
      if public.calcular_excede_limite_mensual(p_studio_id, v_cand.socio_id, v_tipo, v_inicio) then
        continue;
      end if;

      select ce.excede_total, ce.excede_tipo into v_excede_total, v_excede_tipo
        from public.calcular_excede_limite_semanal(p_studio_id, v_cand.socio_id, v_tipo, v_inicio) ce;
      if (v_excede_total or v_excede_tipo)
         and not public.intentar_consumir_recuperacion_semanal(p_studio_id, v_cand.socio_id, v_cand.id) then
        continue;
      end if;
      update reservas set estado='CONFIRMADA', posicion_espera=null, oferta_expira_en=null where id = v_cand.id;

      -- Descuento en la transacción, como `reservar_plaza`.
      begin
        perform public.consumir_bono_interno(
          v_cand.id, public.elegir_bono_consumible(p_studio_id, v_cand.socio_id, v_tipo), p_studio_id);
      exception when raise_exception then
        null;
      end;

      return query select v_cand.socio_id, null::text, null::timestamptz;
      return;
    else
      v_expira := now() + make_interval(mins => p_plazo_minutos);
      update reservas set oferta_expira_en = v_expira where id = v_cand.id;
      return query select null::text, v_cand.socio_id, v_expira;
      return;
    end if;
  end loop;

  return query select null::text, null::text, null::timestamptz;
end; $function$;

-- ── aceptar_oferta_lista_espera ──────────────────────────────────────────────────────────────────────────────
-- Misma versión vigente; al aceptar se vuelve a mirar el máximo mensual (pudo llenarlo mientras la oferta corría).
create or replace function public.aceptar_oferta_lista_espera(p_studio_id text, p_reserva_id text, p_socio_id text)
 returns table(estado text)
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sesion_id text; v_res_socio text; v_expira timestamptz;
  v_inicio timestamptz; v_fin timestamptz; v_tipo_clase_id text;
  v_cancelada boolean; v_aforo int; v_ocupadas int;
  v_excede_total boolean; v_excede_tipo boolean;
begin
  perform public.validar_studio_mismatch(p_studio_id);
  -- Descuento en la transacción: el candado de la socia ANTES de las filas,
  -- como `reservar_plaza`.
  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':' || p_socio_id));
  select r.sesion_id into v_sesion_id from reservas as r
   where r.id = p_reserva_id and r.studio_id = p_studio_id and r.estado = 'LISTA_ESPERA';
  if not found then raise exception 'OFERTA_NO_ENCONTRADA'; end if;
  select s.inicio, s.fin, s.tipo_clase_id, coalesce(s.cancelada, false)
    into v_inicio, v_fin, v_tipo_clase_id, v_cancelada
    from sesiones as s
   where s.id = v_sesion_id and s.studio_id = p_studio_id for update;
  if not found then raise exception 'SESION_NO_ENCONTRADA'; end if;
  select r.socio_id, r.oferta_expira_en into v_res_socio, v_expira from reservas as r
   where r.id = p_reserva_id and r.studio_id = p_studio_id and r.estado = 'LISTA_ESPERA' for update;
  if not found then raise exception 'OFERTA_NO_ENCONTRADA'; end if;
  if v_res_socio is distinct from p_socio_id then raise exception 'NO_AUTORIZADO'; end if;
  if v_expira is null then raise exception 'SIN_OFERTA_ACTIVA'; end if;
  if now() > v_expira then raise exception 'OFERTA_CADUCADA'; end if;

  if v_cancelada then
    update reservas set estado='CANCELADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
    perform public.renumerar_lista_espera(v_sesion_id);
    return query select 'CLASE_CANCELADA'::text;
    return;
  end if;
  if v_inicio <= now() then
    update reservas set estado='CANCELADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
    perform public.renumerar_lista_espera(v_sesion_id);
    return query select 'CLASE_YA_EMPEZADA'::text;
    return;
  end if;

  v_aforo := aforo_efectivo(v_sesion_id);
  select count(*) into v_ocupadas from reservas as r
   where r.sesion_id = v_sesion_id and r.estado in ('CONFIRMADA','ASISTIDA');
  -- Las apartadas para ClassPass cuentan igual que al ofrecerla (`plazas_apartadas`).
  if v_aforo is not null then
    v_ocupadas := v_ocupadas + public.plazas_apartadas(v_sesion_id);
  end if;
  if v_aforo is not null and v_ocupadas >= v_aforo then
    update reservas set estado='CANCELADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
    perform public.renumerar_lista_espera(v_sesion_id);
    return query select 'AFORO_LLENO'::text;
    return;
  end if;

  -- RES-1: recomprobación en el momento REAL de confirmar (no solo al abrir
  -- la oferta) — puede haber reservado otra cosa o agotado su cuota mientras
  -- la oferta estaba abierta. Conflicto primero porque no muta nada; el
  -- límite semanal después, porque sí puede consumir una recuperación.
  if public.socio_tiene_conflicto_horario(p_studio_id, p_socio_id, v_sesion_id, v_inicio, v_fin) then
    update reservas set estado='CANCELADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
    perform public.renumerar_lista_espera(v_sesion_id);
    return query select 'CONFLICTO_HORARIO'::text;
    return;
  end if;

  -- D-2: mismo motivo que el conflicto de arriba — el bono/plan pudo dejar de
  -- cubrir la clase mientras la oferta estaba abierta. Solo si el estudio exige
  -- plan a esta clase Y vende algo (`reserva_exige_plan`).
  if v_tipo_clase_id is not null
     and public.reserva_exige_plan(p_studio_id, v_tipo_clase_id)
     and not public.socio_tiene_entitlement_activo(p_studio_id, p_socio_id, v_tipo_clase_id, public.hoy_estudio()) then
    update reservas set estado='CANCELADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
    perform public.renumerar_lista_espera(v_sesion_id);
    return query select 'SIN_ENTITLEMENT'::text;
    return;
  end if;

  -- El máximo MENSUAL, antes que el semanal: ninguna recuperación lo paga.
  if public.calcular_excede_limite_mensual(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio) then
    update reservas set estado='CANCELADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
    perform public.renumerar_lista_espera(v_sesion_id);
    return query select 'LIMITE_MENSUAL'::text;
    return;
  end if;

  select ce.excede_total, ce.excede_tipo into v_excede_total, v_excede_tipo
    from public.calcular_excede_limite_semanal(p_studio_id, p_socio_id, v_tipo_clase_id, v_inicio) ce;
  if (v_excede_total or v_excede_tipo)
     and not public.intentar_consumir_recuperacion_semanal(p_studio_id, p_socio_id, p_reserva_id) then
    update reservas set estado='CANCELADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
    perform public.renumerar_lista_espera(v_sesion_id);
    if v_excede_tipo then
      return query select 'LIMITE_SEMANAL_ACTIVIDAD'::text;
    else
      return query select 'LIMITE_SEMANAL'::text;
    end if;
    return;
  end if;

  update reservas set estado='CONFIRMADA', posicion_espera=null, oferta_expira_en=null where id = p_reserva_id;
  perform public.renumerar_lista_espera(v_sesion_id);

  -- Descuento en la transacción, como `reservar_plaza`.
  begin
    perform public.consumir_bono_interno(
      p_reserva_id, public.elegir_bono_consumible(p_studio_id, p_socio_id, v_tipo_clase_id), p_studio_id);
  exception when raise_exception then
    null;
  end;

  return query select 'CONFIRMADA'::text;
end; $function$;

-- Mismas firmas que las vigentes: los permisos se conservan. Se vuelven a fijar y se COMPRUEBAN al aplicarse.
revoke execute on function public.promocionar_siguiente_espera(text, text, integer) from public, anon, authenticated;
revoke execute on function public.resolver_reserva_pendiente(text, text, boolean) from public, anon, authenticated;
revoke execute on function public.aceptar_oferta_lista_espera(text, text, text) from public, anon, authenticated;
grant execute on function public.promocionar_siguiente_espera(text, text, integer) to service_role;
grant execute on function public.resolver_reserva_pendiente(text, text, boolean) to service_role;
grant execute on function public.aceptar_oferta_lista_espera(text, text, text) to service_role;

-- Verificación: el estado FINAL.
do $$
declare
  f regprocedure;
  v_src text;
begin
  foreach f in array array[
    'public.calcular_excede_limite_mensual(text,text,text,timestamptz)'::regprocedure,
    'public.evaluar_reserva(text,text,text,jsonb)'::regprocedure,
    'public.promocionar_siguiente_espera(text,text,integer)'::regprocedure,
    'public.resolver_reserva_pendiente(text,text,boolean)'::regprocedure,
    'public.aceptar_oferta_lista_espera(text,text,text)'::regprocedure
  ] loop
    if has_function_privilege('anon', f, 'EXECUTE')
       or has_function_privilege('authenticated', f, 'EXECUTE')
       or not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception '% no es solo del servidor', f;
    end if;
  end loop;

  -- Las cuatro funciones que deciden plaza miran el máximo mensual, y ANTES que el semanal.
  foreach f in array array[
    'public.evaluar_reserva(text,text,text,jsonb)'::regprocedure,
    'public.promocionar_siguiente_espera(text,text,integer)'::regprocedure,
    'public.resolver_reserva_pendiente(text,text,boolean)'::regprocedure,
    'public.aceptar_oferta_lista_espera(text,text,text)'::regprocedure
  ] loop
    select prosrc into v_src from pg_proc where oid = f;
    if position('calcular_excede_limite_mensual' in v_src) = 0
       or position('calcular_excede_limite_mensual' in v_src) > position('calcular_excede_limite_semanal' in v_src) then
      raise exception '% no mira el máximo mensual antes del semanal', f;
    end if;
  end loop;

  if exists (select 1 from public.planes_tarifa where limite_mensual is not null and (limite_mensual <= 0 or tipo <> 'MENSUAL')) then
    raise exception 'hay un máximo mensual fuera de regla';
  end if;
end $$;
