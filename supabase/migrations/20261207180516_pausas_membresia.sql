-- ─────────────────────────────────────────────────────────────────────────────
-- Pausas de membresía, gratuitas o con cuota de mantenimiento.
--
-- Una alumna deja de venir una temporada sin darse de baja: no reserva, no pierde nada y, si el estudio quiere, paga una
-- cuota mensual por conservar su plaza.
--
-- Piezas (nada se duplica):
--   · `pausas_membresia`: la pausa de la ALUMNA (fechas, cuota, quién). Es lo único nuevo.
--   · `congelaciones` (migr 0079): sigue parando cada cuota o bono con su regla de siempre (los días no se pierden, con
--     el tope `congelacion_max_dias`). Las que abre una pausa llevan `pausa_id`.
--   · La cuota de mantenimiento es un recibo normal `rec-mant-<pausa>-<día>` SIN suscripción y SIN `es_renovacion`: lo
--     cobra el dunning de siempre, se factura como cualquiera y su impago no cancela ni renueva ningún plan.
--
-- «Vuelve el» (`vuelve_el`) es el primer día que ya NO está en pausa. NULL = sin fecha: se reactiva a mano.
-- El bloqueo de reservas se deriva de las FECHAS, no de que el cron haya corrido.
--
-- Supresión (RGPD): CONSERVAR `pausas_membresia` (solo fechas, importes y quién del equipo; sin texto libre).
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.pausas_membresia (
  id               text primary key,
  studio_id        text not null references public.studios(id) on delete cascade,
  socio_id         text not null references public.socios(id) on delete cascade,
  desde            date not null,
  vuelve_el        date,
  cuota_mensual    numeric(8,2),
  cobro_automatico boolean not null default true,
  -- Primer día de cobro de la cuota; los siguientes son este + N meses.
  cobrar_desde     date,
  estado           text not null default 'PROGRAMADA',
  finalizada_el    date,
  creada_en        timestamptz not null default now(),
  creada_por       uuid,
  modificada_en    timestamptz,
  modificada_por   uuid,
  finalizada_en    timestamptz,
  finalizada_por   uuid,
  constraint pausas_membresia_estado_check check (estado in ('PROGRAMADA', 'ACTIVA', 'FINALIZADA')),
  constraint pausas_membresia_fechas_check check (vuelve_el is null or vuelve_el > desde),
  constraint pausas_membresia_cuota_check check (cuota_mensual is null or cuota_mensual between 1 and 1000),
  constraint pausas_membresia_cobro_check check ((cuota_mensual is null) = (cobrar_desde is null))
);

-- Una sola pausa abierta por alumna.
create unique index if not exists uq_pausas_membresia_abierta
  on public.pausas_membresia (studio_id, socio_id) where estado <> 'FINALIZADA';
create index if not exists idx_pausas_membresia_socio on public.pausas_membresia (socio_id, desde);
create index if not exists idx_pausas_membresia_studio on public.pausas_membresia (studio_id);

alter table public.pausas_membresia enable row level security;
-- Solo lectura desde el navegador: todo cambio pasa por el servidor.
revoke all on public.pausas_membresia from anon, authenticated;
grant select on public.pausas_membresia to authenticated;
grant all on public.pausas_membresia to service_role;

create policy pausas_membresia_lectura on public.pausas_membresia for select to authenticated
  using (studio_id = (select public.current_studio_id())
         and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER', 'RECEPCION'));
create policy exige_doble_factor on public.pausas_membresia as restrictive for all to authenticated
  using ((select public.nivel_acceso_suficiente())) with check ((select public.nivel_acceso_suficiente()));

alter table public.congelaciones add column if not exists pausa_id text references public.pausas_membresia(id) on delete set null;
create index if not exists idx_congelaciones_pausa on public.congelaciones (pausa_id) where pausa_id is not null;

alter table public.studios add column if not exists pausa_cuota_mensual numeric(8,2);
alter table public.studios add constraint studios_pausa_cuota_mensual_check
  check (pausa_cuota_mensual is null or pausa_cuota_mensual between 1 and 1000);
grant update (pausa_cuota_mensual) on public.studios to authenticated;
comment on column public.studios.pausa_cuota_mensual is
  'Cuota de mantenimiento que se propone al pausar una membresía. NULL = se propone pausa sin cobro.';

create or replace function public.socio_en_pausa(p_studio_id text, p_socio_id text, p_fecha date)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1 from public.pausas_membresia p
     where p.studio_id = p_studio_id and p.socio_id = p_socio_id and p.estado <> 'FINALIZADA'
       and p_fecha >= p.desde and (p.vuelve_el is null or p_fecha < p.vuelve_el)
  );
$function$;

