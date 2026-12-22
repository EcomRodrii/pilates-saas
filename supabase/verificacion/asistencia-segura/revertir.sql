-- REVERSIÓN de 20261221130000_asistencia_segura (ensayada en base desechable; NO es una migración del repo).
-- Orden obligatorio: PRIMERO revertir el código (el código nuevo filtra por `asistencia_correccion`; si se
-- borrara la columna con ese código desplegado, el barrido fallaría y el check-in automático dejaría de marcar).
-- Devuelve las dos funciones a su texto exacto de producción del 21-dic-2026 (huellas md5 591b5e91… y 5a287613…),
-- quita el trigger de auditoría nuevo y el permiso de columna. Las dos columnas se CONSERVAN por defecto (son
-- inertes con las funciones antiguas y guardan la traza de correcciones); el bloque opcional del final las borra.
begin;

create or replace function public.trg_reservas_asistencia_origen()
returns trigger
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $$
begin
  if new.estado in ('ASISTIDA', 'NO_ASISTIO') then
    if old.estado is distinct from new.estado
       and new.asistencia_origen is not distinct from old.asistencia_origen then
      new.asistencia_origen := 'PERSONA';
    end if;
  elsif old.estado in ('ASISTIDA', 'NO_ASISTIO') then
    new.asistencia_origen := null;
  end if;
  return new;
end;
$$;

create or replace function public.trigger_detectar_penalizacion_no_show()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_importe numeric;
  v_tipo_clase_id text;
begin
  if new.estado = 'NO_ASISTIO' and old.estado is distinct from 'NO_ASISTIO' then
    -- R-8: defensa en profundidad.
    select tipo_clase_id into v_tipo_clase_id from sesiones where id = new.sesion_id and studio_id = new.studio_id;
    select coalesce(tc.penalizacion_importe_eur, st.penalizacion_importe_eur)
      into v_importe
      from studios st
      left join tipos_clase tc on tc.id = v_tipo_clase_id and tc.studio_id = st.id
     where st.id = new.studio_id and coalesce(st.penalizacion_aplica_no_show, true);
    if v_importe is not null and v_importe > 0 and new.socio_id is not null then
      insert into penalizaciones (id, studio_id, socio_id, reserva_id, tipo, importe, estado)
        values ('pen-' || gen_random_uuid()::text, new.studio_id, new.socio_id, new.id, 'NO_SHOW', v_importe, 'DETECTADA')
        on conflict (reserva_id, tipo) do nothing;
    end if;
  elsif old.estado = 'NO_ASISTIO' and new.estado is distinct from 'NO_ASISTIO' then
    update penalizaciones
       set estado = 'OMITIDA_REVERTIDA', procesada_en = now()
     where reserva_id = new.id and tipo = 'NO_SHOW'
       and estado in (
         'DETECTADA', 'PENDIENTE_APROBACION',
         'OMITIDA_FRANQUICIA', 'OMITIDA_SIN_TARJETA', 'OMITIDA_SIN_CONSENTIMIENTO', 'OMITIDA_COMPENSADA', 'OMITIDA_SIN_CUOTA'
       );
  end if;

  return new;
end;
$function$;

revoke all on function public.trigger_detectar_penalizacion_no_show() from public, anon, authenticated;
grant execute on function public.trigger_detectar_penalizacion_no_show() to service_role;

drop trigger if exists trg_auditar_reservas on public.reservas;

revoke update (penalizar_no_show_automatico) on public.studios from authenticated;

commit;

-- OPCIONAL (solo con el código ya revertido; borra la traza de correcciones y la preferencia de cada estudio):
-- alter table public.reservas drop column if exists asistencia_correccion;
-- alter table public.studios drop column if exists penalizar_no_show_automatico;
