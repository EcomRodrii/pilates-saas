-- Cambiar qué cubre una tarifa puede soltar reservas de clase fija ya hechas (apagar «Permitir clase fija», quitar
-- una actividad). Dos piezas:
--   1. un cerrojo: ningún cambio directo de una persona del estudio puede quitar cobertura con reservas en juego;
--   2. `guardar_tarifa`: el único camino, que aplica el guardado entero en una transacción, mira qué reservas pierden
--      la cuota con la misma regla de siempre y, si las hay, exige la huella de lo que se confirmó.
-- Para que ninguna reserva nazca a espaldas del recuento, la fila de la tarifa es el cerrojo común: quien la cambia (o
-- cambia sus actividades) la toma `for no key update`; quien materializa clases fijas, `for share` ANTES de decidir a
-- quién reserva. Con el cerrojo ya tomado, cada uno vuelve a leer: en READ COMMITTED la sentencia siguiente ve lo que
-- el otro confirmó.

-- ¿Hay reservas fijas futuras, de quien tiene esta tarifa, en esas actividades? `p_tipos` null = en cualquiera.
create or replace function public.tarifa_tiene_fijas_en(p_plan_id text, p_studio_id text, p_tipos text[])
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1 from reservas r
      join sesiones s on s.id = r.sesion_id
      join suscripciones su on su.studio_id = r.studio_id and su.socio_id = r.socio_id
     where r.studio_id = p_studio_id and su.plan_id = p_plan_id and su.estado = 'ACTIVA'
       and r.id like 'res-pf-%' and r.estado in ('CONFIRMADA', 'LISTA_ESPERA')
       and coalesce(s.cancelada, false) = false and s.inicio > now()
       and (p_tipos is null or s.tipo_clase_id = any(p_tipos))
  );
$function$;
revoke all on function public.tarifa_tiene_fijas_en(text, text, text[]) from public, anon, authenticated;

create or replace function public.cerrojo_clase_fija_tarifa()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_quita boolean := false;
  v_tipos text[];
begin
  if public.es_llamada_servicio() or current_setting('tentare.fijas_confirmadas', true) = '1' then return new; end if;
  if old.tipo = 'MENSUAL' and new.tipo <> 'MENSUAL' then
    v_quita := true;
  elsif old.reparto_sesiones is not null and new.reparto_sesiones is not null and old.plaza_fija_con_reparto then
    select array_agg(t) into v_tipos from (
      select jsonb_array_elements_text(g -> 'tipos') as t from jsonb_array_elements(old.reparto_sesiones) as g
      except
      select jsonb_array_elements_text(g -> 'tipos') from jsonb_array_elements(new.reparto_sesiones) as g
       where new.plaza_fija_con_reparto
    ) as quitados;
    v_quita := v_tipos is not null;
  end if;
  if v_quita and tarifa_tiene_fijas_en(old.id, old.studio_id, v_tipos) then
    raise exception 'CONFIRMAR_FIJAS';
  end if;
  return new;
end;
$function$;
revoke all on function public.cerrojo_clase_fija_tarifa() from public, anon, authenticated;

drop trigger if exists trg_cerrojo_clase_fija_tarifa on public.planes_tarifa;
create trigger trg_cerrojo_clase_fija_tarifa
  before update of tipo, reparto_sesiones, plaza_fija_con_reparto on public.planes_tarifa
  for each row execute function public.cerrojo_clase_fija_tarifa();

-- Quitar una actividad (si aún queda alguna: sin ninguna, la tarifa vale para todas).
create or replace function public.cerrojo_clase_fija_quitar_tipo()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.es_llamada_servicio() and coalesce(current_setting('tentare.fijas_confirmadas', true), '') <> '1' then
    perform 1 from planes_tarifa where id = old.plan_id for no key update;
    if exists (select 1 from plan_tipos_clase where plan_id = old.plan_id)
       and tarifa_tiene_fijas_en(old.plan_id, old.studio_id, array[old.tipo_clase_id]) then
      raise exception 'CONFIRMAR_FIJAS';
    end if;
  end if;
  return old;
end;
$function$;
revoke all on function public.cerrojo_clase_fija_quitar_tipo() from public, anon, authenticated;

