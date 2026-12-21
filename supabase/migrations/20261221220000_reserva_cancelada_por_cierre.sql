-- Marca POSITIVA de las reservas que canceló el cierre del centro (festivo, puente, reforma).
--
-- Hasta ahora una reserva cancelada por el cierre quedaba CANCELADA con `cancelada_motivo` NULL: igual que la que la
-- alumna soltó ella misma. Sin una marca no se puede compensar solo a las primeras (el barrido semanal de
-- recuperaciones no podía distinguir «el centro cerró» de «ella canceló tarde y luego cerraron»).
--
-- Quién la pone: SOLO `cancelar_reservas_de_sesion`, la operación de cierre, en el mismo UPDATE que cancela la reserva.
-- Una primera versión la deducía con un trigger («la clase ya está cerrada → la reserva la canceló el cierre»), y eso
-- tenía una carrera real: el cierre marca la clase en una sentencia, avisa a las alumnas y solo después llama a esta
-- función (otra transacción). En ese hueco una alumna puede cancelar por su cuenta (`cancelar_reserva_plaza` no mira
-- `sesiones.cancelada`) y el trigger le habría puesto `cierre_centro` a una cancelación suya, tardía o no. Aquí no hay
-- hueco: la marca solo la reciben las reservas que ESTA llamada cancela, tomadas con `for update`.
--
-- Solo se marca la plaza CONFIRMADA (la lista de espera y lo pendiente de aprobar nunca ocuparon plaza) y solo si el
-- cierre llama con el motivo `estudio_cancela_clase` sobre una clase marcada `cierre_centro`.
--
-- NO hay backfill a propósito: las cancelaciones anteriores a esta migración son indistinguibles y el barrido no
-- concede nada por ellas (ante la duda, no se concede).

-- Si hay una transacción larga sobre `reservas`, mejor fallar y reintentar que dejar encoladas las reservas de todos.
set lock_timeout = '5s';

alter table public.reservas
  drop constraint if exists reservas_cancelada_motivo_valido;
alter table public.reservas
  add constraint reservas_cancelada_motivo_valido
  check (cancelada_motivo is null or cancelada_motivo in ('plaza_fija_retirada', 'cierre_centro'));

-- La primera versión de esta migración usaba un trigger. Si alguna base la llegó a aplicar, se retira.
drop trigger if exists trg_marcar_reserva_cancelada_por_cierre on public.reservas;
drop function if exists public.marcar_reserva_cancelada_por_cierre();

create or replace function public.cancelar_reservas_de_sesion(p_studio_id text, p_sesion_id text, p_motivo text)
returns table(reserva_id text, socio_id text, estado_previo text, bono text, recuperacion_restituida boolean)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_cancelada boolean;
  v_motivo_sesion text;
  v_por_cierre boolean;
  v_r record;
  v_lib jsonb;