create or replace function public.socio_con_pausa_abierta(p_studio_id text, p_socio_id text)
 returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1 from public.pausas_membresia p
     where p.studio_id = p_studio_id and p.socio_id = p_socio_id and p.estado = 'ACTIVA'
       and (p.vuelve_el is null or public.hoy_estudio() < p.vuelve_el)
  );
$function$;

-- ── Funciones existentes: idénticas a las de hoy salvo la línea de la pausa ─────────────────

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

  -- Pausa de membresía: ni reserva el mostrador ni reserva ella. Se mira la fecha de LA CLASE y también HOY
  -- («una alumna en pausa no hace reservas nuevas», tampoco para después de volver).
  if public.socio_en_pausa(p_studio_id, p_socio_id, (v_inicio at time zone 'Europe/Madrid')::date)
     or public.socio_en_pausa(p_studio_id, p_socio_id, public.hoy_estudio()) then
    return jsonb_build_object('puede', false, 'codigo', 'en-pausa', 'detalle', 'MEMBRESIA_EN_PAUSA');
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
revoke all on function public.evaluar_reserva(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.evaluar_reserva(text, text, text, jsonb) to service_role;
do $$
begin
  if has_function_privilege('anon', 'public.evaluar_reserva(text,text,text,jsonb)'::regprocedure, 'EXECUTE')
     or has_function_privilege('authenticated', 'public.evaluar_reserva(text,text,text,jsonb)'::regprocedure, 'EXECUTE') then
    raise exception 'evaluar_reserva: permisos inesperados';
  end if;
end $$;

create or replace function public.materializar_plazas_fijas_interno(
  p_horizonte_dias integer,
  p_plaza_id       text,
  p_sesion_ids     text[]
) returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_creadas int;
begin
  -- Las sesiones que van a tocarse, bloqueadas en orden fijo (el mismo criterio que
  -- `reservar_plaza`: nadie las cuenta a medias). `no key update` y no `update`: sigue
  -- serializando con `reservar_plaza` (que pide `for update`) y con un DELETE, pero no
  -- hace esperar a quien solo inserta una reserva (su FK pide `for key share`).
  --
  -- ⚠️ `ses` parte SIEMPRE de las sesiones (materializada = planificada aparte): con
  -- una lista de ids el planificador prefería recorrer cada plaza y visitar todas las
  -- sesiones de su sala, y el coste dejaba de depender de cuántas sesiones son nuevas.
  perform 1 from sesiones s
   where s.id in (
     with ses as materialized (
       select s2.* from sesiones s2
        where coalesce(s2.cancelada, false) = false
          and s2.inicio >= now()
          and (p_horizonte_dias is null or s2.inicio < now() + make_interval(days => p_horizonte_dias))
          and (p_sesion_ids is null or s2.id = any(p_sesion_ids))
          and s2.sala_id in (
            select pf0.sala_id from plazas_fijas pf0
            where pf0.estado = 'ACTIVA' and (p_plaza_id is null or pf0.id = p_plaza_id)
          )
     )
     select ss.id
     from plazas_fijas pf
     join ses ss
       on ss.studio_id = pf.studio_id
      and ss.sala_id = pf.sala_id
      and extract(dow from ss.inicio at time zone 'Europe/Madrid') = pf.dia_semana
      and (ss.inicio at time zone 'Europe/Madrid')::time = pf.hora_inicio
     where pf.estado = 'ACTIVA'
       and (p_plaza_id is null or pf.id = p_plaza_id)
   )
   order by s.id
   for no key update;

  with ses as materialized (
    select s0.* from sesiones s0
     where coalesce(s0.cancelada, false) = false
       and s0.inicio >= now()
       and (p_horizonte_dias is null or s0.inicio < now() + make_interval(days => p_horizonte_dias))
       and (p_sesion_ids is null or s0.id = any(p_sesion_ids))
       and s0.sala_id in (
         select pf0.sala_id from plazas_fijas pf0
         where pf0.estado = 'ACTIVA' and (p_plaza_id is null or pf0.id = p_plaza_id)
       )
  ),
  matches as (
    select
      pf.id         as plaza_id,
      pf.studio_id,
      pf.socio_id,
      pf.creada_en,
      s.id          as sesion_id,
      -- El sitio numerado de la plaza, solo si sigue libre en esa clase Y activo:
      -- un sitio dado de baja no se asigna (antes se reservaba igualmente).
      case when pf.spot_id is not null
            and exists (
              select 1 from spots sp
              where sp.id = pf.spot_id and coalesce(sp.activo, true)
            )
            and not exists (
              select 1 from reservas r3
              where r3.sesion_id = s.id and r3.spot_id = pf.spot_id
                and r3.estado in ('CONFIRMADA','ASISTIDA')
            ) then pf.spot_id else null end as spot_asignado,
      row_number() over (partition by pf.socio_id, s.id order by pf.creada_en, pf.id) as rn_dup
    from plazas_fijas pf
    join ses s
      on s.studio_id = pf.studio_id
     and s.sala_id = pf.sala_id
     -- Nada que empiece dentro de la ventana de cancelación (tipo de clase y, si
     -- no la fija, la del estudio). `interval * numeric` y no
     -- make_interval(hours => …), que solo acepta enteros.
     and s.inicio >= now() + coalesce(
           (select tc0.ventana_cancelacion_horas from tipos_clase tc0 where tc0.id = s.tipo_clase_id),
           (select st0.cancelacion_ventana_horas from studios st0 where st0.id = s.studio_id),
           0) * interval '1 hour'
     and extract(dow from s.inicio at time zone 'Europe/Madrid') = pf.dia_semana
     and (s.inicio at time zone 'Europe/Madrid')::time = pf.hora_inicio
     and (pf.tipo_clase_id is null or s.tipo_clase_id = pf.tipo_clase_id)
     and (s.inicio at time zone 'Europe/Madrid')::date >= pf.vigencia_desde
     and (pf.vigencia_hasta is null or (s.inicio at time zone 'Europe/Madrid')::date <= pf.vigencia_hasta)
    where pf.estado = 'ACTIVA'
      and (p_plaza_id is null or pf.id = p_plaza_id)
      -- Pausa con fechas: esas semanas no se reservan y la plaza no se pierde.
      and not (pf.pausa_desde is not null
               and (s.inicio at time zone 'Europe/Madrid')::date between pf.pausa_desde and pf.pausa_hasta)
      and not public.socio_en_pausa(pf.studio_id, pf.socio_id, (s.inicio at time zone 'Europe/Madrid')::date)
      and not public.fecha_en_cierre(pf.studio_id, (s.inicio at time zone 'Europe/Madrid')::date)
      -- La regla de la cuota, en su función (la comparte el barrido).
      and public.cuota_cubre_plaza_fija(pf.studio_id, pf.socio_id, s.tipo_clase_id, (s.inicio at time zone 'Europe/Madrid')::date)
      and not exists (
        select 1 from tipos_clase tc
        where tc.id = s.tipo_clase_id and coalesce(tc.requiere_autorizacion, false)
          and not exists (
            select 1 from socio_tipos_clase_autorizados a
            where a.studio_id = pf.studio_id and a.socio_id = pf.socio_id and a.tipo_clase_id = tc.id
          )
      )
      and not exists (
        select 1 from reservas r
        where r.sesion_id = s.id and r.socio_id = pf.socio_id
          and r.estado in ('CONFIRMADA','LISTA_ESPERA','ASISTIDA','PENDIENTE_APROBACION')
      )
      -- B2 · Si esa semana la canceló ella —una reserva de plaza fija o una hecha a
      -- mano en su hueco—, no se le vuelve a reservar. Solo `plaza_fija_retirada`
      -- (así suelta el sistema una plaza al pausarla o darla de baja) permite
      -- volver a reservarla al reactivarla.
      and not exists (
        select 1 from reservas r5
        where r5.sesion_id = s.id and r5.socio_id = pf.socio_id
          and r5.estado = 'CANCELADA'
          and r5.cancelada_motivo is distinct from 'plaza_fija_retirada'
      )
      -- B3 · Ni una clase que se solape con otra clase o cita suya: la misma regla
      -- que ya aplican `reservar_plaza` y la promoción de la lista de espera.
      and not public.socio_tiene_conflicto_horario(pf.studio_id, pf.socio_id, s.id, s.inicio, s.fin)
  ),
  candidatas as (
    select
      m.*,
      greatest(0, aforo_efectivo(m.sesion_id) - (
        select count(*) from reservas r2
        where r2.sesion_id = m.sesion_id and r2.estado in ('CONFIRMADA','ASISTIDA')
      )) as huecos,
      row_number() over (partition by m.sesion_id order by m.creada_en, m.plaza_id) as rn
    from matches m
    where m.rn_dup = 1
  )
  insert into reservas (id, studio_id, sesion_id, socio_id, estado, spot_id, posicion_espera, check_in_en, creado_en, bono_consumo_rastreado)
  select 'res-pf-' || gen_random_uuid()::text, studio_id, sesion_id, socio_id, 'CONFIRMADA', spot_asignado, null, null, now(), false
  from candidatas
  where rn <= huecos;

  get diagnostics v_creadas = row_count;
  return v_creadas;
end;
$function$;

create or replace function public.socias_plaza_fija_sin_cuota(p_studio_id text default null, p_socio_id text default null)
 returns table(studio_id text, socio_id text, politica text)
 language sql
 stable
 set search_path to 'public', 'pg_temp'
as $function$
  select distinct r.studio_id, r.socio_id, st.plaza_fija_sin_cuota
  from reservas r
  join sesiones s on s.id = r.sesion_id
  join studios st on st.id = r.studio_id
  where r.id like 'res-pf-%'
    and r.estado in ('CONFIRMADA', 'LISTA_ESPERA')
    and (p_studio_id is null or r.studio_id = p_studio_id)
    and (p_socio_id is null or r.socio_id = p_socio_id)
    and coalesce(s.cancelada, false) = false
    and s.inicio > now()
    -- En pausa de membresía su cuota está congelada a propósito: ni se le reclama ni se le sueltan clases.
    and not public.socio_con_pausa_abierta(r.studio_id, r.socio_id)
    and not public.cuota_cubre_plaza_fija(r.studio_id, r.socio_id, s.tipo_clase_id, (s.inicio at time zone 'Europe/Madrid')::date, false);
$function$;

create or replace function public.reservas_plaza_fija_sin_cuota(p_studio_id text default null, p_socio_id text default null)
 returns table(studio_id text, reserva_id text)
 language sql
 stable
 set search_path to 'public', 'pg_temp'
as $function$
  select r.studio_id, r.id
  from reservas r
  join sesiones s on s.id = r.sesion_id
  join studios st on st.id = r.studio_id
  where r.id like 'res-pf-%'
    and r.estado in ('CONFIRMADA', 'LISTA_ESPERA')
    and (p_studio_id is null or r.studio_id = p_studio_id)
    and (p_socio_id is null or r.socio_id = p_socio_id)
    and (
      st.plaza_fija_sin_cuota = 'LIBERAR'
      or (st.plaza_fija_sin_cuota = 'AVISAR_Y_LIBERAR' and exists (
        select 1 from plaza_fija_sin_cuota_avisos a
         where a.studio_id = r.studio_id and a.socio_id = r.socio_id and a.liberar_desde <= public.hoy_estudio()
      ))
    )
    and coalesce(s.cancelada, false) = false
    and s.inicio > now()
    -- `false`: una cuota ACTIVA con la renovación por cobrar sigue siendo cuota.
    -- En pausa de membresía su cuota está congelada a propósito: ni se le reclama ni se le sueltan clases.
    and not public.socio_con_pausa_abierta(r.studio_id, r.socio_id)
    and not public.cuota_cubre_plaza_fija(r.studio_id, r.socio_id, s.tipo_clase_id, (s.inicio at time zone 'Europe/Madrid')::date, false);
$function$;

create or replace function public.reservar_cita(p_id text, p_studio_id text, p_socio_id text, p_instructor_id text, p_servicio_id text, p_tipo text, p_inicio timestamp with time zone, p_fin timestamp with time zone, p_precio numeric, p_notas text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_conflict integer;
begin
  perform public.validar_studio_mismatch(p_studio_id);
  perform public.validar_socio_del_studio(p_socio_id, p_studio_id);

  if p_socio_id is not null and (public.socio_en_pausa(p_studio_id, p_socio_id, (p_inicio at time zone 'Europe/Madrid')::date)
     or public.socio_en_pausa(p_studio_id, p_socio_id, public.hoy_estudio())) then
    raise exception 'MEMBRESIA_EN_PAUSA';
  end if;

  if not exists (select 1 from instructores where id = p_instructor_id and studio_id = p_studio_id) then
    raise exception 'INSTRUCTOR_NO_PERTENECE_AL_STUDIO';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':' || p_instructor_id));

  select count(*) into v_conflict from public.citas c
  where c.instructor_id = p_instructor_id
    and c.estado in ('PENDIENTE','CONFIRMADA')
    and tstzrange(c.inicio, c.fin) && tstzrange(p_inicio, p_fin);
  if v_conflict > 0 then return 'CONFLICTO'; end if;

  -- R-8: defensa en profundidad.
  select count(*) into v_conflict from public.sesiones s
  where s.instructor_id = p_instructor_id
    and s.studio_id = p_studio_id
    and coalesce(s.cancelada, false) = false
    and tstzrange(s.inicio, s.fin) && tstzrange(p_inicio, p_fin);
  if v_conflict > 0 then return 'CONFLICTO'; end if;

  insert into public.citas
    (id, studio_id, socio_id, instructor_id, servicio_id, tipo, inicio, fin, precio, notas, estado, pagada)
  values
    (p_id, p_studio_id, p_socio_id, p_instructor_id, p_servicio_id, p_tipo, p_inicio, p_fin, p_precio, p_notas, 'CONFIRMADA', false);

  return 'CONFIRMADA';
