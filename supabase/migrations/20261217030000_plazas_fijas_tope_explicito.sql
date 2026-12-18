-- Tope EXPLÍCITO de clientes con clase fija por tipo de clase («2 fijas de 4 en Reformer», «3 de 5 en Red Pilates»).
--
-- Hasta ahora el único tope era el de la aprobación automática (un % del aforo, `dar_plaza_fija_con_cupo`): el mostrador y la
-- aprobación manual no tenían ninguno. Son TRES números distintos y no se mezclan:
--   · aforo real de cada fecha  → `aforo_efectivo(sesion)`; lo mira el motor al reservar cada día.
--   · tope explícito de fijas   → `tipos_clase.max_plazas_fijas` (esta migración). Lo manda el estudio y NINGUNA vía lo supera.
--   · umbral de aprobación auto → % del aforo (`plaza_fija_aprobacion`); solo decide si una petición entra sola o la mira el estudio.
--
-- NULL (de serie, y todos los tipos que existen) = sin tope propio: nada cambia para ningún estudio hasta que lo ponga.
-- Cuenta PERSONAS distintas con plaza ACTIVA o PAUSADA y vigente en la franja (sala + día + hora): una clienta con dos filas
-- acotadas a tipos distintos ocupa un solo sitio (misma regla que ya usaba el cupo automático). Una pausada sigue siendo
-- del grupo: pausar no libera el sitio fijo (se libera la fecha, no la pertenencia).
--
-- Tres vías (horario/app, checkout y mostrador) → un solo candado: la función de abajo y un trigger comparten el mismo
-- advisory lock por franja, así que dos altas simultáneas no se quedan con el último sitio, entre en la tabla por donde entre
-- (panel, aprobación, importador o SQL).

set lock_timeout = '5s';

alter table public.tipos_clase
  add column if not exists max_plazas_fijas integer;

do $$ begin
  alter table public.tipos_clase
    add constraint tipos_clase_max_plazas_fijas_valido check (max_plazas_fijas is null or max_plazas_fijas > 0);
exception when duplicate_object then null; end $$;

comment on column public.tipos_clase.max_plazas_fijas is
  'Tope explícito de clientes con clase fija por franja (sala+día+hora) de este tipo. NULL = sin tope propio. Lo aplica el trigger plazas_fijas_tope_explicito y dar_plaza_fija_con_cupo.';

-- Personas distintas con plaza ACTIVA/PAUSADA y vigente en la franja, sin contar a `p_excluir_socio` (quien está pidiendo: si ya
-- tiene sitio en la franja, no ocupa otro).
create or replace function public.plaza_fija_ocupadas(
  p_studio_id text, p_sala_id text, p_dia smallint, p_hora time, p_tipo_clase_id text, p_excluir_socio text default null)
returns integer
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select count(distinct pf.socio_id)::integer
    from public.plazas_fijas as pf
   where pf.studio_id = p_studio_id
     and pf.estado in ('ACTIVA', 'PAUSADA')
     and (pf.vigencia_hasta is null or pf.vigencia_hasta >= (now() at time zone 'Europe/Madrid')::date)
     and pf.sala_id = p_sala_id
     and pf.dia_semana = p_dia
     and pf.hora_inicio = p_hora
     and (pf.tipo_clase_id is null or p_tipo_clase_id is null or pf.tipo_clase_id = p_tipo_clase_id)
     and (p_excluir_socio is null or pf.socio_id <> p_excluir_socio);
$function$;

revoke all on function public.plaza_fija_ocupadas(text, text, smallint, time, text, text) from public, anon, authenticated;
grant execute on function public.plaza_fija_ocupadas(text, text, smallint, time, text, text) to service_role;

create or replace function public.plaza_fija_lock_franja(p_studio_id text, p_sala_id text, p_dia smallint, p_hora time)
returns void
language sql
set search_path to 'public', 'pg_temp'
as $function$
  -- Misma clave que usaba `dar_plaza_fija_con_cupo`: un solo candado por franja para todas las vías.
  select pg_advisory_xact_lock(hashtext(p_studio_id || ':franja:' || p_sala_id || ':' || p_dia::text || ':' || p_hora::text));
$function$;

revoke all on function public.plaza_fija_lock_franja(text, text, smallint, time) from public, anon, authenticated;
grant execute on function public.plaza_fija_lock_franja(text, text, smallint, time) to service_role;