drop trigger if exists trg_cerrojo_clase_fija_quitar_tipo on public.plan_tipos_clase;
create trigger trg_cerrojo_clase_fija_quitar_tipo
  after delete or update of plan_id, tipo_clase_id on public.plan_tipos_clase
  for each row execute function public.cerrojo_clase_fija_quitar_tipo();

-- Pasar de «todas las actividades» a unas cuantas.
create or replace function public.cerrojo_clase_fija_acotar()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v record;
begin
  if public.es_llamada_servicio() or current_setting('tentare.fijas_confirmadas', true) = '1' then return null; end if;
  for v in select plan_id, studio_id, count(*) as nuevas from filas_nuevas group by plan_id, studio_id order by plan_id loop
    perform 1 from planes_tarifa where id = v.plan_id for no key update;
    if (select count(*) from plan_tipos_clase where plan_id = v.plan_id) = v.nuevas
       and tarifa_tiene_fijas_en(v.plan_id, v.studio_id, (
         select array_agg(t.id) from tipos_clase t
          where t.studio_id = v.studio_id
            and not exists (select 1 from plan_tipos_clase p where p.plan_id = v.plan_id and p.tipo_clase_id = t.id)
       )) then
      -- Sin actividades fuera, `array_agg` da null y la pregunta sería «en cualquiera»: no se quita nada.
      if exists (select 1 from tipos_clase t where t.studio_id = v.studio_id
                  and not exists (select 1 from plan_tipos_clase p where p.plan_id = v.plan_id and p.tipo_clase_id = t.id)) then
        raise exception 'CONFIRMAR_FIJAS';
      end if;
    end if;
  end loop;
  return null;
end;
$function$;
revoke all on function public.cerrojo_clase_fija_acotar() from public, anon, authenticated;

drop trigger if exists trg_cerrojo_clase_fija_acotar on public.plan_tipos_clase;
create trigger trg_cerrojo_clase_fija_acotar
  after insert on public.plan_tipos_clase
  referencing new table as filas_nuevas
  for each statement execute function public.cerrojo_clase_fija_acotar();

