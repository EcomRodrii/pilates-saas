-- Dos huecos de membresías, para cualquier estudio. Todo apagado de serie: sin encender nada, no cambia ningún comportamiento.
-- Requiere 20261224100000.
--
-- 1) «Venta interna»: una tarifa que no está a la venta (`activo = false`) puede asignarla el equipo desde el panel si se
--    marca. La web, el widget y la app siguen mirando solo `activo`. Archivada o sin marcar: no contratable, como siempre.
-- 2) Capacidad compartida para cuotas normales: con `controla_capacidad`, una cuota SIN reparto y con tope (mensual, o
--    semanal × 6) ocupa esas sesiones en los tipos de clase que cubre, sin convertirla en repartida (conserva clases
--    fijas y el cambio de cuota al renovar).

set lock_timeout = '5s';

alter table public.planes_tarifa add column if not exists venta_interna boolean not null default false;
comment on column public.planes_tarifa.venta_interna is
  'Sin estar a la venta, el equipo puede asignarla desde el panel. No la enseña ningún canal público.';

alter table public.planes_tarifa drop constraint if exists planes_tarifa_controla_capacidad_check;
alter table public.planes_tarifa add constraint planes_tarifa_controla_capacidad_check check (
  not controla_capacidad or (tipo = 'MENSUAL'
    and (reparto_sesiones is not null
      or (coalesce(periodicidad_meses, 1) = 1 and (limite_mensual is not null or limite_semanal is not null))))
) not valid;
alter table public.planes_tarifa validate constraint planes_tarifa_controla_capacidad_check;
comment on column public.planes_tarifa.controla_capacidad is
  'Cuota con reparto, o de ciclo mensual con tope de clases y clases elegidas: solo se vende si todas siguen cabiendo en las plazas reales del calendario.';

-- Lo que una tarifa ocupa, en la forma de un reparto: el declarado, o (cuota normal que controla capacidad) un único grupo
-- con su tope y los tipos que cubre. Semanal: 6, las semanas que como mucho toca un periodo de un mes.
-- Exige ciclo de un mes (con ciclos largos el periodo vigente se calcularía mal y se contaría de menos) y clases elegidas
-- («todas» metería todos los tipos del estudio en el cálculo, que admite 12).
create or replace function public.capacidad_reparto_de_plan(p_studio_id text, p_plan_id text)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select case
    when p.tipo <> 'MENSUAL' then null
    when p.reparto_sesiones is not null then p.reparto_sesiones
    when not p.controla_capacidad or coalesce(p.periodicidad_meses, 1) <> 1
      or not exists (select 1 from public.plan_tipos_clase pt where pt.plan_id = p.id) then null
    else (
      select jsonb_build_array(jsonb_build_object(
               'id', '_cuota',
               'sesiones', least(p.limite_mensual, p.limite_semanal * 6),
               'tipos', jsonb_agg(t.id order by t.id)))
        from public.tipos_clase t
       where t.studio_id = p.studio_id and t.archivado_en is null and public.plan_cubre_tipo_clase(p.id, t.id)
      having count(*) > 0 and least(p.limite_mensual, p.limite_semanal * 6) is not null)
  end
    from public.planes_tarifa p
   where p.id = p_plan_id and p.studio_id = p_studio_id;
$function$;

-- Sesiones de la ventana en las que esta clienta tiene plaza fija (mismo criterio que `capacidad_sesiones`).
create or replace function public.capacidad_fijas_de_socio(
  p_studio_id text, p_socio_id text, p_tipos text[], p_desde date, p_hasta date)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select count(distinct se.id)::int
    from public.sesiones se
    join public.plazas_fijas pf
      on pf.studio_id = se.studio_id and pf.socio_id = p_socio_id and pf.estado = 'ACTIVA'
     and (pf.tipo_clase_id is null or pf.tipo_clase_id = se.tipo_clase_id)
     and pf.sala_id is not distinct from se.sala_id
     and pf.dia_semana = extract(dow from (se.inicio at time zone 'Europe/Madrid'))
     and pf.hora_inicio = (se.inicio at time zone 'Europe/Madrid')::time
     and pf.vigencia_desde <= (se.inicio at time zone 'Europe/Madrid')::date
     and (pf.vigencia_hasta is null or pf.vigencia_hasta >= (se.inicio at time zone 'Europe/Madrid')::date)
   where se.studio_id = p_studio_id and coalesce(se.cancelada, false) = false and se.tipo_clase_id = any (p_tipos)
     and (se.inicio at time zone 'Europe/Madrid')::date between p_desde and p_hasta;
