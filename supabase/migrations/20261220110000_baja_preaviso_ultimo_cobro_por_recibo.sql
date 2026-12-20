-- ROOM 58 · Baja con preaviso: el «último cobro» sale del cobro real del periodo, no del día 1 del mes.
--
-- Fallo que corrige: con cobro el día 1, un alta a mitad de mes (18/01/2027, 31,16 € por 18–31/01) tenía `ultimo_cobro` =
-- 01/01 (inicio del mes natural) aunque su cobro real fue el 18/01. Ahora, en plazo: la fecha del último recibo COBRADO de la
-- suscripción en el periodo (recibos de penalización, clase suelta, caja y cita no cuentan); sin recibo, el inicio del periodo
-- pero nunca antes del alta. Fuera de plazo no cambia (el cobro del día siguiente a `fecha_fin`).
--
-- Solo se redefine `baja_preaviso_evaluar` (misma firma, mismos permisos: `create or replace` los conserva). Aditiva y sin datos.
-- Convención del repo: fusionar NO la aplica en producción; se cruza por NOMBRE en el historial.

set lock_timeout = '5s';

create or replace function public.baja_preaviso_evaluar(p_studio_id text, p_suscripcion_id text, p_hoy date default null)
returns table (
  aplica boolean, preaviso_dias integer, siguiente_cobro date, fecha_limite date, en_plazo boolean,
  fecha_efectiva date, ultimo_cobro date, cobro_pendiente boolean, ya_programada boolean)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  s public.suscripciones%rowtype;
  p public.planes_tarifa%rowtype;
  v_hoy date := coalesce(p_hoy, public.hoy_estudio());
  v_fin date;
  v_sig date;
  v_lim date;
  v_plazo boolean;
  v_efectiva date;
  v_ini date;
  v_evid date;
begin
  select * into s from public.suscripciones where id = p_suscripcion_id and studio_id = p_studio_id;
  select * into p from public.planes_tarifa where id = s.plan_id and studio_id = p_studio_id;
  if s.id is null or p.id is null or p.tipo <> 'MENSUAL' or p.baja_preaviso_dias is null
     or s.estado <> 'ACTIVA' or s.fecha_fin is null then
    return query select false, null::int, null::date, null::date, null::boolean, null::date, null::date, false, false;
    return;
  end if;
  v_fin := s.fecha_fin::date;
  v_sig := v_fin + 1;
  v_lim := v_sig - p.baja_preaviso_dias;
  if s.baja_efectiva_en is not null then
    v_efectiva := s.baja_efectiva_en;
    v_plazo := v_efectiva <= v_fin;
  elsif s.baja_al_vencer then
    -- Baja programada ANTES de activar el preaviso: se respeta tal cual, nunca empeora.
    v_efectiva := v_fin;
    v_plazo := true;
  else
    v_plazo := v_hoy <= v_lim;
    v_efectiva := case when v_plazo then v_fin
      else public.fin_periodo_de_cuota(s.fecha_inicio::date, v_fin, v_sig, s.cuota_ventana_desde, s.cuota_ventana_hasta) end;
  end if;
  -- Último cobro de la cuota EN PLAZO = el cobro real del periodo en curso. Se lee de los recibos COBRADOS de esta suscripción
  -- (fecha_cobro). Sin recibo, la fecha calculada: el inicio del periodo, pero nunca antes del alta (un alta del 18/01 con
  -- cobro el día 1 cubre 18–31/01: su cobro es el del 18/01, no el del 01/01 de un mes que no contrató).
  v_ini := greatest(public.inicio_periodo_de_cuota(v_fin), s.fecha_inicio::date);
  select max(r.fecha_cobro) into v_evid
    from public.recibos r
   where r.suscripcion_id = s.id and r.studio_id = s.studio_id and r.estado = 'COBRADO'
     and r.fecha_cobro between v_ini - 7 and v_fin
     and r.id not like 'rec-penaliz-%' and r.id not like 'rec-suelta-%' and r.id not like 'rec-pos-%' and r.id not like 'rec-cita-%';
  return query select true, p.baja_preaviso_dias, v_sig, v_lim, v_plazo, v_efectiva,
    case when v_plazo then coalesce(v_evid, v_ini) else v_sig end,
    exists (select 1 from public.recibos r where r.suscripcion_id = s.id and r.studio_id = s.studio_id
             and r.estado in ('PENDIENTE', 'EN_CURSO')),
    (s.baja_efectiva_en is not null or s.baja_al_vencer);
end;
$function$;

-- Mismos permisos que dejó 20261218130000 (`create or replace` ya los conserva; se repiten para que conste la decisión).
revoke all on function public.baja_preaviso_evaluar(text,text,date) from public, anon, authenticated;
grant execute on function public.baja_preaviso_evaluar(text,text,date) to service_role;
