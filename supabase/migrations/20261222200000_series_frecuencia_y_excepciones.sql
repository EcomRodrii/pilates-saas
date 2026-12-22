-- Recurrencia: cada N semanas, mensual y excepciones de una sola fecha.
--
--  · `series.cada_semanas` (1 = cada semana, como todas las que ya existen) y
--    `series.semana_del_mes` (no nulo = mensual: 1–4, 5 = la última). Los
--    escribe el servidor (`/api/series/renovar`, accion 'patron').
--  · `sesiones.es_excepcion`: esta fecha se cambió SOLA. `renovar_serie` no la
--    usa de plantilla, así mover una clase no mueve la serie entera al renovarla.
--  · `renovar_serie` es la de 20261012220000 con esos dos cambios; con
--    `cada_semanas = 1`, sin mensual y sin excepciones hace lo mismo que antes.
--
-- Aditiva: la app anterior sigue funcionando con estas columnas y esta función.

-- Solo sobre la definición que se revisó (igual en producción, 22-dic-2026).
do $$
declare v_md5 text;
begin
  select md5(p.prosrc) into v_md5 from pg_proc p
   where p.oid = 'public.renovar_serie(text, text, integer, integer, uuid, text, boolean, date, date[])'::regprocedure;
  if v_md5 is distinct from '49cdb7a65f738ef49d46e28c2b8a7b40' then
    raise exception 'renovar_serie ha cambiado desde 20261012220000 (md5 %): revisar antes de aplicar', v_md5;
  end if;
end $$;

alter table public.series add column if not exists cada_semanas smallint not null default 1;
alter table public.series drop constraint if exists series_cada_semanas_rango;
alter table public.series add constraint series_cada_semanas_rango check (cada_semanas between 1 and 8);
alter table public.series add column if not exists semana_del_mes smallint;
alter table public.series drop constraint if exists series_semana_del_mes_rango;
alter table public.series add constraint series_semana_del_mes_rango check (semana_del_mes between 1 and 5);

alter table public.sesiones add column if not exists es_excepcion boolean not null default false;