end;
$function$;

-- Las reescritas conservan firma (y permisos); se dejan por escrito igualmente.
revoke all on function public.materializar_plazas_fijas_interno(integer, text, text[]) from public, anon, authenticated;
grant execute on function public.materializar_plazas_fijas_interno(integer, text, text[]) to service_role;
revoke all on function public.socias_plaza_fija_sin_cuota(text, text) from public, anon, authenticated;
grant execute on function public.socias_plaza_fija_sin_cuota(text, text) to service_role;
revoke all on function public.reservas_plaza_fija_sin_cuota(text, text) from public, anon, authenticated;
grant execute on function public.reservas_plaza_fija_sin_cuota(text, text) to service_role;
revoke all on function public.reservar_cita(text, text, text, text, text, text, timestamptz, timestamptz, numeric, text) from public, anon, authenticated;
grant execute on function public.reservar_cita(text, text, text, text, text, text, timestamptz, timestamptz, numeric, text) to service_role;

-- ── Reanudar un plan congelado: UN solo sitio ───────────────────────────────

create or replace function public.reanudar_congelacion_interno(p_suscripcion_id text, p_studio_id text, p_fecha date)
 returns date language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_dias int;
  v_fin  date;
  v_tope int;
begin
  select st.congelacion_max_dias into v_tope from public.studios st where st.id = p_studio_id;

  update public.congelaciones
     set hasta = greatest(p_fecha, desde),
         dias_aplicados = least(greatest(p_fecha - desde, 0), coalesce(v_tope, greatest(p_fecha - desde, 0)))
   where suscripcion_id = p_suscripcion_id and studio_id = p_studio_id and hasta is null
   returning dias_aplicados into v_dias;

  update public.suscripciones
     set estado = 'ACTIVA',
         fecha_fin = case when fecha_fin is not null and v_dias is not null then fecha_fin + v_dias else fecha_fin end
   where id = p_suscripcion_id and studio_id = p_studio_id and estado = 'PAUSADA'
   returning fecha_fin into v_fin;

  if not found then
    select fecha_fin into v_fin from public.suscripciones where id = p_suscripcion_id and studio_id = p_studio_id;
  end if;
  return v_fin;