$function$;

revoke all on function public.capacidad_reparto_de_plan(text,text) from public, anon, authenticated;
revoke all on function public.capacidad_fijas_de_socio(text,text,text[],date,date) from public, anon, authenticated;
grant execute on function public.capacidad_reparto_de_plan(text,text) to service_role;
grant execute on function public.capacidad_fijas_de_socio(text,text,text[],date,date) to service_role;
-- Se redefine más abajo y conserva sus permisos; se dejan escritos aquí.
revoke all on function public.capacidad_ventana(text,date,date,text,uuid) from public, anon, authenticated;
grant execute on function public.capacidad_ventana(text,date,date,text,uuid) to service_role;

create or replace function public.capacidad_ventana(
  p_studio_id text, p_desde date, p_hasta date, p_plan_extra text default null, p_excluir_reserva uuid default null)
returns table (
  tipo_clase_id text, tipo_nombre text, sesiones integer, plazas_aforo integer, plazas_fijas integer, margen integer,
  oferta integer, demanda_solo_aqui integer, cabe boolean, bloqueo text, hay_calendario boolean)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  v_margen integer := coalesce((select c.margen_plazas_por_clase from public.capacidad_cuotas_config c where c.studio_id = p_studio_id), 0);
  v_tipos text[];
  v_k integer;
  v_oferta integer[];
  v_masks integer[];
  v_ns integer[];
  v_s integer;
  v_i integer;
  v_sum_dem integer;
  v_sum_of integer;
  v_peor text := null;
  v_hay boolean;
  v_exceso integer := -1;
