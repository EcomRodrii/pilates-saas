-- Manager: mover la hora y/o la sala de una clase PUNTUAL, de forma ATÓMICA frente a las reservas.
--
-- Hasta ahora `moverClaseGestion` (lib/gestion/clase-servidor.ts) leía las reservas, comprobaba que cupieran en la sala
-- nueva y escribía en pasos separados; una reserva que entrara entre la lectura y la escritura no la veía el
-- compare-and-set (una reserva nueva no toca la fila de `sesiones`) y la clase podía quedar con más reservas que
-- plazas o con plazas del mapa de la sala anterior. Se arreglaba después con una relectura y un deshacer, que si fallaba
-- dejaba el sobreaforo hecho.
--
-- Esta función hace lo mismo que `reservar_plaza` para cerrar la carrera: toma el MISMO cerrojo de fila sobre
-- `sesiones` (`for update`), cuenta, valida el mapa y el aforo y escribe, todo en una transacción. Toda reserva que
-- compita con el traslado hace una de dos cosas:
--   · empezó antes: ya tiene su fila (o espera en el cerrojo de la clase) y se cuenta aquí;
--   · empieza después: ve la sala y el aforo nuevos (`aforo_efectivo` se lee con el cerrojo tomado).
-- Cualquier `insert` en `reservas`, también el directo del importador de reservas, toma `for key share` sobre la fila de
-- su clase por la clave foránea, y ese bloqueo espera a un `for update`: tampoco se cuela entre el recuento y la escritura.
--
-- Solo la llama el servidor (service_role), igual que `reservar_plaza`; la ruta ya comprobó el rol del equipo y el estudio.
-- Los errores son códigos fijos que la ruta traduce a un texto para la persona.
--
-- No toca datos al crearse: solo define la función. Revertir: `drop function public.mover_clase_gestion(text, text, timestamptz, timestamptz, text);`
create or replace function public.mover_clase_gestion(
  p_studio_id text,
  p_sesion_id text,
  p_inicio timestamptz default null,
  p_fin timestamptz default null,
  p_sala_id text default null
)
returns table(cambio_hora boolean, cambio_sala boolean, aforo_ajustado boolean, nuevo_inicio timestamptz, nuevo_fin timestamptz)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_ses record;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_sala text;
  v_aforo int;
  v_capacidad int;
  v_ocupan int;
  v_con_plaza int;
  v_cambio_hora boolean;
  v_cambio_sala boolean;
  v_ajustado boolean := false;
  v_ef_antes integer;
  v_ef integer;
  v_total integer;
begin
  perform public.validar_studio_mismatch(p_studio_id);

  -- El mismo cerrojo que `reservar_plaza`: hasta el commit, ninguna reserva nueva decide con datos viejos.
  select s.id, s.inicio, s.fin, s.sala_id, s.aforo_maximo, s.cancelada, s.serie_id
    into v_ses
    from public.sesiones as s
   where s.id = p_sesion_id and s.studio_id = p_studio_id
     for update;
  if not found then raise exception 'SESION_NO_ENCONTRADA'; end if;
  if coalesce(v_ses.cancelada, false) then raise exception 'SESION_CANCELADA'; end if;
  if v_ses.serie_id is not null then raise exception 'SESION_DE_SERIE'; end if;
  if v_ses.inicio <= now() then raise exception 'SESION_EMPEZADA'; end if;

  v_inicio := coalesce(p_inicio, v_ses.inicio);
  v_fin := coalesce(p_fin, v_ses.fin);
  if p_inicio is not null and v_inicio <= now() then raise exception 'HORA_PASADA'; end if;
  if v_fin <= v_inicio then raise exception 'HORA_INVALIDA'; end if;
  v_cambio_hora := v_inicio is distinct from v_ses.inicio or v_fin is distinct from v_ses.fin;

  v_sala := v_ses.sala_id;
  v_aforo := v_ses.aforo_maximo;
  v_cambio_sala := p_sala_id is not null and p_sala_id is distinct from v_ses.sala_id;
  if v_cambio_sala then
    select sa.capacidad into v_capacidad
      from public.salas as sa
     where sa.id = p_sala_id and sa.studio_id = p_studio_id;
    if not found then raise exception 'SALA_NO_ENCONTRADA'; end if;

    -- Reservas vivas = las que ocupan sitio o lo esperan. `ASISTIDA` ocupa plaza igual que `CONFIRMADA`.
    select count(*) filter (where r.estado in ('CONFIRMADA', 'ASISTIDA')),
           count(*) filter (where r.spot_id is not null)
      into v_ocupan, v_con_plaza
      from public.reservas as r
     where r.studio_id = p_studio_id and r.sesion_id = p_sesion_id
       and r.estado in ('CONFIRMADA', 'ASISTIDA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION');
    if v_con_plaza > 0 then raise exception 'MAPA_ASIGNADO'; end if;
    if v_capacidad is not null and v_ocupan > v_capacidad then
      raise exception 'SALA_MENOR:%:%', v_capacidad, v_ocupan;
    end if;

    v_sala := p_sala_id;
    if v_capacidad is not null and v_aforo is not null and v_aforo > v_capacidad then
      v_aforo := v_capacidad;
      v_ajustado := true;
    end if;
  end if;

  if v_cambio_hora or v_cambio_sala then
    v_ef_antes := public.aforo_efectivo(p_sesion_id);
    -- Un choque de sala o de instructora lo decide la restricción de exclusión de la tabla (23P01) y revierte todo.
    update public.sesiones as s
       set inicio = v_inicio, fin = v_fin, sala_id = v_sala, aforo_maximo = v_aforo
     where s.id = p_sesion_id and s.studio_id = p_studio_id;

    -- Las máquinas averiadas restan plazas según sala y hora (`aforo_efectivo`): un traslado a una franja o sala con averías
    -- no puede dejar a la clase con más reservas que plazas utilizables. Si ya venía excedida y el traslado no resta más, pasa.
    v_ef := public.aforo_efectivo(p_sesion_id);
    select count(*) into v_total
      from public.reservas as r
     where r.studio_id = p_studio_id and r.sesion_id = p_sesion_id and r.estado in ('CONFIRMADA', 'ASISTIDA');
    if v_ef is not null and v_total > v_ef and v_ef < coalesce(v_ef_antes, v_ef) then
      raise exception 'AFORO_EFECTIVO:%:%', v_ef, v_total;
    end if;
  end if;

  return query select v_cambio_hora, v_cambio_sala, v_ajustado, v_inicio, v_fin;
end;
$function$;

revoke all on function public.mover_clase_gestion(text, text, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.mover_clase_gestion(text, text, timestamptz, timestamptz, text) to service_role;