end;
$function$;

create or replace function public.descongelar_suscripcion(p_suscripcion_id text, p_studio_id text)
 returns date language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.validar_studio_mismatch(p_studio_id);

  if not public.es_llamada_servicio() and not public.puede_mover_dinero() then
    raise exception 'NO_AUTORIZADO';
  end if;

  -- Lo que congeló una pausa de membresía se reanuda terminando la pausa, no plan a plan: si no, seguiría sin poder
  -- reservar (y pagando mantenimiento) con la cuota ya corriendo.
  if exists (
    select 1 from public.congelaciones c
      join public.pausas_membresia p on p.id = c.pausa_id
     where c.suscripcion_id = p_suscripcion_id and c.studio_id = p_studio_id and c.hasta is null
       and p.estado <> 'FINALIZADA'
  ) then
    raise exception 'EN_PAUSA_DE_MEMBRESIA';
  end if;

  return public.reanudar_congelacion_interno(p_suscripcion_id, p_studio_id, public.hoy_estudio());
end;
$function$;

-- ── Ciclo de la pausa ───────────────────────────────────────────────────────

-- Empieza: se congela todo lo que tenga activo. Idempotente.
create or replace function public.activar_pausa_interno(p_pausa_id text)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_p public.pausas_membresia%rowtype;
  v_sus text;
