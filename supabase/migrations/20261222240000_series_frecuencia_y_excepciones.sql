-- Recurrencia: cada N semanas, mensual y excepciones de una sola fecha.
--
--  · `series.cada_semanas` (1 = cada semana, como todas las que ya existen) y
--    `series.semana_del_mes` (no nulo = mensual: 1–4, 5 = la última). Los
--    escribe el servidor (`/api/series/renovar`, accion 'patron').
--  · `sesiones.es_excepcion`: esta fecha se cambió SOLA. `renovar_serie` no la
--    usa de plantilla, así mover una clase no mueve la serie entera al renovarla.
--  · `sesiones.fecha_original`: la fecha de la serie que ocupaba una clase movida
--    a otro día. La pone un trigger (panel, Manager, sustituciones: cualquier
--    camino), y `renovar_serie` cuenta la clase en esa fecha: no la vuelve a
--    crear ni toma el día nuevo como día de la serie.
--  · `renovar_serie` es la de 20261012220000 con esos cambios; con
--    `cada_semanas = 1`, sin mensual y sin clases movidas hace lo mismo que antes.
--  · `editar_serie_desde` (20260915094312) no marca excepciones: es la serie.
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
alter table public.sesiones add column if not exists fecha_original date;

create or replace function public.sesiones_marcar_excepcion()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_antes date := (old.inicio at time zone 'Europe/Madrid')::date;
  v_ahora date := (new.inicio at time zone 'Europe/Madrid')::date;
begin
  if old.serie_id is null or coalesce(current_setting('tentare.edicion_serie', true), '') = 'on' then
    return new;
  end if;
  -- Todo lo que la renovación copia de una clase. Un valor que pasa a NULL (sala
  -- borrada, notas anonimizadas) no cuenta. La instructora la marca el panel:
  -- una reasignación en bloque no es una excepción.
  if new.inicio is distinct from old.inicio
     or new.fin - new.inicio is distinct from old.fin - old.inicio
     -- Bajar el aforo de una clase que ya no cabía en su sala (se redujo la
     -- sala) es ajustar la serie, no una excepción.
     or (new.aforo_maximo is distinct from old.aforo_maximo and not coalesce(
           new.aforo_maximo < old.aforo_maximo and exists (
             select 1 from public.salas sa where sa.id = new.sala_id
              and old.aforo_maximo > sa.capacidad and new.aforo_maximo >= sa.capacidad), false))
     or (new.sala_id is not null and new.sala_id is distinct from old.sala_id)
     or (new.tipo_clase_id is not null and new.tipo_clase_id is distinct from old.tipo_clase_id)
     or (new.notas is not null and new.notas is distinct from old.notas)
     or (new.precio_puntual is not null and new.precio_puntual is distinct from old.precio_puntual) then
    new.es_excepcion := true;
  end if;
  -- La fecha de la serie la lleva la base: escribirla a mano no la cambia.
  new.fecha_original := case
    when v_ahora = v_antes then old.fecha_original
    else nullif(coalesce(old.fecha_original, v_antes), v_ahora)
  end;
  return new;
end;
$function$;

drop trigger if exists sesiones_marcar_excepcion on public.sesiones;
create trigger sesiones_marcar_excepcion
  before update of inicio, fin, sala_id, tipo_clase_id, aforo_maximo, notas, precio_puntual, fecha_original on public.sesiones
  for each row execute function public.sesiones_marcar_excepcion();

-- ── Qué clase de la serie manda ─────────────────────────────────────────────
-- La última que sea «de la serie»: no movida de día y, o sin marcar, o igual que
-- la anterior de su día (dos seguidas iguales son el patrón nuevo, no una
-- excepción: así un cambio hecho clase a clase no se deshace al renovar).
-- Si ninguna vale, la última.
create or replace function public.serie_sesion_plantilla(
  p_studio_id text, p_serie_id text, p_dow integer, p_por_instructora boolean
)
returns text
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select t.id from (
    select s.id,
           coalesce(s.fecha_original, (s.inicio at time zone 'Europe/Madrid')::date) as dia,
           s.fecha_original is null and (not s.es_excepcion or case
             when p_por_instructora then s.instructor_id is not distinct from lead(s.instructor_id) over w
             else row((s.inicio at time zone 'Europe/Madrid')::time, s.fin - s.inicio, s.sala_id, s.tipo_clase_id, s.aforo_maximo, s.notas, s.precio_puntual)
                  is not distinct from row(lead((s.inicio at time zone 'Europe/Madrid')::time) over w,
                    lead(s.fin - s.inicio) over w, lead(s.sala_id) over w, lead(s.tipo_clase_id) over w,
                    lead(s.aforo_maximo) over w, lead(s.notas) over w, lead(s.precio_puntual) over w)
           end) as vale
      from public.sesiones s
     where s.serie_id = p_serie_id and s.studio_id = p_studio_id
       and coalesce(s.cancelada, false) = false
       and (not p_por_instructora or s.instructor_id is not null)
       and (p_dow is null or extract(dow from coalesce(s.fecha_original, (s.inicio at time zone 'Europe/Madrid')::date))::int = p_dow)
    window w as (
      partition by extract(dow from coalesce(s.fecha_original, (s.inicio at time zone 'Europe/Madrid')::date))
      order by s.inicio desc)
  ) t
  order by t.vale desc, t.dia desc
  limit 1