begin
  -- Actividades en juego: las de todas las cuotas con reparto del estudio (también las que no controlan capacidad
  -- ocupan plazas).
  select coalesce(array_agg(distinct t.tipo order by t.tipo), '{}') into v_tipos
    from public.planes_tarifa p
    cross join lateral (select jsonb_array_elements_text(g -> 'tipos') as tipo
                          from jsonb_array_elements(public.capacidad_reparto_de_plan(p_studio_id, p.id)) g) t
   where p.studio_id = p_studio_id and p.tipo = 'MENSUAL';
  v_k := coalesce(array_length(v_tipos, 1), 0);
  if v_k = 0 then return; end if;
  -- Por encima del límite NO se deja de comprobar en silencio (se vendería sin control): ninguna cuota que controle
  -- capacidad se vende hasta que vuelvan a ser 12 o menos.
  if v_k > 12 then
    return query
    select t.t, coalesce(tc.nombre, t.t), 0, 0, 0, v_margen, 0, 0, false,
           format('Las cuotas de este estudio suman %s actividades y el aforo solo se puede comprobar hasta 12, así que no se vende. Junta actividades o desactiva «Vender solo si caben en el calendario».', v_k),
           true
      from unnest(v_tipos) with ordinality as t(t, o)
      left join public.tipos_clase tc on tc.id = t.t and tc.studio_id = p_studio_id
     order by t.o;
    return;
  end if;

  v_oferta := array(
    select coalesce((select sum(greatest(0, x.aforo - v_margen - x.fijas))::int from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x
                      where x.tipo_clase_id = t), 0)
      from unnest(v_tipos) with ordinality as u(t, o) order by o);
  v_hay := exists (select 1 from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x where x.tipo_clase_id = any (v_tipos));

  -- Demanda por grupo → máscara de actividades permitidas.
  select coalesce(array_agg(m), '{}'), coalesce(array_agg(n), '{}') into v_masks, v_ns from (
    select (select coalesce(sum(1 << (array_position(v_tipos, ty) - 1)), 0)
              from unnest(d.tipos) as ty where array_position(v_tipos, ty) is not null)::int as m,
           sum(d.sesiones)::int as n
      from (
        -- Altas vigentes
        -- Cuota normal: sus clases fijas ya se descontaron de la oferta, así que no vuelven a contar como demanda. Las de una
        -- cuota repartida no se descuentan de la oferta (20261224100000), así que su demanda va entera.
        select x.grupo_id,
               greatest(0, x.sesiones - case when p.reparto_sesiones is null
                  then public.capacidad_fijas_de_socio(p_studio_id, s.socio_id, x.tipos, p_desde, p_hasta) else 0 end) as sesiones,
               x.tipos
          from public.suscripciones s
          join public.planes_tarifa p on p.id = s.plan_id and p.studio_id = s.studio_id
          cross join lateral public.capacidad_demanda_de_cuota(
            -- El primer periodo empieza el día del alta, no el 1: con un alta a mitad de mes, repartir el cupo entre el mes
            -- entero contaría de menos a quien ya ha pagado.
            greatest(public.inicio_periodo_de_cuota(s.fecha_fin::date), s.fecha_inicio::date), s.fecha_fin::date,
            s.cuota_ventana_desde, s.cuota_ventana_hasta,
            case when s.baja_al_vencer then s.fecha_fin::date else s.baja_efectiva_en end,
            public.capacidad_reparto_de_plan(p_studio_id, p.id), p_desde, p_hasta) as x
         where s.studio_id = p_studio_id and s.estado in ('ACTIVA', 'PAUSADA') and p.tipo = 'MENSUAL'
           and s.fecha_fin is not null
        union all
        -- Altas en camino (cobro abierto / venta del mostrador pendiente) que todavía no son suscripción
        select x.*
          from public.tarifa_altas_plazas z
          join public.planes_tarifa p on p.id = z.plan_id and p.studio_id = z.studio_id
          cross join lateral public.capacidad_demanda_de_cuota(
            z.periodo_desde, z.periodo_hasta, null, null, null, public.capacidad_reparto_de_plan(p_studio_id, p.id), p_desde, p_hasta) as x
         where z.studio_id = p_studio_id and z.estado = 'RESERVADA' and z.periodo_desde is not null and p.tipo = 'MENSUAL'
           and (p_excluir_reserva is null or z.id <> p_excluir_reserva)
           and not exists (select 1 from public.suscripciones s2 where s2.id = z.suscripcion_id)
        union all
        -- La alta candidata (todavía sin reserva): sus grupos enteros en esta ventana.
        select g ->> 'id', (g ->> 'sesiones')::int, array(select jsonb_array_elements_text(g -> 'tipos'))
          from public.planes_tarifa p cross join lateral jsonb_array_elements(public.capacidad_reparto_de_plan(p_studio_id, p.id)) g
         where p_plan_extra is not null and p.id = p_plan_extra and p.studio_id = p_studio_id
      ) as d
     group by 1
  ) q;

  -- Hall: para cada subconjunto no vacío S de actividades, demanda de los grupos ⊆ S contra la oferta de S.
  for v_s in 1 .. (1 << v_k) - 1 loop
    v_sum_dem := 0;
    for v_i in 1 .. coalesce(array_length(v_masks, 1), 0) loop
      if v_masks[v_i] <> 0 and (v_masks[v_i] & ~v_s) = 0 then v_sum_dem := v_sum_dem + v_ns[v_i]; end if;
    end loop;
    v_sum_of := 0;
    for v_i in 1 .. v_k loop
      if (v_s & (1 << (v_i - 1))) <> 0 then v_sum_of := v_sum_of + v_oferta[v_i]; end if;
    end loop;
    if v_sum_dem - v_sum_of > v_exceso then
      v_exceso := v_sum_dem - v_sum_of;
      if v_exceso > 0 then
        select string_agg(coalesce(tc.nombre, ty.t), ' + ' order by ty.o) into v_peor
          from unnest(v_tipos) with ordinality as ty(t, o) left join public.tipos_clase tc on tc.id = ty.t and tc.studio_id = p_studio_id
         where (v_s & (1 << (ty.o::int - 1))) <> 0;
        v_peor := format('%s: hacen falta %s sesiones y hay %s plazas', v_peor, v_sum_dem, v_sum_of);
      end if;
    end if;
  end loop;

  return query
  select t.t, coalesce(tc.nombre, t.t),
         (select count(*)::int from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x where x.tipo_clase_id = t.t),
         (select coalesce(sum(x.aforo), 0)::int from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x where x.tipo_clase_id = t.t),
         (select coalesce(sum(x.fijas), 0)::int from public.capacidad_sesiones(p_studio_id, p_desde, p_hasta) x where x.tipo_clase_id = t.t),
         v_margen, v_oferta[t.o::int],
         (select coalesce(sum(v_ns[i]), 0)::int from generate_subscripts(v_masks, 1) i where v_masks[i] = (1 << (t.o::int - 1))),
         (v_exceso <= 0 or not v_hay), case when v_hay and v_exceso > 0 then v_peor else null end, v_hay
    from unnest(v_tipos) with ordinality as t(t, o)
    left join public.tipos_clase tc on tc.id = t.t and tc.studio_id = p_studio_id
   order by t.o;
