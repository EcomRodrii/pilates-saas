-- Rendimiento · Llenar clases: invitar a una clase que va floja, sin duplicar nunca.
--
-- La propietaria elige a quién invitar y la invitación nace ya APROBADA (el clic ES la aprobación): no pasa por
-- PENDIENTE, así que no aparece en el Centro de Control pidiendo una segunda confirmación. La ejecuta el mismo
-- ejecutor que el resto (lib/inngest/decision.ts, evento DECISION_APPROVED), que vuelve a comprobar plaza, derecho y
-- permiso justo antes de mandar el correo.
--
-- 1) `recomendaciones_invitacion_unica`: UNA invitación por clase y clienta, sea cual sea su estado. El índice que ya
--    había (`recomendaciones_dedupe_viva`) solo cubre PENDIENTE/APROBADA: en cuanto la primera se ejecuta, un
--    reintento podía crear otra.
-- 2) `decision_session_id` admite null SOLO en este tipo: a estas filas no las propone un análisis, las crea ella.
--    Inventar una sesión de análisis haría decir a la pantalla «último análisis: ahora» sin que lo hubiera.
-- 3) `crear_invitacion_clase`: crea la fila bajo dos locks. El de la clase cuenta el tope de invitaciones; el de la
--    clienta es EL MISMO que usa `aprobar_recomendacion_autonoma`, de modo que Autopilot y una invitación a mano no
--    pueden escribirle a la vez. Orden siempre clase → clienta (Autopilot toma día → clienta): sin interbloqueo.
--
-- Solo añade: no cambia ninguna fila ni el comportamiento de lo que ya existe.

set local lock_timeout = '5s';

alter table public.recomendaciones alter column decision_session_id drop not null;

alter table public.recomendaciones
  add constraint recomendaciones_sesion_analisis_check
  check (decision_session_id is not null or tipo = 'INVITAR_A_CLASE') not valid;
alter table public.recomendaciones validate constraint recomendaciones_sesion_analisis_check;

alter table public.recomendaciones
  add constraint recomendaciones_invitacion_completa_check
  check (tipo <> 'INVITAR_A_CLASE' or (socio_id is not null and sesion_id is not null)) not valid;
alter table public.recomendaciones validate constraint recomendaciones_invitacion_completa_check;

create unique index if not exists recomendaciones_invitacion_unica
  on public.recomendaciones (studio_id, sesion_id, socio_id)
  where tipo = 'INVITAR_A_CLASE';

create or replace function public.crear_invitacion_clase(
  p_id text, p_studio_id text, p_sesion_id text, p_socio_id text,
  p_titulo text, p_motivo text, p_datos jsonb, p_algorithm_version text,
  p_resuelto_por text, p_dias_entre_mensajes integer, p_tope integer
)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_inicio timestamptz;
  v_dias int := greatest(1, least(30, coalesce(p_dias_entre_mensajes, 7)));
  v_creadas int;
begin
  -- Clase y clienta, de ESTE estudio (service_role no pasa por la RLS); la clase, aún por dar.
  select s.inicio into v_inicio
    from sesiones as s
   where s.id = p_sesion_id and s.studio_id = p_studio_id
     and not coalesce(s.cancelada, false) and s.inicio > now();
  if not found then
    return 'CLASE_NO_DISPONIBLE';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':invitar-clase:' || p_sesion_id));
  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':autonomia-socia:' || p_socio_id));

  -- `for share`: si su baja o su borrado va a la vez, espera a que termine y no guarda un nombre recién anonimizado.
  perform 1 from socios as so
   where so.id = p_socio_id and so.studio_id = p_studio_id and so.activo is not false and so.borrado_en is null
     for share;
  if not found then
    return 'CLIENTA_NO_ENCONTRADA';
  end if;

  if exists (
    select 1 from recomendaciones
     where studio_id = p_studio_id and sesion_id = p_sesion_id and socio_id = p_socio_id and tipo = 'INVITAR_A_CLASE'
  ) then
    return 'YA_INVITADA';
  end if;

  -- Gastan tope las que salieron o pueden salir; una que no llegó a mandarse, no.
  select count(*) into v_creadas
    from recomendaciones
   where studio_id = p_studio_id and sesion_id = p_sesion_id and tipo = 'INVITAR_A_CLASE'
     and (estado in ('APROBADA', 'EJECUTADA')
          or (estado = 'FALLIDA' and (resultado->>'interrumpida' = 'true' or resultado->>'incierto' = 'true')));
  if v_creadas >= coalesce(p_tope, 0) then
    return 'TOPE';
  end if;

  -- La misma regla de frecuencia que `aprobar_recomendacion_autonoma`.
  if exists (
    select 1
      from recomendaciones
     where studio_id = p_studio_id
       and socio_id = p_socio_id
       and (estado in ('APROBADA', 'EJECUTADA')
            or (estado = 'FALLIDA' and (resultado->>'interrumpida' = 'true' or resultado->>'incierto' = 'true')))
       and accion->>'tipo' in ('ENVIAR_EMAIL', 'CONTACTO_MANUAL')
       and resuelto_en >= now() - make_interval(days => v_dias)
  ) then
    return 'FRECUENCIA';
  end if;

  insert into recomendaciones (
    id, studio_id, decision_session_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo, datos_usados,
    riesgo, confianza, score, prioridad, nivel_autonomia, accion, socio_id, sesion_id, tiempo_estimado_min,
    estado, expira_en, resuelto_en, resuelto_por
  ) values (
    p_id, p_studio_id, null, p_algorithm_version, 'AGENDA', 'INVITAR_A_CLASE',
    'AGENDA:INVITAR_A_CLASE:' || p_sesion_id || ':' || p_socio_id, p_titulo, p_motivo, coalesce(p_datos, '{}'::jsonb),
    'OPORTUNIDAD', jsonb_build_object('nivel', 'MEDIA', 'evidencia', '[]'::jsonb, 'autonomiaMaxima', 1), 0, 'MEDIA', 1,
    jsonb_build_object('tipo', 'ENVIAR_EMAIL', 'plantilla', 'INVITACION_CLASE'), p_socio_id, p_sesion_id, 1,
    'APROBADA', v_inicio, now(), p_resuelto_por
  );
  return 'CREADA';
end;
$$;

comment on function public.crear_invitacion_clase(text, text, text, text, text, text, jsonb, text, text, integer, integer) is
  'Llenar clases: crea UNA invitación (recomendación INVITAR_A_CLASE ya APROBADA) por clase y clienta. Bajo un lock por clase cuenta el tope y, bajo el mismo lock por clienta que Autopilot, la frecuencia de mensajes. Devuelve CREADA / YA_INVITADA / TOPE / FRECUENCIA / CLASE_NO_DISPONIBLE / CLIENTA_NO_ENCONTRADA. No envía nada. Solo service_role.';

revoke all on function public.crear_invitacion_clase(text, text, text, text, text, text, jsonb, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.crear_invitacion_clase(text, text, text, text, text, text, jsonb, text, text, integer, integer) to service_role;