-- Aprobación automática: el umbral (`p_cupo`, % del aforo) Y el tope explícito, contados bajo el mismo candado que el trigger.
-- Devuelve 'SIN_CUPO_FIJO' si manda el tope del estudio y 'SIN_CUPO' si es solo el umbral de lo automático.
create or replace function public.dar_plaza_fija_con_cupo(
  p_studio_id text,
  p_fila      jsonb,
  p_cupo      integer
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_dia      smallint := (p_fila ->> 'dia_semana')::smallint;
  v_hora     time     := (p_fila ->> 'hora_inicio')::time;
  v_sala     text     := p_fila ->> 'sala_id';
  v_tipo     text     := nullif(p_fila ->> 'tipo_clase_id', '');
  v_socio    text     := p_fila ->> 'socio_id';
  v_ocupadas integer;
  v_tope     integer;
begin
  perform public.plaza_fija_lock_franja(p_studio_id, v_sala, v_dia, v_hora);

  -- Una clienta solo ocupa un sitio aunque tenga más de una plaza compatible; si ya lo tiene, no cuenta contra sí misma.
  v_ocupadas := public.plaza_fija_ocupadas(p_studio_id, v_sala, v_dia, v_hora, v_tipo, v_socio);

  select tc.max_plazas_fijas into v_tope
    from public.tipos_clase as tc where tc.id = v_tipo and tc.studio_id = p_studio_id;

  if v_tope is not null and v_ocupadas >= v_tope then
    return jsonb_build_object('ok', false, 'codigo', 'SIN_CUPO_FIJO', 'ocupadas', v_ocupadas, 'cupo', v_tope);
  end if;
  if p_cupo is not null and v_ocupadas >= p_cupo then
    return jsonb_build_object('ok', false, 'codigo', 'SIN_CUPO', 'ocupadas', v_ocupadas, 'cupo', p_cupo);
  end if;

  insert into public.plazas_fijas (id, studio_id, socio_id, dia_semana, hora_inicio, sala_id, tipo_clase_id, spot_id, vigencia_desde, vigencia_hasta, estado)
  values (
    p_fila ->> 'id', p_studio_id, v_socio, v_dia, v_hora, v_sala, v_tipo, nullif(p_fila ->> 'spot_id', ''),
    (p_fila ->> 'vigencia_desde')::date, nullif(p_fila ->> 'vigencia_hasta', '')::date, 'ACTIVA'
  );

  return jsonb_build_object('ok', true, 'id', p_fila ->> 'id');
end;
$function$;

revoke all on function public.dar_plaza_fija_con_cupo(text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.dar_plaza_fija_con_cupo(text, jsonb, integer) to service_role;

-- Red de seguridad para el resto de caminos (mostrador, importador, reactivar, mover de franja): el trigger aplica el tope
-- explícito bajo el mismo candado. Una actualización que no cambia la franja ni reactiva una BAJA no se toca: así un tope puesto
-- DESPUÉS de que hubiera más fijas no rompe pausas, fechas ni sitios de quienes ya están dentro.
create or replace function public.plazas_fijas_tope_explicito()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_tope integer;
  v_ocupadas integer;
begin
  if NEW.estado not in ('ACTIVA', 'PAUSADA') or NEW.tipo_clase_id is null then
    return NEW;
  end if;
  if TG_OP = 'UPDATE'
     and OLD.estado in ('ACTIVA', 'PAUSADA')
     and OLD.sala_id is not distinct from NEW.sala_id and OLD.dia_semana = NEW.dia_semana
     and OLD.hora_inicio = NEW.hora_inicio and OLD.tipo_clase_id is not distinct from NEW.tipo_clase_id then
    return NEW;
  end if;

  select tc.max_plazas_fijas into v_tope
    from public.tipos_clase as tc where tc.id = NEW.tipo_clase_id and tc.studio_id = NEW.studio_id;
  if v_tope is null then
    return NEW;
  end if;

  perform public.plaza_fija_lock_franja(NEW.studio_id, NEW.sala_id, NEW.dia_semana, NEW.hora_inicio);
  v_ocupadas := public.plaza_fija_ocupadas(NEW.studio_id, NEW.sala_id, NEW.dia_semana, NEW.hora_inicio, NEW.tipo_clase_id, NEW.socio_id);
  if v_ocupadas >= v_tope then
    raise exception 'PLAZAS_FIJAS_SIN_CUPO_FIJO: la franja ya tiene % de % clientes con clase fija', v_ocupadas, v_tope
      using errcode = 'P0001';
  end if;
  return NEW;
end;
$function$;

drop trigger if exists plazas_fijas_tope_explicito on public.plazas_fijas;
create trigger plazas_fijas_tope_explicito
  before insert or update on public.plazas_fijas
  for each row execute function public.plazas_fijas_tope_explicito();

do $$ begin
  if has_function_privilege('anon', 'public.dar_plaza_fija_con_cupo(text,jsonb,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.dar_plaza_fija_con_cupo(text,jsonb,integer)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.dar_plaza_fija_con_cupo(text,jsonb,integer)', 'EXECUTE') then
    raise exception 'dar_plaza_fija_con_cupo: permisos inesperados';
  end if;
end $$;
