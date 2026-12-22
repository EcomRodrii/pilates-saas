-- Una reserva ACTIVA no puede entrar en una clase futura ya cancelada (ni por INSERT ni por un UPDATE que la reactive).
--
-- `reservar_plaza` (y con ella la reserva de la alumna, el mostrador y el pago tardío) no miraba si la clase estaba
-- cancelada: una reserva podía colarse justo mientras la clase se cancelaba y quedar viva, sin aviso ni devolución. La
-- reserva por plataforma externa (`reservar_plaza_externa`) sí lo comprobaba; este trigger lo hace universal.
--
-- Cómo cierra la carrera: el trigger toma la fila de la clase `for share`. La cancelación (UPDATE de `cancelada`) pide el
-- candado de escritura, así que una de las dos espera a la otra: si la reserva entra primero, la cancelación la verá y la
-- cancelará con su derecho; si la cancelación va primero, la reserva se rechaza. Mismo orden de candados que
-- `reservar_plaza` (clase y luego reserva), así que no hay interbloqueo nuevo.
--
-- Alcance deliberadamente estrecho: INSERT de una reserva activa y UPDATE que PASA una reserva de no activa (ASISTIDA,
-- NO_ASISTIO, CANCELADA…) a activa o la cambia de clase; solo estados que ocupan o piden plaza (CONFIRMADA, LISTA_ESPERA,
-- PENDIENTE_APROBACION) y solo clases futuras. Lo que ya era activo y sigue siéndolo en la misma clase (promoción de la
-- lista de espera, aprobar una pendiente) no se vigila aquí: esas funciones toman la clase `for update` y la cancelación
-- las serializa y las barre después. Los históricos y las clases ya dadas no se tocan: el importador y los cierres siguen
-- funcionando igual.
--
-- Orden de candados del UPDATE: el trigger toma la clase `for share` con la reserva ya bloqueada. No hay ciclo con la
-- cancelación (clase y luego solo reservas ACTIVAS): una reserva que pasa de no activa a activa no es una de las que ella
-- bloquea, y las funciones de promoción y aprobación ya tienen la clase bloqueada antes.
--
-- Reversión: drop trigger reservas_no_entra_en_clase_cancelada_trigger on public.reservas;
--            drop function public.reservas_no_entra_en_clase_cancelada();
-- (no deshace nada ya escrito; solo deja de rechazar).

create or replace function public.reservas_no_entra_en_clase_cancelada()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cancelada boolean;
  v_inicio timestamptz;
begin
  if new.estado is null or new.estado not in ('CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION') then
    return new;
  end if;
  -- Ya era activa y sigue en la misma clase: no es una entrada nueva.
  if tg_op = 'UPDATE' and old.estado in ('CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION')
     and old.sesion_id is not distinct from new.sesion_id then
    return new;
  end if;
  select s.cancelada, s.inicio into v_cancelada, v_inicio
    from public.sesiones as s
   where s.id = new.sesion_id and s.studio_id = new.studio_id
   for share;
  -- Sin clase no es asunto de este trigger: lo decide `reservas_sesion_del_mismo_estudio` y la clave ajena.
  if found and coalesce(v_cancelada, false) and v_inicio > now() then
    raise exception 'SESION_CANCELADA';
  end if;
  return new;
end;
$$;

comment on function public.reservas_no_entra_en_clase_cancelada() is
  'Rechaza (SESION_CANCELADA) crear o reactivar una reserva activa en una clase futura cancelada. Toma la clase for share para serializarse con su cancelación. La dispara reservas_no_entra_en_clase_cancelada_trigger.';

revoke all on function public.reservas_no_entra_en_clase_cancelada() from public, anon, authenticated;
grant execute on function public.reservas_no_entra_en_clase_cancelada() to service_role;

drop trigger if exists reservas_no_entra_en_clase_cancelada_trigger on public.reservas;
create trigger reservas_no_entra_en_clase_cancelada_trigger
  before insert or update of estado, sesion_id on public.reservas
  for each row execute function public.reservas_no_entra_en_clase_cancelada();

do $$
begin
  if has_function_privilege('anon', 'public.reservas_no_entra_en_clase_cancelada()'::regprocedure, 'EXECUTE')
     or has_function_privilege('authenticated', 'public.reservas_no_entra_en_clase_cancelada()'::regprocedure, 'EXECUTE')
     or not has_function_privilege('service_role', 'public.reservas_no_entra_en_clase_cancelada()'::regprocedure, 'EXECUTE') then
    raise exception 'reservas_no_entra_en_clase_cancelada: permisos inesperados';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'reservas_no_entra_en_clase_cancelada_trigger' and not tgisinternal) then
    raise exception 'falta el trigger reservas_no_entra_en_clase_cancelada_trigger';
  end if;
end $$;