$function$;
revoke all on function public.serie_sesion_plantilla(text, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.serie_sesion_plantilla(text, text, integer, boolean) to service_role;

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

  select max(coalesce(s.fecha_original, (s.inicio at time zone v_tz)::date)) into v_ultima_fecha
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
    select extract(dow from coalesce(s.fecha_original, (s.inicio at time zone v_tz)::date))::int as dow
      from public.sesiones s
     where s.serie_id = p_serie_id and s.studio_id = p_studio_id
       and coalesce(s.fecha_original, (s.inicio at time zone v_tz)::date) > v_ultima_fecha - v_ventana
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
        select extract(dow from coalesce(s.fecha_original, (s.inicio at time zone v_tz)::date))::int as dow, coalesce(s.fecha_original, (s.inicio at time zone v_tz)::date) as fecha
          from public.sesiones s
         where s.serie_id = p_serie_id and s.studio_id = p_studio_id
           and coalesce(s.fecha_original, (s.inicio at time zone v_tz)::date) > v_ultima_fecha - v_ventana
        union all
        select extract(dow from d)::int, d from unnest(v_saltadas) as d where d > v_ultima_fecha - v_ventana
      ) x
       group by 1
       order by 2
    loop
      select s.* into v_plantilla
        from public.sesiones s
       where s.id = public.serie_sesion_plantilla(p_studio_id, p_serie_id, v_dia.dow, false);
      if not found then
        continue;
      end if;
      v_hubo_plantilla := true;

      select s.id, s.instructor_id into v_ref_id, v_instructora
        from public.sesiones s
       where s.id = public.serie_sesion_plantilla(p_studio_id, p_serie_id, v_dia.dow, true);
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

-- ── editar_serie_desde: la de 20260915094312 sin marcar excepciones ─────────
do $$
declare v_md5 text;
begin
  select md5(p.prosrc) into v_md5 from pg_proc p
   where p.oid = 'public.editar_serie_desde(text, text, text, text, text, integer, text, text, text)'::regprocedure;
  if v_md5 is distinct from 'aa32833a0f0fcf740b034d0d6873b4d0' then
    raise exception 'editar_serie_desde ha cambiado desde 20260915094312 (md5 %): revisar antes de aplicar', v_md5;
  end if;
end $$;

create or replace function public.editar_serie_desde(p_studio_id text, p_sesion_origen_id text, p_tipo_clase_id text, p_sala_id text, p_instructor_id text, p_aforo_maximo integer, p_notas text, p_hora_inicio text, p_hora_fin text)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_tz     constant text := 'Europe/Madrid';
  v_serie  text;
  v_inicio timestamptz;
  v_count  integer;
  -- plazas fijas
  v_fecha_desde date;
  v_slot        record;
  v_pf          record;
  v_ajenas_desde_cambio boolean;
  v_ajenas_antes_cambio boolean;
  v_nuevo_tipo  text;
  v_nuevo_spot  text;