end;
$function$;

-- Igual que en 20261218130000, más: una tarifa que controla capacidad y no se puede contar NO se vende (antes, sin
-- actividades que sumar, salía «cabe»).
revoke all on function public.capacidad_comprobar(text,text,boolean,uuid) from public, anon, authenticated;
grant execute on function public.capacidad_comprobar(text,text,boolean,uuid) to service_role;
create or replace function public.capacidad_comprobar(
  p_studio_id text, p_plan_id text, p_candidata boolean default true, p_excluir_reserva uuid default null)
returns table (cabe boolean, verificable boolean, bloqueo text)
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  w record;
  c record;
  v_cabe boolean := true;
  v_verif boolean := true;
  v_bloqueo text := null;
  v_hay boolean;
  v_vistas integer;
begin
  if not coalesce((select controla_capacidad from public.planes_tarifa where id = p_plan_id and studio_id = p_studio_id), false) then
    return query select true, true, null::text;
    return;
  end if;
  if public.capacidad_reparto_de_plan(p_studio_id, p_plan_id) is null then
    return query select false, false, 'Esta tarifa pide vender solo si caben, pero no se puede contar: elige las clases que incluye (no archivadas), un tope de clases y ciclo de un mes.'::text;
    return;
  end if;
  for w in select * from public.capacidad_ventanas_de_alta(p_studio_id) order by n loop
    select bool_or(v.hay_calendario), count(*) into v_hay, v_vistas
      from public.capacidad_ventana(p_studio_id, w.desde, w.hasta, case when p_candidata then p_plan_id end, p_excluir_reserva) v;
    if coalesce(v_vistas, 0) = 0 or not coalesce(v_hay, false) then v_verif := false; continue; end if;
    select * into c from public.capacidad_ventana(p_studio_id, w.desde, w.hasta, case when p_candidata then p_plan_id end, p_excluir_reserva) v
      where not v.cabe limit 1;
    if found then
      v_cabe := false;
      v_bloqueo := coalesce(v_bloqueo || E'\n', '') || format('%s (%s a %s): %s', case w.n when 1 then 'Este periodo' else 'La renovación' end, w.desde, w.hasta, c.bloqueo);
    end if;
  end loop;
  return query select v_cabe, v_verif, v_bloqueo;
end;
$function$;

-- Asignar desde el panel y cambiar de cuota (al renovar o cobrando la diferencia) admiten las de venta interna. Se parchea la definición viva (no se
-- copia una función de dinero entera); si el texto esperado no está exactamente una vez, la migración falla.
do $patch$
declare
  c record;
  v_def text;
begin
  for c in select * from (values
    ('public.asignar_plan_completo(text,text,jsonb,jsonb,text,text,text[],jsonb)'),
    ('public.cambiar_cuota_al_renovar(text,text,text,text,date,date)'),
    ('public.cambiar_cuota_con_diferencia(text,text,text,text,numeric,text,date,date)')) as t(fn)
  loop
    v_def := pg_get_functiondef(c.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, 'v_plan.activo is not true', ''))) <> length('v_plan.activo is not true') then
      raise exception 'venta_interna: % no tiene la condición esperada una sola vez', c.fn;
    end if;
    execute replace(v_def, 'v_plan.activo is not true',
      '(v_plan.activo is not true and not (v_plan.venta_interna and v_plan.archivado_en is null))');
  end loop;
end
$patch$;