create or replace function public.renovar_serie(
  p_studio_id text,
  p_serie_id text,
  p_periodo_visto integer,
  p_semanas integer,
  p_actor uuid default null,
  p_origen text default 'manual',
  p_simular boolean default false,
  -- Repetir este mes (12-oct-2026). Los dos a null = la renovación de siempre.
  p_hasta date default null,
  p_fechas date[] default null
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_tz constant text := 'Europe/Madrid';
  v_serie public.series%rowtype;
  v_periodo integer;
  v_semanas integer;
  v_ultima_fecha date;
  v_dia record;
  v_plantilla public.sesiones%rowtype;
  v_instructora text;
  v_titular text;
  v_ref_id text;
  v_hora time;
  v_duracion interval;
  v_fecha date;
  v_inicio timestamptz;
  v_constraint text;
  v_creadas integer := 0;
  v_omitidas jsonb := '[]'::jsonb;
  v_sin_instructora jsonb := '[]'::jsonb;
  v_instructora_inactiva boolean := false;
  v_plazas integer := 0;
  v_plazas_ids text[] := '{}';
  v_ids_dia text[];
  v_n integer;
  v_desde date;
  v_hasta date;
  v_res jsonb;
  v_dias_semana integer;
  i integer;
  -- Repetir este mes.
  v_modo_hasta constant boolean := p_hasta is not null;
  v_n_semanas integer;
  v_hubo_plantilla boolean := false;
  v_iteradas date[] := '{}';
  v_creadas_ids text[] := '{}';
  v_id text;
  v_f date;
  v_saltadas date[] := '{}';
  v_cada integer;
  v_mensual boolean;
  v_ventana integer;
  v_dia_mes date;
begin
  if p_origen not in ('manual', 'automatica') then
    raise exception 'ORIGEN_INVALIDO';
  end if;

  select * into v_serie from public.series where id = p_serie_id and studio_id = p_studio_id for update;
  if not found then
    raise exception 'SERIE_NO_ENCONTRADA';
  end if;

  -- La renovación automática se vuelve a comprobar con la fila ya bloqueada:
  -- si alguien la quita o marca «no renovar» mientras corre el barrido, no se
  -- renueva (y no se deshace esa decisión poniendo `no_renovar` a false).
  if p_origen = 'automatica' and (not v_serie.renovacion_automatica or v_serie.no_renovar) then
    raise exception 'SIN_RENOVACION_AUTOMATICA';
  end if;

  v_semanas := coalesce(p_semanas, v_serie.semanas_periodo);
  if v_semanas < 1 or v_semanas > 104 then
    raise exception 'SEMANAS_INVALIDAS';
  end if;

  -- El patrón de la serie: cada N semanas, o «el n-ésimo <día> de cada mes».
  v_mensual := v_serie.semana_del_mes is not null;
  v_cada := greatest(1, coalesce(v_serie.cada_semanas, 1));
  -- Cuántos días hacia atrás hay que mirar para ver todos los días de la semana
  -- que la serie usa en una vuelta del patrón.
  v_ventana := case when v_mensual then 35 else 7 * v_cada end;

  select coalesce(max(p.periodo), 0) into v_periodo from public.series_periodos p where p.serie_id = p_serie_id;

  if p_periodo_visto is not null and v_periodo > p_periodo_visto then
    select jsonb_build_object(
             'estado', 'ya_renovada', 'periodo', p.periodo, 'desde', p.desde, 'hasta', p.hasta,
             'creadas', p.sesiones_creadas, 'omitidas', p.omitidas, 'semanas', v_semanas,
             'renovacion_automatica', v_serie.renovacion_automatica)
      into v_res
      from public.series_periodos p where p.serie_id = p_serie_id and p.periodo = v_periodo;
    return v_res;
  end if;

  select max((s.inicio at time zone v_tz)::date) into v_ultima_fecha
    from public.sesiones s where s.serie_id = p_serie_id and s.studio_id = p_studio_id;
  if v_ultima_fecha is null then
    raise exception 'SERIE_SIN_CLASES';
  end if;

  -- La renovación sigue donde la anterior se quedó. Cada fecha que el ÚLTIMO
  -- período recorrió sin crear la clase cuenta como la última de su día de la
  -- semana, se saltara por lo que se saltara. Los días salen de la última
  -- semana de la serie, así que contar solo las clases creadas perdía un día:
  -- serie viernes+lunes con el último viernes cerrado → la última clase es el
  -- lunes, en su semana solo hay lunes, y la renovación siguiente (también la
  -- automática) dejaba de crear viernes, y con ellos sus clases fijas. Y si el
  -- día no se perdía, la renovación volvía a intentar la fecha saltada.
  -- 20261012210100 lo hizo solo con 'excluida'; aquí, todos los motivos que el
  -- bucle escribe al recorrer una fecha. Tienen que ir todos: si cuenta uno y
  -- otro no, la fecha que cuenta mueve la última semana hacia delante y deja
  -- fuera el día cuya fecha no contó. 'fuera_de_serie' no va: no es un día de
  -- la semana de la serie. Un motivo nuevo dentro del bucle va en esta lista.
  select coalesce(array_agg(distinct (o.v->>'fecha')::date), '{}') into v_saltadas
    from public.series_periodos p, jsonb_array_elements(p.omitidas) as o(v)
   where p.serie_id = p_serie_id and p.periodo = v_periodo
     and o.v->>'motivo' in ('excluida', 'pasada', 'cierre', 'ya_existe', 'sala_ocupada');
  v_ultima_fecha := greatest(v_ultima_fecha, (select max(d) from unnest(v_saltadas) as d));

  select count(distinct x.dow) into v_dias_semana from (
    select extract(dow from s.inicio at time zone v_tz)::int as dow
      from public.sesiones s
     where s.serie_id = p_serie_id and s.studio_id = p_studio_id
       and (s.inicio at time zone v_tz)::date > v_ultima_fecha - v_ventana
    union all
    select extract(dow from d)::int from unnest(v_saltadas) as d where d > v_ultima_fecha - v_ventana
  ) x;
  if not v_modo_hasta and v_semanas * v_dias_semana > 400 then
    raise exception 'DEMASIADAS_CLASES';
  end if;
  -- Repetir: hasta un día concreto, nunca hacia atrás ni a más de 400 días.
  if v_modo_hasta then
    if p_hasta < public.hoy_estudio() or p_hasta > public.hoy_estudio() + 400 then
      raise exception 'HASTA_INVALIDO';
    end if;
    if v_dias_semana * greatest(0, (p_hasta - v_ultima_fecha) / 7) > 400 then
      raise exception 'DEMASIADAS_CLASES';
    end if;
  end if;

  begin
    for v_dia in
      select x.dow, max(x.fecha) as ultima from (
        select extract(dow from s.inicio at time zone v_tz)::int as dow, (s.inicio at time zone v_tz)::date as fecha
          from public.sesiones s
         where s.serie_id = p_serie_id and s.studio_id = p_studio_id
           and (s.inicio at time zone v_tz)::date > v_ultima_fecha - v_ventana
        union all
        select extract(dow from d)::int, d from unnest(v_saltadas) as d where d > v_ultima_fecha - v_ventana
      ) x
       group by 1
       order by 2
    loop
      select s.* into v_plantilla
        from public.sesiones s
       where s.serie_id = p_serie_id and s.studio_id = p_studio_id
         and coalesce(s.cancelada, false) = false
         and extract(dow from s.inicio at time zone v_tz)::int = v_dia.dow
       -- Una excepción de una sola fecha (otra hora, otra sala, otra instructora)
       -- no es la plantilla; solo si no hay ninguna clase normal de ese día.
       order by s.es_excepcion, s.inicio desc
       limit 1;
      if not found then
        continue;
      end if;
      -- Un día de la semana que solo tiene excepciones (una clase movida de
      -- lunes a martes) no es un día de la serie: no se renueva.
      if v_plantilla.es_excepcion and exists (
        select 1 from public.sesiones s
         where s.serie_id = p_serie_id and s.studio_id = p_studio_id
           and coalesce(s.cancelada, false) = false and not s.es_excepcion
      ) then
        continue;
      end if;
      v_hubo_plantilla := true;

      select s.id, s.instructor_id into v_ref_id, v_instructora
        from public.sesiones s
       where s.serie_id = p_serie_id and s.studio_id = p_studio_id
         and coalesce(s.cancelada, false) = false and s.instructor_id is not null
         and extract(dow from s.inicio at time zone v_tz)::int = v_dia.dow
       order by s.es_excepcion, s.inicio desc
       limit 1;
      if v_ref_id is not null then
        select su.instructor_original_id into v_titular
          from public.sustituciones su
         where su.sesion_id = v_ref_id and su.estado = 'confirmada'
         order by su.resuelto_en desc nulls last
         limit 1;
        if v_titular is not null then
          v_instructora := v_titular;
        end if;
      end if;
      v_titular := null;
      v_ref_id := null;
      if v_instructora is not null and not exists (
        select 1 from public.instructores ins
         where ins.id = v_instructora and ins.studio_id = p_studio_id and coalesce(ins.activo, true)
      ) then
        v_instructora := null;
        v_instructora_inactiva := true;
      end if;

      v_hora := (v_plantilla.inicio at time zone v_tz)::time;
      v_duracion := v_plantilla.fin - v_plantilla.inicio;

      select count(*), coalesce(array_agg(pf.id), '{}') into v_n, v_ids_dia
        from public.plazas_fijas pf
       where pf.studio_id = p_studio_id and pf.estado = 'ACTIVA'
         and pf.sala_id = v_plantilla.sala_id and pf.dia_semana = v_dia.dow and pf.hora_inicio = v_hora
         and (pf.tipo_clase_id is null or pf.tipo_clase_id = v_plantilla.tipo_clase_id)
         and (pf.vigencia_hasta is null or pf.vigencia_hasta > v_dia.ultima);
      v_plazas := v_plazas + v_n;
      v_plazas_ids := v_plazas_ids || v_ids_dia;

      -- Repetir: cada día de la semana llega hasta p_hasta (diciembre tiene
      -- 4 lunes y 5 martes); la renovación de siempre, p_semanas para todos.
      -- Cuántas VECES toca este día: semanas del tramo entre el patrón.
      v_n_semanas := case
        when v_modo_hasta and v_mensual then greatest(0,
          (extract(year from p_hasta)::int * 12 + extract(month from p_hasta)::int)
          - (extract(year from v_dia.ultima)::int * 12 + extract(month from v_dia.ultima)::int))
        when v_modo_hasta then greatest(0, (p_hasta - v_dia.ultima) / (7 * v_cada))
        when v_mensual then greatest(1, round(v_semanas / 4.345)::int)
        else greatest(1, v_semanas / v_cada)
      end;

      for i in 1..v_n_semanas loop
        if v_mensual then
          -- El n-ésimo <día> del mes i-ésimo tras la última clase; 5 = el último.
          v_dia_mes := (date_trunc('month', v_dia.ultima) + make_interval(months => i))::date;
          v_fecha := v_dia_mes + ((v_dia.dow - extract(dow from v_dia_mes)::int + 7) % 7)
                     + 7 * (least(v_serie.semana_del_mes, 4) - 1);
          if v_serie.semana_del_mes = 5 and date_trunc('month', v_fecha + 7) = date_trunc('month', v_dia_mes) then
            v_fecha := v_fecha + 7;
          end if;
          if v_modo_hasta and v_fecha > p_hasta then
            exit;
          end if;
        else
          v_fecha := v_dia.ultima + 7 * v_cada * i;
        end if;
        v_inicio := (v_fecha + v_hora) at time zone v_tz;
        v_desde := least(coalesce(v_desde, v_fecha), v_fecha);
        v_hasta := greatest(coalesce(v_hasta, v_fecha), v_fecha);

        -- Repetir: solo las fechas marcadas, y nunca una que ya pasó.
        if v_modo_hasta then
          v_iteradas := v_iteradas || v_fecha;
          if p_fechas is not null and not (v_fecha = any(p_fechas)) then
            v_omitidas := v_omitidas || jsonb_build_object('fecha', v_fecha, 'motivo', 'excluida');
            continue;
          end if;
          if v_fecha < public.hoy_estudio() or v_inicio <= now() then
            v_omitidas := v_omitidas || jsonb_build_object('fecha', v_fecha, 'motivo', 'pasada');
            continue;
          end if;
        end if;

        -- NUEVO: día de cierre del centro. No se crea la clase; reservar y las
        -- plazas fijas ya se saltaban ese día, el calendario no.
        if public.fecha_en_cierre(p_studio_id, v_fecha) then
          v_omitidas := v_omitidas || jsonb_build_object('fecha', v_fecha, 'motivo', 'cierre');
          continue;
        end if;

        if exists (
          select 1 from public.sesiones s2
           where s2.studio_id = p_studio_id and s2.inicio = v_inicio
             and s2.sala_id is not distinct from v_plantilla.sala_id
             and coalesce(s2.cancelada, false) = false
        ) then
          v_omitidas := v_omitidas || jsonb_build_object('fecha', v_fecha, 'motivo', 'ya_existe');
          continue;
        end if;

        begin
          insert into public.sesiones (id, studio_id, tipo_clase_id, sala_id, instructor_id, inicio, fin,
                                       aforo_maximo, cancelada, notas, precio_puntual, serie_id)
          values ('ses-' || gen_random_uuid()::text, p_studio_id, v_plantilla.tipo_clase_id, v_plantilla.sala_id,
                  v_instructora, v_inicio, v_inicio + v_duracion, v_plantilla.aforo_maximo, false,
                  v_plantilla.notas, v_plantilla.precio_puntual, p_serie_id)
          returning id into v_id;
          v_creadas := v_creadas + 1;
          v_creadas_ids := v_creadas_ids || v_id;
        exception when exclusion_violation then
          get stacked diagnostics v_constraint = constraint_name;
          if v_constraint = 'sesiones_instructor_sin_solape' then
            begin
              insert into public.sesiones (id, studio_id, tipo_clase_id, sala_id, instructor_id, inicio, fin,
                                           aforo_maximo, cancelada, notas, precio_puntual, serie_id)
              values ('ses-' || gen_random_uuid()::text, p_studio_id, v_plantilla.tipo_clase_id, v_plantilla.sala_id,
                      null, v_inicio, v_inicio + v_duracion, v_plantilla.aforo_maximo, false,
                      v_plantilla.notas, v_plantilla.precio_puntual, p_serie_id)
              returning id into v_id;
              v_creadas := v_creadas + 1;
              v_creadas_ids := v_creadas_ids || v_id;
              v_sin_instructora := v_sin_instructora || to_jsonb(v_fecha);
            exception when exclusion_violation then
              v_omitidas := v_omitidas || jsonb_build_object('fecha', v_fecha, 'motivo', 'sala_ocupada');
            end;
          else
            v_omitidas := v_omitidas || jsonb_build_object('fecha', v_fecha, 'motivo', 'sala_ocupada');
          end if;
        end;
      end loop;
    end loop;

    if v_modo_hasta then
      -- Todas las clases canceladas: lo mismo que la renovación de siempre.
      if not v_hubo_plantilla then
        raise exception 'SERIE_SIN_CLASES';
      end if;
      -- Una fecha pedida que esta serie no tiene: se dice, no se crea.
      foreach v_f in array coalesce(p_fechas, '{}'::date[]) loop
        if not (v_f = any(v_iteradas)) then
          v_omitidas := v_omitidas || jsonb_build_object('fecha', v_f, 'motivo', 'fuera_de_serie');
        end if;
      end loop;
    elsif v_desde is null then
      raise exception 'SERIE_SIN_CLASES';
    end if;

    v_res := jsonb_build_object(
      'estado', case when p_simular then 'simulacion' when v_creadas = 0 then 'sin_cambios' else 'renovada' end,
      'periodo_actual', v_periodo, 'periodo', v_periodo + 1, 'semanas', v_semanas,
      'desde', v_desde, 'hasta', v_hasta, 'creadas', v_creadas, 'omitidas', v_omitidas,
      'sin_instructora', v_sin_instructora, 'instructora_inactiva', v_instructora_inactiva,
      'plazas_fijas', v_plazas, 'plazas_fijas_ids', to_jsonb(v_plazas_ids),
      'renovacion_automatica', v_serie.renovacion_automatica);
    -- Repetir: las fechas que la serie tiene en el rango (ConfirmarFechas las
    -- enseña) y las clases creadas (HuellaDeCreacion las señala). Solo en ese
    -- modo: la renovación de siempre devuelve exactamente lo de antes.
    if v_modo_hasta then
      v_res := v_res || jsonb_build_object(
        'fechas', (select coalesce(jsonb_agg(d order by d), '[]'::jsonb) from (select distinct unnest(v_iteradas) as d) x),
        'creadas_ids', to_jsonb(v_creadas_ids));
    end if;

    if p_simular then
      raise exception using errcode = 'TSIMU', message = 'SIMULACION';
    end if;
  exception when sqlstate 'TSIMU' then
    return v_res;
  end;

  if v_creadas > 0 then
    insert into public.series_periodos (serie_id, periodo, studio_id, desde, hasta, origen, creado_por, sesiones_creadas, omitidas)
    values (p_serie_id, v_periodo + 1, p_studio_id, v_desde, v_hasta, p_origen, p_actor, v_creadas, v_omitidas);
    -- Repetir un mes no cambia cómo se renueva la serie: ni su tramo ni su «no renovar».
    if not v_modo_hasta then
      update public.series set semanas_periodo = v_semanas, no_renovar = false where id = p_serie_id;
    end if;
  end if;

  return v_res;
end;
$function$;

-- Misma firma: conserva los grants. Se repiten los tres pasos y se comprueban.
revoke all on function public.renovar_serie(text, text, integer, integer, uuid, text, boolean, date, date[]) from public, anon, authenticated;
grant execute on function public.renovar_serie(text, text, integer, integer, uuid, text, boolean, date, date[]) to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.renovar_serie(text, text, integer, integer, uuid, text, boolean, date, date[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.renovar_serie(text, text, integer, integer, uuid, text, boolean, date, date[])', 'EXECUTE') then
    raise exception 'renovar_serie quedó ejecutable desde el navegador';
  end if;
  if not has_function_privilege('service_role', 'public.renovar_serie(text, text, integer, integer, uuid, text, boolean, date, date[])', 'EXECUTE') then
    raise exception 'renovar_serie sin EXECUTE para service_role';
  end if;
end $$;