begin
  perform public.validar_studio_mismatch(p_studio_id);

  select serie_id, inicio into v_serie, v_inicio
    from sesiones
   where id = p_sesion_origen_id and studio_id = p_studio_id;
  if not found then
    raise exception 'SESION_NO_ENCONTRADA';
  end if;

  if p_sala_id is not null and not exists (select 1 from salas where id = p_sala_id and studio_id = p_studio_id) then
    raise exception 'SALA_NO_PERTENECE_AL_STUDIO';
  end if;

  if p_instructor_id is not null and not exists (select 1 from instructores where id = p_instructor_id and studio_id = p_studio_id) then
    raise exception 'INSTRUCTOR_NO_PERTENECE_AL_STUDIO';
  end if;

  if p_tipo_clase_id is not null and not exists (select 1 from tipos_clase where id = p_tipo_clase_id and studio_id = p_studio_id) then
    raise exception 'TIPO_CLASE_NO_PERTENECE_AL_STUDIO';
  end if;

  -- Una instructora solo puede editar SU serie y no puede reasignarla: mismo
  -- criterio que sesiones_escritura_update (20260730109000).
  if not public.es_llamada_servicio() and public.current_rol() = 'INSTRUCTOR' then
    if p_instructor_id is distinct from public.current_instructor_id() then
      raise exception 'NO_AUTORIZADO';
    end if;
    if exists (
      select 1 from sesiones s
      where s.studio_id = p_studio_id
        and s.inicio >= v_inicio
        and (
          (v_serie is not null and s.serie_id = v_serie)
          or (v_serie is null and s.id = p_sesion_origen_id)
        )
        and s.instructor_id is distinct from public.current_instructor_id()
    ) then
      raise exception 'NO_AUTORIZADO';
    end if;
  end if;

  -- ── Plazas fijas ancladas a los slots que se van a mover ──────────────────
  -- Va ANTES del update de sesiones (se necesitan sus valores de ahora, que el
  -- update pisa) y en la misma transacción (ver cabecera). Solo series, y solo
  -- con sala destino: una plaza fija se ancla a una sala (NOT NULL), sin ella
  -- no hay a dónde moverla.
  if v_serie is not null and p_sala_id is not null then
    v_fecha_desde := (v_inicio at time zone v_tz)::date;

    for v_slot in
      select distinct
        s.sala_id,
        (s.inicio at time zone v_tz)::time                       as hora_inicio,
        s.tipo_clase_id,
        extract(dow from s.inicio at time zone v_tz)::smallint   as dia_semana
      from sesiones s
      where s.studio_id = p_studio_id
        and s.inicio >= v_inicio
        and s.sala_id is not null
        and s.serie_id = v_serie
    loop
      -- Sesiones futuras del slot viejo AJENAS a este update (otra serie,
      -- sueltas, o de esta misma serie pero anteriores al origen): son las
      -- que dicen si ese slot sigue teniendo clase, y desde cuándo.
      select
        coalesce(bool_or((s2.inicio at time zone v_tz)::date >= v_fecha_desde), false),
        coalesce(bool_or((s2.inicio at time zone v_tz)::date <  v_fecha_desde), false)
      into v_ajenas_desde_cambio, v_ajenas_antes_cambio
      from sesiones s2
      where s2.studio_id = p_studio_id
        and s2.inicio >= now()
        and coalesce(s2.cancelada, false) = false
        and s2.sala_id = v_slot.sala_id
        and (s2.inicio at time zone v_tz)::time = v_slot.hora_inicio
        and extract(dow from s2.inicio at time zone v_tz) = v_slot.dia_semana
        and (s2.serie_id is distinct from v_serie or s2.inicio < v_inicio);

      -- El slot viejo sigue con clase más allá del cambio: no se toca nada.
      if v_ajenas_desde_cambio then
        continue;
      end if;

      for v_pf in
        select pf.*
        from plazas_fijas pf
        where pf.studio_id = p_studio_id
          and pf.estado in ('ACTIVA', 'PAUSADA')
          and pf.sala_id = v_slot.sala_id
          and pf.dia_semana = v_slot.dia_semana
          and pf.hora_inicio = v_slot.hora_inicio
          and (pf.tipo_clase_id is null or pf.tipo_clase_id = v_slot.tipo_clase_id)
          and (pf.vigencia_hasta is null or pf.vigencia_hasta >= v_fecha_desde)
          -- Solo si el slot cambia DE VERDAD para esta plaza (cambiar solo la
          -- instructora o el aforo no mueve nada).
          and (
            pf.sala_id <> p_sala_id
            or pf.hora_inicio <> p_hora_inicio::time
            or (pf.tipo_clase_id is not null and pf.tipo_clase_id is distinct from p_tipo_clase_id)
          )
        order by pf.creada_en, pf.id
      loop
        v_nuevo_tipo := case when v_pf.tipo_clase_id is null then null else p_tipo_clase_id end;
        v_nuevo_spot := case when v_pf.sala_id = p_sala_id then v_pf.spot_id else null end;

        if v_ajenas_antes_cambio and v_pf.vigencia_desde < v_fecha_desde then
          -- Partir: el tramo viejo termina la víspera; el nuevo hereda estado,
          -- fin de vigencia, pausa y ANTIGÜEDAD.
          update plazas_fijas set vigencia_hasta = v_fecha_desde - 1 where id = v_pf.id;
          begin
            insert into plazas_fijas (id, studio_id, socio_id, dia_semana, hora_inicio, sala_id, tipo_clase_id, spot_id, vigencia_desde, vigencia_hasta, estado, pausa_desde, pausa_hasta, creada_en)
            values ('pf-' || gen_random_uuid()::text, v_pf.studio_id, v_pf.socio_id, v_pf.dia_semana, p_hora_inicio::time, p_sala_id,
                    v_nuevo_tipo, v_nuevo_spot, v_fecha_desde, v_pf.vigencia_hasta, v_pf.estado, v_pf.pausa_desde, v_pf.pausa_hasta, v_pf.creada_en);
          exception when exclusion_violation then
            insert into plazas_fijas (id, studio_id, socio_id, dia_semana, hora_inicio, sala_id, tipo_clase_id, spot_id, vigencia_desde, vigencia_hasta, estado, pausa_desde, pausa_hasta, creada_en)
            values ('pf-' || gen_random_uuid()::text, v_pf.studio_id, v_pf.socio_id, v_pf.dia_semana, p_hora_inicio::time, p_sala_id,
                    v_nuevo_tipo, null, v_fecha_desde, v_pf.vigencia_hasta, v_pf.estado, v_pf.pausa_desde, v_pf.pausa_hasta, v_pf.creada_en);
          end;
        else
          -- En sitio: mismo id, misma antigüedad (y su pausa, que no se toca).
          begin
            update plazas_fijas
               set hora_inicio = p_hora_inicio::time, sala_id = p_sala_id, tipo_clase_id = v_nuevo_tipo, spot_id = v_nuevo_spot
             where id = v_pf.id;
          exception when exclusion_violation then
            update plazas_fijas
               set hora_inicio = p_hora_inicio::time, sala_id = p_sala_id, tipo_clase_id = v_nuevo_tipo, spot_id = null
             where id = v_pf.id;
          end;
        end if;
      end loop;
    end loop;
  end if;

  -- Cambiar la serie no convierte sus clases en excepciones (ver el trigger).
  perform set_config('tentare.edicion_serie', 'on', true);
  update sesiones s
     set es_excepcion  = false,
         tipo_clase_id = p_tipo_clase_id,
         sala_id       = p_sala_id,
         instructor_id = p_instructor_id,
         aforo_maximo  = p_aforo_maximo,
         notas         = p_notas,
         inicio        = (((s.inicio at time zone v_tz)::date + p_hora_inicio::time) at time zone v_tz),
         fin           = (((s.inicio at time zone v_tz)::date + p_hora_fin::time)    at time zone v_tz)
   where s.studio_id = p_studio_id
     and s.inicio >= v_inicio
     and (
       (v_serie is not null and s.serie_id = v_serie)
       or (v_serie is null and s.id = p_sesion_origen_id)
     );

  get diagnostics v_count = row_count;
  perform set_config('tentare.edicion_serie', '', true);
  return v_count;