begin
  update public.pausas_membresia set estado = 'ACTIVA'
   where id = p_pausa_id and estado = 'PROGRAMADA' and desde <= public.hoy_estudio()
  returning * into v_p;
  if v_p.id is null then return; end if;

  for v_sus in
    select s.id from public.suscripciones s
     where s.studio_id = v_p.studio_id and s.socio_id = v_p.socio_id and s.estado = 'ACTIVA'
     order by s.id
     for update
  loop
    insert into public.congelaciones (id, studio_id, suscripcion_id, desde, motivo, pausa_id)
      values ('cong-' || gen_random_uuid()::text, v_p.studio_id, v_sus, v_p.desde, 'Pausa de membresía', v_p.id)
      on conflict do nothing;
    update public.suscripciones set estado = 'PAUSADA' where id = v_sus and studio_id = v_p.studio_id and estado = 'ACTIVA';
  end loop;
end;
$function$;

-- Termina el día `p_fecha` (primer día fuera de la pausa). Idempotente.
create or replace function public.cerrar_pausa_interno(p_pausa_id text, p_fecha date, p_actor uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_p public.pausas_membresia%rowtype;
  v_sus text;
  v_plaza text;
begin
  update public.pausas_membresia
     set estado = 'FINALIZADA', finalizada_el = p_fecha, finalizada_en = now(), finalizada_por = p_actor
   where id = p_pausa_id and estado <> 'FINALIZADA'
  returning * into v_p;
  if v_p.id is null then return; end if;

  -- La cuota de un periodo que empieza el mismo día en que termina la pausa (o después) no se debe: se anula SOLO si
  -- nadie ha intentado cobrarla todavía. Nada ya cobrado o en camino se toca: devolver dinero lo decide una persona.
  update public.recibos r
     set estado = 'ANULADO', anulado_en = now(), proximo_reintento = null
   where r.studio_id = v_p.studio_id and r.socio_id = v_p.socio_id
     and starts_with(r.id, 'rec-mant-' || v_p.id || '-')
     and r.fecha_vencimiento >= p_fecha
     and r.estado = 'PENDIENTE' and coalesce(r.intentos_reintento, 0) = 0
     and r.stripe_payment_intent_id is null and r.checkout_session_id is null
     and r.cobro_off_session_clave is null and r.cobro_mostrador_pi is null
     and r.cobro_mostrador_checkout_session_id is null and r.enviado_al_banco_en is null;

  for v_sus in
    select c.suscripcion_id from public.congelaciones c where c.pausa_id = v_p.id and c.hasta is null order by 1
  loop
    perform public.reanudar_congelacion_interno(v_sus, v_p.studio_id, p_fecha);
  end loop;

  -- Recupera ya sus clases fijas, sin esperar a la noche.
  for v_plaza in
    select pf.id from public.plazas_fijas pf
     where pf.studio_id = v_p.studio_id and pf.socio_id = v_p.socio_id and pf.estado = 'ACTIVA'
  loop
    begin
      perform public.materializar_plazas_fijas_interno(42, v_plaza, null);
    exception when others then
      raise warning 'cerrar_pausa_interno: clase fija % sin materializar: %', v_plaza, sqlerrm;
    end;
  end loop;
end;
$function$;

-- La cuota del periodo en curso. El id lleva la pausa y el día: dos ejecuciones no pueden cobrar dos veces.
-- Solo el periodo EN CURSO: si esto no corriera durante meses, no se le acumulan cargos atrasados.
create or replace function public.cobrar_pausa_interno(p_pausa_id text)
 returns integer language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_p public.pausas_membresia%rowtype;
  v_hoy date := public.hoy_estudio();
  v_n int;
  v_inicio date;
  v_con_metodo boolean;
  v_filas int;
begin
  select * into v_p from public.pausas_membresia where id = p_pausa_id for update;
  if v_p.id is null or v_p.estado <> 'ACTIVA' or v_p.cuota_mensual is null or v_p.cobrar_desde > v_hoy then return 0; end if;
  if exists (select 1 from public.studios st where st.id = v_p.studio_id and st.suspendido_en is not null) then return 0; end if;
  select (so.stripe_payment_method_id is not null or so.sepa_payment_method_id is not null)
    into v_con_metodo
    from public.socios so
   where so.id = v_p.socio_id and so.studio_id = v_p.studio_id and so.activo is not false and so.borrado_en is null;
  if v_con_metodo is null then return 0; end if;

  -- Siempre contado desde `cobrar_desde` (no encadenado): un 31 de enero no deriva al 28 para siempre.
  v_n := (extract(year from age(v_hoy, v_p.cobrar_desde)) * 12 + extract(month from age(v_hoy, v_p.cobrar_desde)))::int;
  while (v_p.cobrar_desde + make_interval(months => v_n + 1))::date <= v_hoy loop v_n := v_n + 1; end loop;
  while v_n > 0 and (v_p.cobrar_desde + make_interval(months => v_n))::date > v_hoy loop v_n := v_n - 1; end loop;
  v_inicio := (v_p.cobrar_desde + make_interval(months => v_n))::date;
  if v_p.vuelve_el is not null and v_inicio >= v_p.vuelve_el then return 0; end if;

  insert into public.recibos (id, studio_id, socio_id, suscripcion_id, concepto, importe, estado, es_renovacion,
                              fecha_vencimiento, intentos_reintento, proximo_reintento)
  values ('rec-mant-' || v_p.id || '-' || to_char(v_inicio, 'YYYYMMDD'), v_p.studio_id, v_p.socio_id, null,
          'Mantenimiento de plaza · desde el ' || to_char(v_inicio, 'DD/MM/YYYY'), v_p.cuota_mensual, 'PENDIENTE', false,
          v_inicio, 0, case when v_p.cobro_automatico and v_con_metodo then now() else null end)
  on conflict (id) do nothing;
  get diagnostics v_filas = row_count;
  return v_filas;
end;
$function$;

-- El barrido (pg_cron, cada hora). Idempotente.
create or replace function public.procesar_pausas_membresia()
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v record;
  v_activadas int := 0;
  v_cerradas int := 0;
  v_recibos int := 0;
  v_fallos int := 0;
begin
  for v in
    select p.id, p.estado, p.desde, p.vuelve_el from public.pausas_membresia p
     where p.estado <> 'FINALIZADA' order by p.id
  loop
    begin
      if v.vuelve_el is not null and v.vuelve_el <= public.hoy_estudio() then
        perform public.cerrar_pausa_interno(v.id, v.vuelve_el, null);
        v_cerradas := v_cerradas + 1;
      else
        if v.estado = 'PROGRAMADA' and v.desde <= public.hoy_estudio() then
          perform public.activar_pausa_interno(v.id);
          v_activadas := v_activadas + 1;
        end if;
        v_recibos := v_recibos + public.cobrar_pausa_interno(v.id);
      end if;
    exception when others then
      -- Una pausa que falla no puede parar las demás.
      v_fallos := v_fallos + 1;
      raise warning 'procesar_pausas_membresia: pausa %: %', v.id, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('activadas', v_activadas, 'cerradas', v_cerradas, 'recibos', v_recibos, 'fallos', v_fallos);
end;
$function$;

-- ── Las tres operaciones del estudio (solo servidor: la ruta comprueba el rol) ─

create or replace function public.crear_pausa_membresia(
  p_id text, p_studio_id text, p_socio_id text, p_desde date, p_vuelve_el date,
  p_cuota numeric, p_cobro_automatico boolean, p_actor uuid)
 returns text language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_hoy date := public.hoy_estudio();
  v_cobrar_desde date;
begin
  -- El mismo candado que reservar: pausar y reservar a la vez no se cruzan.
  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':' || p_socio_id));

  if exists (select 1 from public.pausas_membresia where id = p_id and studio_id = p_studio_id and socio_id = p_socio_id) then
    return p_id; -- reintento del mismo clic
  end if;
  if not exists (select 1 from public.socios where id = p_socio_id and studio_id = p_studio_id and activo is not false and borrado_en is null) then
    raise exception 'SOCIA_NO_DISPONIBLE';
  end if;
  if exists (select 1 from public.studios where id = p_studio_id and congelacion_permitida is false) then
    raise exception 'CONGELACION_NO_PERMITIDA';
  end if;
  if p_desde < v_hoy or p_desde > v_hoy + 365 then raise exception 'FECHA_INICIO_NO_VALIDA'; end if;
  if p_vuelve_el is not null and p_vuelve_el <= p_desde then raise exception 'FECHA_VUELTA_NO_VALIDA'; end if;
  if p_cuota is not null and (p_cuota < 1 or p_cuota > 1000) then raise exception 'CUOTA_NO_VALIDA'; end if;
  if not exists (select 1 from public.suscripciones where studio_id = p_studio_id and socio_id = p_socio_id and estado in ('ACTIVA', 'PAUSADA')) then
    raise exception 'SIN_MEMBRESIA';
  end if;
  if exists (select 1 from public.pausas_membresia where studio_id = p_studio_id and socio_id = p_socio_id and estado <> 'FINALIZADA') then
    raise exception 'YA_EN_PAUSA';
  end if;

  if p_cuota is not null then
    -- Si ya pagó (o debe) un mes de mantenimiento que aún corre —se terminó una pausa y se abre otra—, no se le cobra otro.
    select greatest(p_desde, coalesce((max(r.fecha_vencimiento) + interval '1 month')::date, p_desde))
      into v_cobrar_desde
      from public.recibos r
     where r.studio_id = p_studio_id and r.socio_id = p_socio_id and starts_with(r.id, 'rec-mant-') and r.estado <> 'ANULADO';
  end if;

  insert into public.pausas_membresia (id, studio_id, socio_id, desde, vuelve_el, cuota_mensual, cobro_automatico, cobrar_desde, creada_por)
  values (p_id, p_studio_id, p_socio_id, p_desde, p_vuelve_el, p_cuota, coalesce(p_cobro_automatico, false), v_cobrar_desde, p_actor);

  perform public.activar_pausa_interno(p_id);
  perform public.cobrar_pausa_interno(p_id);
  return p_id;