-- `p_cambios`: columnas de la tarifa. `p_tipos`: [{tipo_clase_id, limite_semanal}] o null si no se tocan.
create or replace function public.guardar_tarifa(p_plan_id text, p_cambios jsonb, p_tipos jsonb default null, p_huella text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_studio text := public.current_studio_id();
  v_politica text;
  v_cols text;
  v_antes text[];
  v_pierden text[];
  v_clientas int;
  v_huella text;
begin
  if v_studio is null or not coalesce(public.puede_mover_dinero(), false) then raise exception 'SIN_PERMISO'; end if;
  -- El cerrojo común (otro editor y el materializador). No se bloquea a las clientas: cruzaría el orden con quien ya
  -- las referencia y después materializa.
  perform 1 from planes_tarifa where id = p_plan_id and studio_id = v_studio for no key update;
  if not found then raise exception 'SIN_PERMISO'; end if;

  -- Solo columnas que esa persona podría escribir por sí misma.
  if exists (select 1 from jsonb_object_keys(p_cambios) as k
              where k in ('id', 'studio_id') or not has_column_privilege('authenticated', 'public.planes_tarifa', k, 'UPDATE')) then
    raise exception 'SIN_PERMISO';
  end if;
  select string_agg(format('%I', k), ', ') into v_cols from jsonb_object_keys(p_cambios) as k;

  select plaza_fija_sin_cuota into v_politica from studios where id = v_studio;

  select coalesce(array_agg(r.id), '{}') into v_antes
    from reservas r
    join sesiones s on s.id = r.sesion_id
   where r.studio_id = v_studio and r.id like 'res-pf-%' and r.estado in ('CONFIRMADA', 'LISTA_ESPERA')
     and coalesce(s.cancelada, false) = false and s.inicio > now()
     and r.socio_id in (select socio_id from suscripciones where studio_id = v_studio and plan_id = p_plan_id and estado = 'ACTIVA')
     and public.cuota_cubre_plaza_fija(r.studio_id, r.socio_id, s.tipo_clase_id, (s.inicio at time zone 'Europe/Madrid')::date, false);

  begin
    perform set_config('tentare.fijas_confirmadas', '1', true);
    if v_cols is not null then
      execute format(
        'update public.planes_tarifa set (%1$s) = (select %1$s from jsonb_populate_record(null::public.planes_tarifa, $1)) where id = $2 and studio_id = $3',
        v_cols) using p_cambios, p_plan_id, v_studio;
    end if;
    if p_tipos is not null then
      delete from plan_tipos_clase where plan_id = p_plan_id
         and tipo_clase_id not in (select t ->> 'tipo_clase_id' from jsonb_array_elements(p_tipos) as t);
      insert into plan_tipos_clase (plan_id, tipo_clase_id, studio_id, limite_semanal)
      select p_plan_id, c.id, v_studio, (t ->> 'limite_semanal')::int
        from jsonb_array_elements(p_tipos) as t
        join tipos_clase c on c.id = t ->> 'tipo_clase_id' and c.studio_id = v_studio
      on conflict (plan_id, tipo_clase_id) do update set limite_semanal = excluded.limite_semanal;
      if (select count(*) from plan_tipos_clase where plan_id = p_plan_id) <> jsonb_array_length(p_tipos) then
        raise exception 'ACTIVIDAD_NO_VALIDA';
      end if;
    end if;
    perform set_config('tentare.fijas_confirmadas', '', true);

    select coalesce(array_agg(r.id order by r.id), '{}'), count(distinct r.socio_id) into v_pierden, v_clientas
      from reservas r
      join sesiones s on s.id = r.sesion_id
     where r.id = any(v_antes)
       and not public.cuota_cubre_plaza_fija(r.studio_id, r.socio_id, s.tipo_clase_id, (s.inicio at time zone 'Europe/Madrid')::date, false);

    v_huella := md5(v_politica || ':' || array_to_string(v_pierden, ','));
    if cardinality(v_pierden) > 0 and p_huella is distinct from v_huella then
      raise exception using errcode = 'TE001', message = 'CONFIRMAR_FIJAS';
    end if;
  exception when sqlstate 'TE001' then
    -- El bloque entero se deshace: no se ha guardado nada.
    return jsonb_build_object('guardado', false, 'reservas', cardinality(v_pierden), 'clientas', v_clientas,
      'politica', v_politica, 'huella', v_huella, 'cambiado', p_huella is not null);
  end;
  return jsonb_build_object('guardado', true);
end;
$function$;
revoke all on function public.guardar_tarifa(text, jsonb, jsonb, text) from public, anon;
grant execute on function public.guardar_tarifa(text, jsonb, jsonb, text) to authenticated;

-- El materializador toma TODAS las tarifas de los estudios en juego (una cuota puede asignarse entre medias) ANTES de
-- la sentencia que decide las reservas. Orden:
-- clientas, clases y tarifas, cada grupo por id. Las clientas van primero (candado de clave, el mismo que pide después la
-- reserva) porque las altas bloquean a la clienta y luego la tarifa. Quien edita una tarifa no bloquea clientas ni clases.
do $mig$
declare
  v_def text := pg_get_functiondef('public.materializar_plazas_fijas_interno(integer,text,text[])'::regprocedure);
  v_ancla text := 'order by s.id
   for no key update;';
  v_antes text := 'perform 1 from sesiones s
   where s.id in (';
begin
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) <> length(v_ancla)
     or (length(v_def) - length(replace(v_def, v_antes, ''))) <> length(v_antes) then
    raise exception 'materializar_plazas_fijas_interno no es la esperada';
  end if;
  v_def := replace(v_def, v_antes, 'perform 1 from public.socios as so
   where so.id in (
     select pf.socio_id from public.plazas_fijas as pf
      where pf.estado = ''ACTIVA''
        and (p_plaza_id is null or pf.id = p_plaza_id)
        and (p_sesion_ids is null or pf.sala_id in (select s0.sala_id from public.sesiones as s0 where s0.id = any(p_sesion_ids)))
   )
   order by so.id
   for key share;

  ' || v_antes);
  execute replace(v_def, v_ancla, v_ancla || '

  perform 1 from public.planes_tarifa as pl
   where pl.studio_id in (
     select pf.studio_id from public.plazas_fijas as pf
      where pf.estado = ''ACTIVA''
        and (p_plaza_id is null or pf.id = p_plaza_id)
        and (p_sesion_ids is null or pf.sala_id in (select s0.sala_id from public.sesiones as s0 where s0.id = any(p_sesion_ids)))
   )
   order by pl.id
   for share;');
end
$mig$;
