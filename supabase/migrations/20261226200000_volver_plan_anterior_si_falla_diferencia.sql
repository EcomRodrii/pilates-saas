-- I-126. Cambio de plan pagando la diferencia: si ese cobro falla del todo, la clienta se queda con el último plan PAGADO
-- hasta el fin de lo pagado. La cuota viva (`sus-camb-<anterior>`) recupera el plan anterior: no se cancela ni reactiva
-- ninguna, así que se conservan fecha, baja, pausa y clases fijas. Política definitiva pendiente de Marcos.

-- Mientras la diferencia no esté cobrada, la plaza del plan anterior sigue contando para el cupo comercial.
create or replace function public.tarifa_altas_ocupacion(p_plan_id text, p_studio_id text)
returns table (maximo integer, vigentes integer, reservadas integer)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select p.max_altas_activas,
         (select count(*)::int from public.suscripciones as s
           where s.studio_id = p.studio_id and s.plan_id = p.id and s.estado in ('ACTIVA', 'PAUSADA')),
         (select count(*)::int from public.tarifa_altas_plazas as z
           where z.plan_id = p.id and z.estado = 'RESERVADA'
             and not exists (select 1 from public.suscripciones as s where s.id = z.suscripcion_id))
         + (select count(*)::int from public.suscripciones as a
              join public.suscripciones as n on n.id = 'sus-camb-' || a.id and n.studio_id = a.studio_id
              join public.recibos as r on r.id = 'rec-camb-' || a.id and r.studio_id = a.studio_id
             where a.studio_id = p.studio_id and a.plan_id = p.id and a.estado = 'CANCELADA'
               and n.fecha_fin::date >= public.hoy_estudio()
               and not exists (select 1 from public.recibos as o
                                where o.studio_id = n.studio_id and o.suscripcion_id = n.id and o.id <> r.id and o.estado = 'COBRADO')
               and n.estado in ('ACTIVA', 'PAUSADA') and n.plan_id <> p.id
               and r.estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO'))
    from public.planes_tarifa as p
   where p.id = p_plan_id and p.studio_id = p_studio_id;
$function$;
revoke all on function public.tarifa_altas_ocupacion(text, text) from public, anon, authenticated;
grant execute on function public.tarifa_altas_ocupacion(text, text) to service_role;

-- Lo mismo para el aforo por calendario (`controla_capacidad`).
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
        -- I-126: diferencia sin cobrar. Se guardan los huecos del plan anterior que el plan nuevo no cubre.
        select x.*
          from public.suscripciones a
          join public.suscripciones s on s.id = 'sus-camb-' || a.id and s.studio_id = a.studio_id
          join public.recibos r on r.id = 'rec-camb-' || a.id and r.studio_id = a.studio_id
          join public.planes_tarifa p on p.id = a.plan_id and p.studio_id = a.studio_id
          cross join lateral public.capacidad_demanda_de_cuota(
            greatest(public.inicio_periodo_de_cuota(s.fecha_fin::date), s.fecha_inicio::date), s.fecha_fin::date,
            s.cuota_ventana_desde, s.cuota_ventana_hasta,
            case when s.baja_al_vencer then s.fecha_fin::date else s.baja_efectiva_en end,
            public.capacidad_reparto_de_plan(p_studio_id, p.id), p_desde, p_hasta) as x
         where a.studio_id = p_studio_id and a.estado = 'CANCELADA' and s.estado in ('ACTIVA', 'PAUSADA')
           and s.plan_id <> a.plan_id and p.tipo = 'MENSUAL' and s.fecha_fin is not null
           and r.estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO')
           and s.fecha_fin::date >= public.hoy_estudio()
           and not exists (select 1 from public.recibos o
                            where o.studio_id = s.studio_id and o.suscripcion_id = s.id and o.id <> r.id and o.estado = 'COBRADO')
           and not x.tipos <@ array(select jsonb_array_elements_text(g -> 'tipos')
                                      from jsonb_array_elements(public.capacidad_reparto_de_plan(p_studio_id, s.plan_id)) g)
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
revoke all on function public.capacidad_ventana(text,date,date,text,uuid) from public, anon, authenticated;
grant execute on function public.capacidad_ventana(text,date,date,text,uuid) to service_role;

create or replace function public.volver_al_plan_anterior(p_studio_id text, p_recibo_id text)
returns jsonb
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_rec public.recibos%rowtype;
  v_ant public.suscripciones%rowtype;
  v_viva public.suscripciones%rowtype;
  v_plan public.planes_tarifa%rowtype;
  v_ant_id text;
  v_ya boolean := false;
  v_fuera text[] := '{}';
  v_cuenta jsonb := '{}';
  v_max_tipo integer;
  v_sem text; v_mes text; v_tipo text;
  v_maximo integer; v_vigentes integer; v_reservadas integer;
  x record;
begin
  if p_recibo_id not like 'rec-camb-%' then
    return jsonb_build_object('vuelto', false, 'motivo', 'no_aplica');
  end if;
  v_ant_id := substr(p_recibo_id, length('rec-camb-') + 1);

  select * into v_ant from public.suscripciones where id = v_ant_id and studio_id = p_studio_id for update;
  select * into v_viva from public.suscripciones where id = 'sus-camb-' || v_ant_id and studio_id = p_studio_id for update;
  select * into v_rec from public.recibos where id = p_recibo_id and studio_id = p_studio_id for update;
  if v_ant.id is null or v_viva.id is null or v_rec.id is null or v_rec.suscripcion_id is distinct from v_viva.id then
    return jsonb_build_object('vuelto', false, 'motivo', 'no_aplica');
  end if;

  if v_rec.estado = 'ANULADO' and v_viva.plan_id = v_ant.plan_id then
    -- Repasar una vuelta solo vale con la cuota aún viva: si después cambió o se canceló, no se toca ninguna reserva.
    if v_viva.estado not in ('ACTIVA', 'PAUSADA') then
      return jsonb_build_object('vuelto', false, 'motivo', 'cambio_posterior');
    end if;
    v_ya := true;
  else
    if v_rec.estado <> 'FALLIDO' then
      return jsonb_build_object('vuelto', false, 'motivo', 'no_aplica');
    end if;
    -- Con un cobro abierto todavía puede pagar: no es definitivo.
    if v_rec.checkout_session_id is not null or v_rec.cobro_off_session_clave is not null
       or v_rec.cobro_mostrador_pi is not null or v_rec.cobro_mostrador_checkout_session_id is not null
       or v_rec.confirmacion_pendiente_desde is not null then
      return jsonb_build_object('vuelto', false, 'motivo', 'cobro_en_curso');
    end if;
    if v_viva.estado not in ('ACTIVA', 'PAUSADA') or v_ant.estado <> 'CANCELADA' then
      return jsonb_build_object('vuelto', false, 'motivo', 'cambio_posterior');
    end if;
    -- Ya pagó un periodo al plan nuevo (la fecha sola no sirve: una pausa también la mueve).
    if exists (select 1 from public.recibos
                where studio_id = p_studio_id and suscripcion_id = v_viva.id and id <> v_rec.id and estado = 'COBRADO') then
      return jsonb_build_object('vuelto', false, 'motivo', 'renovada');
    end if;
    -- Otro pago de la cuota en vuelo (la renovación): ni se vuelve atrás ni se da el periodo por terminado.
    if exists (select 1 from public.recibos
                where studio_id = p_studio_id and suscripcion_id = v_viva.id and id <> v_rec.id and estado <> 'ANULADO'
                  and (estado = 'EN_CURSO' or (estado in ('PENDIENTE', 'FALLIDO') and (checkout_session_id is not null
                       or cobro_off_session_clave is not null or cobro_mostrador_pi is not null
                       or cobro_mostrador_checkout_session_id is not null or confirmacion_pendiente_desde is not null)))) then
      return jsonb_build_object('vuelto', false, 'motivo', 'cobro_en_curso');
    end if;
    if v_viva.fecha_fin is null or v_viva.fecha_fin::date < public.hoy_estudio() then
      return jsonb_build_object('vuelto', false, 'motivo', 'periodo_terminado');
    end if;
    -- Otro cobro vivo de la cuota nueva (p. ej. la renovación ya emitida a su precio): volver ahora le haría pagar
    -- el plan nuevo y recibir el anterior. Se espera a que se resuelva.
    if exists (select 1 from public.recibos
                where studio_id = p_studio_id and suscripcion_id = v_viva.id and id <> v_rec.id
                  and estado in ('PENDIENTE', 'EN_CURSO', 'FALLIDO')) then
      return jsonb_build_object('vuelto', false, 'motivo', 'otro_cobro_pendiente');
    end if;

    update public.recibos
       set estado = 'ANULADO', anulado_en = now(), proximo_reintento = null,
           concepto = concepto || ' (se mantiene el plan anterior)'
     where id = v_rec.id and studio_id = p_studio_id;
    update public.suscripciones set plan_id = v_ant.plan_id where id = v_viva.id and studio_id = p_studio_id;
  end if;

  select * into v_plan from public.planes_tarifa where id = v_ant.plan_id and studio_id = p_studio_id;

  -- Lo reservado que el plan anterior no paga. Primero lo ya consumido; después, por antigüedad de la reserva.
  -- Lo pagado con bono o con recuperación no se cuenta ni se toca.
  for x in
    select r.id, r.estado, se.inicio, se.tipo_clase_id
      from public.reservas as r
      join public.sesiones as se on se.id = r.sesion_id and se.studio_id = r.studio_id
     where r.studio_id = p_studio_id and r.socio_id = v_viva.socio_id
       and r.estado in ('CONFIRMADA', 'LISTA_ESPERA', 'ASISTIDA', 'NO_ASISTIO')
       and coalesce(se.cancelada, false) = false
       and se.inicio >= date_trunc('month', now()) - interval '7 days'
       and (r.bono_suscripcion_id is null or r.bono_devuelto_en is not null)
       -- Al repasar, lo reservado después de la vuelta (ya validado o puesto a mano) no se toca.
       and (not v_ya or r.creado_en <= v_rec.anulado_en)
       and public.reserva_exige_plan(r.studio_id, se.tipo_clase_id)
       and not exists (select 1 from public.recuperaciones as rc
                        where rc.studio_id = r.studio_id and rc.usada_en_reserva_id = r.id and rc.estado = 'USADA')
     order by (r.estado = 'CONFIRMADA' and se.inicio > now()), r.creado_en, r.id
  loop
    if not public.plan_cubre_tipo_clase(v_plan.id, x.tipo_clase_id) then
      if x.inicio > now() and x.estado in ('CONFIRMADA', 'LISTA_ESPERA') then v_fuera := v_fuera || x.id; end if;
      continue;
    end if;
    if x.estado = 'LISTA_ESPERA' then continue; end if;
    v_sem := 's' || to_char(x.inicio at time zone 'Europe/Madrid', 'IYYY-IW');
    v_mes := 'm' || to_char(x.inicio at time zone 'Europe/Madrid', 'YYYY-MM');
    v_tipo := v_sem || ':' || coalesce(x.tipo_clase_id, '');
    select limite_semanal into v_max_tipo from public.plan_tipos_clase
     where plan_id = v_plan.id and studio_id = p_studio_id and tipo_clase_id = x.tipo_clase_id;
    if x.estado = 'CONFIRMADA' and x.inicio > now() and (
         coalesce((v_cuenta ->> v_sem)::int, 0) >= v_plan.limite_semanal
         or coalesce((v_cuenta ->> v_mes)::int, 0) >= v_plan.limite_mensual
         or coalesce((v_cuenta ->> v_tipo)::int, 0) >= v_max_tipo) then
      v_fuera := v_fuera || x.id;
      continue;
    end if;
    v_cuenta := v_cuenta || jsonb_build_object(
      v_sem, coalesce((v_cuenta ->> v_sem)::int, 0) + 1,
      v_mes, coalesce((v_cuenta ->> v_mes)::int, 0) + 1,
      v_tipo, coalesce((v_cuenta ->> v_tipo)::int, 0) + 1);
  end loop;

  -- El cupo comercial puede quedar superado en un caso excepcional: las altas nuevas ya quedan bloqueadas; se avisa.
  select o.maximo, o.vigentes, o.reservadas into v_maximo, v_vigentes, v_reservadas
    from public.tarifa_altas_ocupacion(v_plan.id, p_studio_id) as o;

  return jsonb_build_object('vuelto', true, 'ya_hecho', v_ya, 'reservas', to_jsonb(v_fuera),
                            'sobre_cupo', coalesce(v_vigentes + v_reservadas > v_maximo, false));
end;
$function$;
revoke all on function public.volver_al_plan_anterior(text, text) from public, anon, authenticated;
grant execute on function public.volver_al_plan_anterior(text, text) to service_role;