end;
$function$;

create or replace function public.modificar_pausa_membresia(
  p_id text, p_studio_id text, p_vuelve_el date, p_cuota numeric, p_cobro_automatico boolean, p_actor uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_p public.pausas_membresia%rowtype;
  v_hoy date := public.hoy_estudio();
  v_cobrar_desde date;
begin
  select * into v_p from public.pausas_membresia where id = p_id and studio_id = p_studio_id for update;
  if v_p.id is null then raise exception 'PAUSA_NO_ENCONTRADA'; end if;
  if v_p.estado = 'FINALIZADA' then raise exception 'PAUSA_FINALIZADA'; end if;
  if p_vuelve_el is not null and (p_vuelve_el <= v_p.desde or p_vuelve_el <= v_hoy) then raise exception 'FECHA_VUELTA_NO_VALIDA'; end if;
  if p_cuota is not null and (p_cuota < 1 or p_cuota > 1000) then raise exception 'CUOTA_NO_VALIDA'; end if;

  if p_cuota is null then
    v_cobrar_desde := null;
  elsif v_p.cuota_mensual is not null then
    v_cobrar_desde := v_p.cobrar_desde; -- cambia el importe, no el calendario: rige desde el siguiente periodo
  else
    select greatest(v_hoy, v_p.desde, coalesce((max(r.fecha_vencimiento) + interval '1 month')::date, v_p.desde))
      into v_cobrar_desde
      from public.recibos r
     where r.studio_id = p_studio_id and r.socio_id = v_p.socio_id and starts_with(r.id, 'rec-mant-') and r.estado <> 'ANULADO';
  end if;

  update public.pausas_membresia
     set vuelve_el = p_vuelve_el, cuota_mensual = p_cuota, cobro_automatico = coalesce(p_cobro_automatico, false),
         cobrar_desde = v_cobrar_desde,
         modificada_en = now(), modificada_por = p_actor
   where id = p_id;

  -- Quitar el cobro automático desarma lo que aún no se ha intentado.
  if not coalesce(p_cobro_automatico, false) then
    update public.recibos set proximo_reintento = null
     where studio_id = p_studio_id and socio_id = v_p.socio_id and starts_with(id, 'rec-mant-' || p_id || '-')
       and estado = 'PENDIENTE' and coalesce(intentos_reintento, 0) = 0;
  end if;

  perform public.cobrar_pausa_interno(p_id);
end;
$function$;

create or replace function public.finalizar_pausa_membresia(p_id text, p_studio_id text, p_actor uuid)
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_socio text;
begin
  select socio_id into v_socio from public.pausas_membresia where id = p_id and studio_id = p_studio_id;
  if v_socio is null then raise exception 'PAUSA_NO_ENCONTRADA'; end if;
  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':' || v_socio));
  perform public.cerrar_pausa_interno(p_id, public.hoy_estudio(), p_actor);