end;
$function$;

revoke all on function public.editar_serie_desde(text, text, text, text, text, integer, text, text, text) from public, anon;
grant execute on function public.editar_serie_desde(text, text, text, text, text, integer, text, text, text) to authenticated, service_role;

-- ── series_por_renovar: la de 20260915122409 con el patrón y las excepciones ─
do $$
declare v_md5 text;
begin
  select md5(p.prosrc) into v_md5 from pg_proc p
   where p.oid = 'public.series_por_renovar(text, integer)'::regprocedure;
  if v_md5 is distinct from '92a2e55c10f340046f135a69b92c2c06' then
    raise exception 'series_por_renovar ha cambiado desde 20260915122409 (md5 %): revisar antes de aplicar', v_md5;
  end if;
end $$;

create or replace function public.series_por_renovar(p_studio_id text, p_dias integer default 30)
 returns table(
   serie_id text, ultima_fecha date, dia_semana integer, hora time, sala_id text, tipo_clase_id text,
   instructor_id text, aforo integer, periodo integer, semanas_periodo integer, plazas_fijas integer,
   terminada boolean, renovacion_automatica boolean, aviso_tramo text, aviso_fin date
 )
 language plpgsql
 stable
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  return query
  with ultimas as (
    select se.id as sid, se.semanas_periodo as sem, se.renovacion_automatica as auto,
           se.aviso_tramo as tramo, se.aviso_fin as afin,
           se.cada_semanas as cada, se.semana_del_mes as sdm,
           max(coalesce(s.fecha_original, (s.inicio at time zone 'Europe/Madrid')::date)) filter (where not coalesce(s.cancelada, false)) as viva
      from public.series se
      join public.sesiones s on s.serie_id = se.id and s.studio_id = se.studio_id
     where se.studio_id = p_studio_id and not se.no_renovar
     group by se.id, se.semanas_periodo, se.renovacion_automatica, se.aviso_tramo, se.aviso_fin, se.cada_semanas, se.semana_del_mes
  ),
  candidatas as (
    select u.sid, u.sem, u.auto, u.tramo, u.afin, u.viva, u.cada, u.sdm
      from ultimas u
     where u.viva is not null
       and u.viva between v_hoy - 14 and v_hoy + p_dias
       and (select count(*) from public.sesiones c
             where c.serie_id = u.sid and c.studio_id = p_studio_id and coalesce(c.cancelada, false)
               and coalesce(c.fecha_original, (c.inicio at time zone 'Europe/Madrid')::date) > u.viva) < 2
  ),
  con_plantilla as (
    select c.sid, c.sem, c.auto, c.tramo, c.afin, c.viva, pl.inicio as pl_inicio, pl.sala_id as pl_sala,
           pl.tipo_clase_id as pl_tipo, pl.instructor_id as pl_instructora, pl.aforo_maximo as pl_aforo,
           c.cada, c.sdm, coalesce(pl.fecha_original, (pl.inicio at time zone 'Europe/Madrid')::date) as pl_dia
      from candidatas c
      cross join lateral (
        select s.* from public.sesiones s
         where s.id = public.serie_sesion_plantilla(p_studio_id, c.sid, null, false)
      ) pl
  )
  select cp.sid,
         cp.viva,
         extract(dow from cp.pl_inicio at time zone 'Europe/Madrid')::integer,
         (cp.pl_inicio at time zone 'Europe/Madrid')::time,
         cp.pl_sala,
         cp.pl_tipo,
         cp.pl_instructora,
         cp.pl_aforo,
         (select coalesce(max(p.periodo), 1) from public.series_periodos p where p.serie_id = cp.sid)::integer,
         cp.sem,
         (select count(*) from public.plazas_fijas pf
           where pf.studio_id = p_studio_id and pf.estado = 'ACTIVA' and pf.sala_id = cp.pl_sala
             and pf.dia_semana = extract(dow from cp.pl_inicio at time zone 'Europe/Madrid')
             and pf.hora_inicio = (cp.pl_inicio at time zone 'Europe/Madrid')::time
             and (pf.tipo_clase_id is null or pf.tipo_clase_id = cp.pl_tipo)
             and (pf.vigencia_hasta is null or pf.vigencia_hasta > cp.viva))::integer,
         cp.viva < v_hoy,
         cp.auto,
         cp.tramo,
         cp.afin
    from con_plantilla cp
   where not exists (
     select 1 from public.sesiones o
      where o.studio_id = p_studio_id and o.sala_id = cp.pl_sala
        and not coalesce(o.cancelada, false)
        and o.serie_id is distinct from cp.sid
        and (o.inicio at time zone 'Europe/Madrid')::date > cp.viva
        and (o.inicio at time zone 'Europe/Madrid')::date <= cp.viva + case when cp.sdm is not null then 35 else greatest(14, 7 * cp.cada) end
        -- Solo si ocupa una fecha que ESTA serie crearía: dos quincenales que se
        -- alternan en el mismo hueco no son la continuación una de otra.
        and case
          when cp.sdm = 5 then date_trunc('month', (o.inicio at time zone 'Europe/Madrid')::date + 7)
                               <> date_trunc('month', (o.inicio at time zone 'Europe/Madrid')::date)
          when cp.sdm is not null then (extract(day from (o.inicio at time zone 'Europe/Madrid'))::int - 1) / 7 + 1 = cp.sdm
          else ((o.inicio at time zone 'Europe/Madrid')::date - cp.pl_dia) % (7 * cp.cada) = 0
        end
        and extract(dow from o.inicio at time zone 'Europe/Madrid') = extract(dow from cp.pl_inicio at time zone 'Europe/Madrid')
        and (o.inicio at time zone 'Europe/Madrid')::time = (cp.pl_inicio at time zone 'Europe/Madrid')::time
   )
   order by cp.viva, cp.sid;
end;
$function$;

revoke all on function public.series_por_renovar(text, integer) from public, anon, authenticated;
grant execute on function public.series_por_renovar(text, integer) to service_role;
