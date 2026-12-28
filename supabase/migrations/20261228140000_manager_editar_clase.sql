-- Manager «Editar clase»: dos funciones solo de servidor. 1) mover una clase de serie; 2) cambiar el tipo de una clase.
--
-- Manager: cambiar día, hora, duración o sala de UNA clase de una serie («solo esta»), con las mismas comprobaciones
-- atómicas que una clase puntual (ver 20261222130000). La serie y sus demás clases no se tocan: el trigger
-- `sesiones_marcar_excepcion` deja la clase como excepción, igual que «Guardar solo esta clase» del panel.
--
-- Sin `p_solo_esta` una clase de serie se sigue rechazando (SESION_DE_SERIE): el comportamiento anterior no cambia.
-- La firma nueva no hereda permisos: se vuelven a revocar y conceder. No toca datos.
-- Revertir: borrar esta función y volver a ejecutar la de 20261222130000.
drop function if exists public.mover_clase_gestion(text, text, timestamptz, timestamptz, text);

create or replace function public.mover_clase_gestion(
  p_studio_id text,
  p_sesion_id text,
  p_inicio timestamptz default null,
  p_fin timestamptz default null,
  p_sala_id text default null,
  p_solo_esta boolean default false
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
  if v_ses.serie_id is not null and not coalesce(p_solo_esta, false) then raise exception 'SESION_DE_SERIE'; end if;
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

revoke all on function public.mover_clase_gestion(text, text, timestamptz, timestamptz, text, boolean) from public, anon, authenticated;
grant execute on function public.mover_clase_gestion(text, text, timestamptz, timestamptz, text, boolean) to service_role;

-- Cambiar el tipo de UNA clase. El tipo decide con qué bono o créditos se reserva, así que solo se cambia si no hay
-- ninguna reserva viva (confirmada, en espera, por aprobar, asistida o «No vino»). Toma el MISMO cerrojo de fila que
-- `reservar_plaza` (que lee el tipo, decide y descuenta dentro de él) y que cualquier `insert` en `reservas` necesita por
-- la clave foránea: una reserva entra antes, y aquí se cuenta, o entra después, y ya ve el tipo nuevo.
-- Devuelve false si ya era de ese tipo. Revertir: `drop function public.cambiar_tipo_clase_gestion(text, text, text);`
create or replace function public.cambiar_tipo_clase_gestion(p_studio_id text, p_sesion_id text, p_tipo_clase_id text)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_ses record;
begin
  perform public.validar_studio_mismatch(p_studio_id);

  select s.tipo_clase_id, s.inicio, s.cancelada into v_ses
    from public.sesiones as s
   where s.id = p_sesion_id and s.studio_id = p_studio_id
     for update;
  if not found then raise exception 'SESION_NO_ENCONTRADA'; end if;
  if coalesce(v_ses.cancelada, false) then raise exception 'SESION_CANCELADA'; end if;
  if v_ses.inicio <= now() then raise exception 'SESION_EMPEZADA'; end if;
  perform 1 from public.tipos_clase as t
   where t.id = p_tipo_clase_id and t.studio_id = p_studio_id and t.archivado_en is null;
  if not found then raise exception 'TIPO_NO_ENCONTRADO'; end if;
  if v_ses.tipo_clase_id is not distinct from p_tipo_clase_id then return false; end if;
  if exists (select 1 from public.reservas as r
              where r.studio_id = p_studio_id and r.sesion_id = p_sesion_id and r.estado <> 'CANCELADA') then
    raise exception 'CON_RESERVAS';
  end if;

  update public.sesiones as s set tipo_clase_id = p_tipo_clase_id
   where s.id = p_sesion_id and s.studio_id = p_studio_id;
  return true;
end;
$function$;

revoke all on function public.cambiar_tipo_clase_gestion(text, text, text) from public, anon, authenticated;
grant execute on function public.cambiar_tipo_clase_gestion(text, text, text) to service_role;