end;
$function$;

-- Una baja (o un borrado) termina la pausa: nadie sigue pagando por una plaza que ya no tiene.
create or replace function public.cerrar_pausa_al_dar_de_baja()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_id text;
begin
  if (new.activo is false and old.activo is distinct from false) or (new.borrado_en is not null and old.borrado_en is null) then
    for v_id in select id from public.pausas_membresia where studio_id = new.studio_id and socio_id = new.id and estado <> 'FINALIZADA'
    loop
      perform public.cerrar_pausa_interno(v_id, public.hoy_estudio(), auth.uid());
    end loop;
  end if;
  return new;
end;
$function$;

create trigger trg_cerrar_pausa_al_dar_de_baja
  after update of activo, borrado_en on public.socios
  for each row execute function public.cerrar_pausa_al_dar_de_baja();

revoke all on function public.socio_en_pausa(text, text, date) from public, anon;
revoke all on function public.socio_con_pausa_abierta(text, text) from public, anon;
revoke all on function public.reanudar_congelacion_interno(text, text, date) from public, anon;
revoke all on function public.activar_pausa_interno(text) from public, anon;
revoke all on function public.cerrar_pausa_interno(text, date, uuid) from public, anon;
revoke all on function public.cobrar_pausa_interno(text) from public, anon;
revoke all on function public.procesar_pausas_membresia() from public, anon;
revoke all on function public.crear_pausa_membresia(text, text, text, date, date, numeric, boolean, uuid) from public, anon;
revoke all on function public.modificar_pausa_membresia(text, text, date, numeric, boolean, uuid) from public, anon;
revoke all on function public.finalizar_pausa_membresia(text, text, uuid) from public, anon;
revoke all on function public.cerrar_pausa_al_dar_de_baja() from public, anon;

