-- Crecimiento F3 · Autopilot: dos límites nuevos del piloto automático.
--
-- 1) `dias_entre_mensajes`: como mucho un mensaje del motor a una misma clienta
--    cada N días. Cuenta todo lo que el motor le ha escrito (aprobado por la
--    propietaria o por el piloto), no solo lo automático: lo que se limita es
--    cuántos correos recibe ella.
-- 2) `descuentos_automaticos`: un mensaje que regala un descuento (hoy, la
--    reactivación con su código) solo sale solo si la propietaria lo permite.
--    Por defecto NO: hasta ahora salía solo con el email permitido; desde aquí
--    pasa a esperar su aprobación. Es más estricto, nunca más laxo.
--
-- El límite de días se comprueba DENTRO de `aprobar_recomendacion_autonoma`,
-- bajo el mismo advisory lock por estudio+día que ya protegía el tope diario
-- (20260910163827): dos ejecuciones solapadas del cron no pueden escribir dos
-- veces a la misma clienta; un segundo lock por clienta cubre el cambio de
-- día. Es una sobrecarga nueva con un parámetro más; la de tres parámetros
-- queda sin uso (borrarla exigiría un DROP).

alter table public.decision_autonomia_config
  add column if not exists dias_entre_mensajes integer not null default 7 constraint decision_autonomia_dias_entre_mensajes_check check (dias_entre_mensajes between 1 and 30),
  add column if not exists descuentos_automaticos boolean not null default false;

comment on column public.decision_autonomia_config.dias_entre_mensajes is
  'Autopilot: días mínimos entre dos mensajes del motor a una misma clienta (1-30). Lo aplica aprobar_recomendacion_autonoma(text, text, integer, integer).';
comment on column public.decision_autonomia_config.descuentos_automaticos is
  'Autopilot: si un mensaje que regala un descuento puede salir sin aprobación de la propietaria. Por defecto false.';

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
       -- Una ejecución interrumpida (FALLIDA con `interrumpida`) puede haber
       -- enviado el mensaje antes de cortarse: cuenta, por si acaso.
       and (estado in ('APROBADA', 'EJECUTADA') or (estado = 'FALLIDA' and resultado->>'interrumpida' = 'true'))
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
  'Piloto automático (Autopilot): aprueba UNA recomendación PENDIENTE como AUTONOMIA si, recontado bajo un advisory lock por estudio+día, no se ha alcanzado el tope diario (TOPE) ni el motor le ha escrito a esa clienta en los últimos p_dias_entre_mensajes días (FRECUENCIA). Devuelve APROBADA / TOPE / FRECUENCIA / YA_RESUELTA. Solo service_role (lib/inngest/decision.ts).';

revoke all on function public.aprobar_recomendacion_autonoma(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.aprobar_recomendacion_autonoma(text, text, integer, integer) to service_role;