begin
  if not public.es_llamada_servicio() and p_studio_id is distinct from public.current_studio_id() then
    raise exception 'STUDIO_MISMATCH';
  end if;
  if not public.es_llamada_servicio() and not public.puede_gestionar_calendario() then
    raise exception 'NO_AUTORIZADO';
  end if;
  if p_motivo is null or p_motivo not in (
    'estudio_cancela_clase', 'eliminar_clase', 'instructora_baja_sin_sustituta', 'minimo_asistentes'
  ) then
    raise exception 'MOTIVO_LIBERACION_DESCONOCIDO';
  end if;

  -- La sesión, bloqueada: serializa esto con cualquier reserva o promoción que la toque.
  select ss.cancelada, ss.cancelada_motivo into v_cancelada, v_motivo_sesion
    from public.sesiones as ss
   where ss.id = p_sesion_id and ss.studio_id = p_studio_id
   for update;
  if not found then
    raise exception 'SESION_NO_ENCONTRADA';
  end if;
  if v_cancelada is distinct from true then
    raise exception 'SESION_NO_CANCELADA';
  end if;

  -- Solo ESTA operación pone la marca, y solo en el cierre del centro: el cierre llama con `estudio_cancela_clase` sobre
  -- una clase que él mismo marcó `cierre_centro`. El mínimo de asistentes, las sustituciones o borrar una clase no la
  -- ponen. La marca va en el MISMO UPDATE que cancela la reserva y solo alcanza a las que esta llamada cancela (las
  -- toma `for update` más abajo): una alumna que cancela por su cuenta entre «clase marcada» y esta llamada ya está
  -- CANCELADA y nunca entra aquí, así que no recibe la marca.
  v_por_cierre := coalesce(v_motivo_sesion = 'cierre_centro' and p_motivo = 'estudio_cancela_clase', false);

  -- Los mismos tres estados que cancelaban los dos llamadores: incluye PENDIENTE_APROBACION (si no, una petición
  -- pendiente quedaría huérfana en una clase cancelada).
  for v_r in
    select r.id as id, r.socio_id as socio_id, r.estado as estado
      from public.reservas as r
     where r.sesion_id = p_sesion_id and r.studio_id = p_studio_id
       and r.estado in ('CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION')
     order by r.id
     for update
  loop
    -- Solo una plaza CONFIRMADA llegó a ocuparse: la lista de espera y lo pendiente de aprobar no se compensan.
    update public.reservas as rs
       set estado = 'CANCELADA', posicion_espera = null,
           cancelada_motivo = case
             when v_por_cierre and v_r.estado = 'CONFIRMADA' then coalesce(rs.cancelada_motivo, 'cierre_centro')
             else rs.cancelada_motivo
           end
     where rs.id = v_r.id;

    reserva_id := v_r.id;
    socio_id := v_r.socio_id;
    estado_previo := v_r.estado;
    bono := null;
    recuperacion_restituida := false;

    -- Solo una plaza confirmada consumió algo. La lista de espera y lo pendiente de aprobar no ocupan plaza ni gastan bono.
    if v_r.estado = 'CONFIRMADA' then
      v_lib := public.liberar_derecho(p_studio_id, v_r.id, p_motivo);
      bono := v_lib ->> 'bono';
      recuperacion_restituida := coalesce((v_lib ->> 'recuperacion_restituida')::boolean, false);
    end if;
    return next;
  end loop;
end;
$function$;

revoke all on function public.cancelar_reservas_de_sesion(text, text, text) from public, anon, authenticated;
grant execute on function public.cancelar_reservas_de_sesion(text, text, text) to service_role;

comment on function public.cancelar_reservas_de_sesion(text, text, text) is
  'Cancela las reservas activas de una clase YA cancelada y libera sus derechos (bono exacto y recuperación) en la misma transacción. Idempotente. Solo service_role. En el cierre del centro marca las plazas confirmadas con cancelada_motivo = cierre_centro. Ver 20261002144018 y 20261221220000.';

-- ── Verificación: el estado FINAL ────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reservas_cancelada_motivo_valido'
                   and pg_get_constraintdef(oid) like '%cierre_centro%') then
    raise exception 'reservas_cancelada_motivo_valido no admite cierre_centro';
  end if;
  if pg_get_functiondef('public.cancelar_reservas_de_sesion(text,text,text)'::regprocedure) not like '%cierre_centro%' then
    raise exception 'cancelar_reservas_de_sesion no pone la marca del cierre';
  end if;
  if has_function_privilege('anon', 'public.cancelar_reservas_de_sesion(text,text,text)'::regprocedure, 'EXECUTE')
     or has_function_privilege('authenticated', 'public.cancelar_reservas_de_sesion(text,text,text)'::regprocedure, 'EXECUTE')
     or not has_function_privilege('service_role', 'public.cancelar_reservas_de_sesion(text,text,text)'::regprocedure, 'EXECUTE') then
    raise exception 'cancelar_reservas_de_sesion tiene que ser solo del servidor';
  end if;
  if exists (select 1 from pg_trigger where tgname = 'trg_marcar_reserva_cancelada_por_cierre') then
    raise exception 'el trigger que deducía la marca no debe existir';
  end if;
end $$;