-- ── Permisos: pg_default_acl da EXECUTE directo a anon/authenticated, hay que quitarlo por rol ──
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.socio_en_pausa(text, text, date)', 'public.socio_con_pausa_abierta(text, text)',
    'public.reanudar_congelacion_interno(text, text, date)', 'public.activar_pausa_interno(text)',
    'public.cerrar_pausa_interno(text, date, uuid)', 'public.cobrar_pausa_interno(text)',
    'public.procesar_pausas_membresia()',
    'public.crear_pausa_membresia(text, text, text, date, date, numeric, boolean, uuid)',
    'public.modificar_pausa_membresia(text, text, date, numeric, boolean, uuid)',
    'public.finalizar_pausa_membresia(text, text, uuid)', 'public.cerrar_pausa_al_dar_de_baja()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role, postgres', f);
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      raise exception '%: permisos inesperados', f;
    end if;
  end loop;
end $$;

revoke all on function public.descongelar_suscripcion(text, text) from public, anon;
grant execute on function public.descongelar_suscripcion(text, text) to authenticated, service_role;

-- SQL directo, sin pasar por Vercel: cada hora, para que la vuelta se aplique pasada la medianoche de Madrid.
select cron.schedule('pausas-membresia', '7 * * * *', $$select public.procesar_pausas_membresia()$$)
 where not exists (select 1 from cron.job where jobname = 'pausas-membresia');
