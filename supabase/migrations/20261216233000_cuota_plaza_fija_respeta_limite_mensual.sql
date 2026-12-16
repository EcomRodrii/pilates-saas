-- El mes de cinco semanas: «su plaza todas las semanas» o «4 clases y para».
--
-- El máximo mensual dejó fuera a las plazas fijas a propósito (20261204231502): una plaza fija semanal se reserva las
-- cinco semanas aunque la cuota diga 4 al mes. Hay estudios que quieren justo eso y estudios que no, así que es un
-- ajuste de la TARIFA y nace apagado.
--
-- Con el ajuste, el motor le reserva por orden de fecha hasta llegar al máximo de ese mes natural, contando lo que ya
-- tenga reservado (lo mismo que cuenta `calcular_excede_limite_mensual`). No quita reservas ya hechas: encenderlo solo
-- afecta a lo que el motor reserve desde entonces.

set lock_timeout = '5s';

alter table public.planes_tarifa
  add column if not exists plaza_fija_respeta_limite_mensual boolean not null default false;

comment on column public.planes_tarifa.plaza_fija_respeta_limite_mensual is
  'Cuotas MENSUAL con limite_mensual: la clase fija se deja de reservar sola al llegar al máximo del mes. De serie, no.';

-- Se parchea la función VIVA (ver 20261216230000): cada ancla tiene que encajar exactamente una vez o falla entera.
do $$
declare
  v_firma constant text := 'public.materializar_plazas_fijas_interno(integer,text,text[])';
  v_def text := pg_get_functiondef(v_firma::regprocedure);
  v_anclas text[] := array[
    $a$      s.id          as sesion_id,$a$,
    $a$  candidatas as ($a$,
    $a$    from matches m
    where m.rn_dup = 1$a$
  ];
  v_nuevos text[] := array[
    $n$      s.id          as sesion_id,
      s.inicio      as inicio,
      s.tipo_clase_id as tipo_id,$n$,
    $n$  -- Máximo del mes, solo para tarifas que lo piden. `tope` es la más restrictiva de sus cuotas que cubren esta clase.
  con_tope as (
    select x.* from (
      select m0.*, t.limite,
        row_number() over (partition by m0.socio_id, t.plan_id, date_trunc('month', m0.inicio at time zone 'Europe/Madrid')
                           order by m0.inicio, m0.sesion_id) as orden_mes,
        case when t.plan_id is null then 0 else (
          select count(*)
            from reservas rm
            join sesiones sm on sm.id = rm.sesion_id
           where rm.socio_id = m0.socio_id and rm.studio_id = m0.studio_id
             and (rm.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')
                  or (rm.estado = 'CANCELADA' and rm.gasta_clase_cuota and not exists (
                        select 1 from reservas otra
                         where otra.studio_id = rm.studio_id and otra.socio_id = rm.socio_id and otra.sesion_id = rm.sesion_id
                           and (otra.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')
                                or (otra.estado = 'CANCELADA' and otra.gasta_clase_cuota and otra.id < rm.id)))))
             and coalesce(sm.cancelada, false) = false
             and date_trunc('month', sm.inicio at time zone 'Europe/Madrid') = date_trunc('month', m0.inicio at time zone 'Europe/Madrid')
             and public.plan_cubre_tipo_clase(t.plan_id, sm.tipo_clase_id)
        ) end as ya_tiene
      from matches m0
      left join lateral (
        select p.id as plan_id, p.limite_mensual as limite
          from suscripciones su
          join planes_tarifa p on p.id = su.plan_id and p.studio_id = su.studio_id
         where su.studio_id = m0.studio_id and su.socio_id = m0.socio_id and su.estado = 'ACTIVA'
           and p.tipo = 'MENSUAL' and p.limite_mensual is not null and p.plaza_fija_respeta_limite_mensual
           and (su.fecha_fin is null or su.fecha_fin >= public.hoy_estudio())
           and public.plan_cubre_tipo_clase(p.id, m0.tipo_id)
         order by p.limite_mensual asc, p.id collate "C"
         limit 1
      ) t on true
      where m0.rn_dup = 1
    ) x
    where x.limite is null or x.ya_tiene + x.orden_mes <= x.limite
  ),
  candidatas as ($n$,
    $n$    from con_tope m$n$
  ];
  i int;
  v_veces int;
begin
  if position('con_tope' in v_def) > 0 then
    return; -- ya aplicada
  end if;
  for i in 1 .. array_length(v_anclas, 1) loop
    v_veces := (length(v_def) - length(replace(v_def, v_anclas[i], ''))) / length(v_anclas[i]);
    if v_veces <> 1 then
      raise exception 'materializar_plazas_fijas_interno: el ancla % encaja % veces', i, v_veces;
    end if;
    v_def := replace(v_def, v_anclas[i], v_nuevos[i]);
  end loop;
  execute v_def;

  if has_function_privilege('anon', v_firma, 'EXECUTE')
     or has_function_privilege('authenticated', v_firma, 'EXECUTE')
     or not has_function_privilege('service_role', v_firma, 'EXECUTE') then
    raise exception 'materializar_plazas_fijas_interno: permisos inesperados tras CREATE OR REPLACE';
  end if;
end $$;
