-- Lo que la alumna lleva gastado de cada fila de su cuota repartida, en el periodo de cobro de hoy.
-- La misma cuenta que decide si puede reservar (`elegir_grupo_de_cuota`), para que la app no diga «te queda una»
-- cuando el servidor ya no la deja. Solo servidor: quien llama comprueba antes que la suscripción es suya.
create or replace function public.saldo_cuota_reparto(p_studio_id text, p_suscripcion_id text)
returns table (grupo_id text, sesiones int, tipos text[], usadas int, hasta date)
language sql
stable
set search_path to 'public', 'pg_temp'
as $function$
  select g.fila ->> 'id',
         (g.fila ->> 'sesiones')::int,
         array(select jsonb_array_elements_text(g.fila -> 'tipos')),
         (select count(distinct r.sesion_id)::int
            from public.reservas as r
            join public.sesiones as ss on ss.id = r.sesion_id
           where r.cuota_suscripcion_id = s.id and r.cuota_grupo_id = g.fila ->> 'id'
             and r.studio_id = s.studio_id and r.socio_id = s.socio_id
             and (r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or (r.estado = 'CANCELADA' and r.gasta_clase_cuota))
             and coalesce(ss.cancelada, false) = false
             and public.fin_periodo_de_cuota(s.fecha_inicio::date, s.fecha_fin::date, (ss.inicio at time zone 'Europe/Madrid')::date, s.cuota_ventana_desde, s.cuota_ventana_hasta) = d.hasta),
         d.hasta
    from public.suscripciones as s
    join public.planes_tarifa as p on p.id = s.plan_id and p.studio_id = s.studio_id
    cross join lateral (
      select public.fin_periodo_de_cuota(s.fecha_inicio::date, s.fecha_fin::date,
        greatest(public.hoy_estudio(), coalesce(s.fecha_inicio::date, public.hoy_estudio())), s.cuota_ventana_desde, s.cuota_ventana_hasta) as hasta
    ) as d
    cross join lateral jsonb_array_elements(p.reparto_sesiones) with ordinality as g(fila, orden)
   where s.id = p_suscripcion_id and s.studio_id = p_studio_id and s.estado = 'ACTIVA'
     and p.tipo = 'MENSUAL' and p.reparto_sesiones is not null
     and (s.fecha_fin is null or s.fecha_fin >= public.hoy_estudio())
     -- Si otra cuota suya paga antes esa actividad, su saldo no es el que decide la reserva: no se enseña.
     and not exists (
       select 1
         from public.suscripciones as o
         join public.planes_tarifa as po on po.id = o.plan_id and po.studio_id = o.studio_id
        where o.studio_id = s.studio_id and o.socio_id = s.socio_id and o.id <> s.id and o.estado = 'ACTIVA'
          and po.tipo = 'MENSUAL' and po.reparto_sesiones is not null
          and (o.fecha_fin is null or o.fecha_fin >= public.hoy_estudio())
          and (coalesce(o.fecha_fin::date, 'infinity'::date), o.id collate "C") < (coalesce(s.fecha_fin::date, 'infinity'::date), s.id collate "C")
          and exists (select 1 from jsonb_array_elements(po.reparto_sesiones) as og
                       where (og -> 'tipos') ?| array(select jsonb_array_elements_text(g.fila -> 'tipos'))))
   order by g.orden;
$function$;

revoke all on function public.saldo_cuota_reparto(text, text) from public, anon, authenticated;
grant execute on function public.saldo_cuota_reparto(text, text) to service_role;
