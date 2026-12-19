-- Crecimiento, fase 1: ¿cuántas clientas nuevas trajo cada origen, y qué
-- dejaron en sus primeros 30 días?
--
-- El origen ya se guarda: `socios.origen_lead` (migr 20260812013920) es la
-- etiqueta de la visita en la que se dio de alta (`?ref=` del widget o del
-- enlace, o las UTM de un anuncio), saneada al escribir
-- (lib/reservar/origen-llegada.ts). Esto solo la cruza con lo que hizo después:
--
--   · altas            fichas dadas de alta desde `p_desde` (sin las borradas);
--   · con_reserva      de ellas, las que reservaron una clase en sus primeros
--                      30 días (reserva que existió: confirmada, asistida o
--                      no asistida; ni anuladas ni lista de espera);
--   · con_compra       las que pagaron algo en sus primeros 30 días (NULL si
--                      quien pregunta no puede ver finanzas, ver abajo);
--   · ingresos_30_dias lo ingresado de verdad en esos 30 días, neto de
--                      devoluciones y por fecha de COBRO: `recibo_importe_ingresado`,
--                      nunca `importe` en bruto (docs/cifras-financieras.md).
--
-- «30 días» son 30 días naturales de Madrid desde el día del alta, igual para
-- reservas (`creado_en`) y cobros (`fecha_cobro`, que ya es día). Zona fija,
-- como el resto de cifras del panel: `studios.zona_horaria` aún no se usa en
-- ninguna. Un recibo sin `fecha_cobro` no cuenta, mismo criterio que Informes.
--
-- Solo clientas NUEVAS a propósito: en un estudio casi todas las reservas son
-- de clientas de siempre que entran por la app, y atribuirles ingresos a un
-- canal inflaría la cifra.
--
-- SECURITY INVOKER: la cerradura es la RLS de `socios`, `reservas` y `recibos`.
-- Encima, solo PROPIETARIO y MANAGER: recepción ve fichas, pero no el negocio
-- agregado del estudio (mismo criterio que `widget_eventos_lectura`).
--
-- ⚠️ MANAGER no lee `recibos` (`recibos_lectura` exige `puede_ver_finanzas()`):
-- para ella la suma saldría 0 y diría «nadie compró», que es falso. Por eso
-- `con_compra` e `ingresos_30_dias` van a NULL («no lo puedes ver») cuando no
-- puede ver finanzas, en vez de un cero inventado.
--
-- Las funciones de ayuda van envueltas en `(select …)` para que Postgres las
-- evalúe una vez y no por fila.
create or replace function public.clientas_nuevas_por_origen(p_desde date)
returns table(origen text, altas bigint, con_reserva bigint, con_compra bigint, ingresos_30_dias numeric)
language sql
stable
security invoker
set search_path = public
as $$
  with nuevas as (
    select s.id, s.origen_lead, (s.fecha_alta at time zone 'Europe/Madrid')::date as dia_alta
    from public.socios as s
    where s.studio_id = (select public.current_studio_id())
      and (select public.current_rol()) in ('PROPIETARIO', 'MANAGER')
      and s.borrado_en is null
      and s.fecha_alta >= p_desde
  ),
  por_clienta as (
    select
      n.id,
      n.origen_lead,
      exists (
        select 1 from public.reservas as r
        where r.socio_id = n.id
          and r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO')
          and (r.creado_en at time zone 'Europe/Madrid')::date >= n.dia_alta
          and (r.creado_en at time zone 'Europe/Madrid')::date < n.dia_alta + 30
      ) as reservo,
      coalesce((
        select sum(public.recibo_importe_ingresado(rc.estado, rc.importe, rc.importe_devuelto))
        from public.recibos as rc
        where rc.socio_id = n.id
          and rc.fecha_cobro >= n.dia_alta
          and rc.fecha_cobro < n.dia_alta + 30
      ), 0) as ingresado
    from nuevas as n
  )
  select
    p.origen_lead as origen,
    count(*) as altas,
    count(*) filter (where p.reservo) as con_reserva,
    case when (select public.puede_ver_finanzas())
         then count(*) filter (where p.ingresado > 0) end as con_compra,
    case when (select public.puede_ver_finanzas())
         then sum(p.ingresado) end as ingresos_30_dias
  from por_clienta as p
  group by p.origen_lead;
$$;

comment on function public.clientas_nuevas_por_origen(date) is
  'Crecimiento F1: clientas nuevas desde p_desde por socios.origen_lead, con primera reserva, primera compra e ingreso neto (recibo_importe_ingresado) en sus primeros 30 días. Solo PROPIETARIO/MANAGER del propio estudio; compras e ingresos, NULL sin puede_ver_finanzas().';

-- Nada para anon (ni heredado de PUBLIC ni directo por los privilegios por
-- defecto del esquema); solo para quien entra al panel.
revoke all on function public.clientas_nuevas_por_origen(date) from public;
revoke all on function public.clientas_nuevas_por_origen(date) from anon;
grant execute on function public.clientas_nuevas_por_origen(date) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- Limpieza de orígenes antiguos. Antes de esta fase `origen_lead` y
-- `widget_eventos.origen` aceptaban cualquier texto que llegara en la URL, y
-- ahora se enseñan agrupados en el panel. Un origen no debe ser nunca un dato
-- personal (RGPD art. 5.1.c): se vacían los que parecen un correo o un
-- teléfono, la misma regla que aplica hoy `normalizarOrigen`
-- (lib/reservar/origen-llegada.ts) a lo nuevo. Vaciar solo pierde una
-- atribución; ni el webhook de la API (no vigila `origen_lead`) ni las guardas
-- de `socios` reaccionan a esta columna.
update public.socios
set origen_lead = null
where origen_lead is not null
  and (origen_lead like '%@%' or origen_lead like '%＠%'
       or (origen_lead ~ '^[0-9[:space:]().+-]+$'
           and length(regexp_replace(origen_lead, '[^0-9]', '', 'g')) >= 9));

update public.widget_eventos
set origen = null
where origen is not null
  and (origen like '%@%' or origen like '%＠%'
       or (origen ~ '^[0-9[:space:]().+-]+$'
           and length(regexp_replace(origen, '[^0-9]', '', 'g')) >= 9));
