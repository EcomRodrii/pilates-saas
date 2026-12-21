-- Autopilot: un WhatsApp INCIERTO también cuenta para el límite de frecuencia por clienta.
--
-- Desde la reserva atómica del contacto (lib/decision/reserva-contacto.ts) un WhatsApp que pudo salir y no se sabe
-- (timeout, 5xx, caída tras enviarlo) NO se reenvía y cierra la recomendación como FALLIDA con `resultado.incierto = true`.
-- `aprobar_recomendacion_autonoma` solo contaba las FALLIDA `interrumpida`, así que al día siguiente el piloto podía
-- proponer y aprobar otra a la misma clienta aunque la primera pudiera haber llegado. Es más estricto, nunca más laxo:
-- solo suma un caso a lo que ya cuenta.
--
-- Redefine la MISMA función (misma firma, permisos y comentario) con `create or replace`: no depende del texto que
-- haya en producción, que puede diferir del repositorio (nota del 20-dic sobre parches por texto).
-- Las filas anteriores no llevan `incierto`: no cambia su comportamiento.

set local lock_timeout = '5s';

create or replace function public.aprobar_recomendacion_autonoma(
  p_id text, p_studio_id text, p_max_diario integer, p_dias_entre_mensajes integer
)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_hoy_count int;
  v_socio text;
  v_dias int := greatest(1, least(30, coalesce(p_dias_entre_mensajes, 7)));
begin
  perform pg_advisory_xact_lock(hashtext(p_studio_id || ':autonomia:' || current_date::text));

  select count(*) into v_hoy_count
    from recomendaciones
   where studio_id = p_studio_id
     and resuelto_por = 'AUTONOMIA'
     and resuelto_en >= date_trunc('day', now() at time zone 'utc');

  if v_hoy_count >= p_max_diario then
    return 'TOPE';
  end if;

  select socio_id into v_socio
    from recomendaciones
   where id = p_id and studio_id = p_studio_id and estado = 'PENDIENTE';

  if not found then
    return 'YA_RESUELTA';
  end if;

  -- Un segundo lock, por clienta y SIN fecha: el de arriba cambia a las 00:00
  -- UTC, y dos ejecuciones que crucen ese momento no se verían entre sí. Mismo
  -- orden siempre (día → clienta): no puede haber interbloqueo.
  if v_socio is not null then
    perform pg_advisory_xact_lock(hashtext(p_studio_id || ':autonomia-socia:' || v_socio));
  end if;

  if v_socio is not null and exists (
    select 1
      from recomendaciones
     where studio_id = p_studio_id
       and socio_id = v_socio
       and id <> p_id
       -- Una ejecución interrumpida (FALLIDA con `interrumpida`) o con un WhatsApp
       -- incierto (FALLIDA con `incierto`: timeout, 5xx, caída tras enviarlo) puede
       -- haber enviado el mensaje: cuenta, por si acaso.
       and (estado in ('APROBADA', 'EJECUTADA')
            or (estado = 'FALLIDA' and (resultado->>'interrumpida' = 'true' or resultado->>'incierto' = 'true')))
       and accion->>'tipo' in ('ENVIAR_EMAIL', 'CONTACTO_MANUAL')
       and resuelto_en >= now() - make_interval(days => v_dias)
  ) then
    return 'FRECUENCIA';
  end if;

  update recomendaciones
     set estado = 'APROBADA', resuelto_por = 'AUTONOMIA', resuelto_en = now()
   where id = p_id and studio_id = p_studio_id and estado = 'PENDIENTE';

  if not found then
    return 'YA_RESUELTA';
  end if;

  return 'APROBADA';
end;
$$;

comment on function public.aprobar_recomendacion_autonoma(text, text, integer, integer) is
  'Piloto automático (Autopilot): aprueba UNA recomendación PENDIENTE como AUTONOMIA si, recontado bajo un advisory lock por estudio+día, no se ha alcanzado el tope diario (TOPE) ni el motor le ha escrito a esa clienta —o pudo haberlo hecho: ejecución interrumpida o WhatsApp incierto— en los últimos p_dias_entre_mensajes días (FRECUENCIA). Devuelve APROBADA / TOPE / FRECUENCIA / YA_RESUELTA. Solo service_role (lib/inngest/decision.ts).';

revoke all on function public.aprobar_recomendacion_autonoma(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.aprobar_recomendacion_autonoma(text, text, integer, integer) to service_role;
