-- ROOM 58 · verificación SOLO LECTURA de «Mix 4 · alta 18/01 (31,16 €) → 2+2 créditos → día 1 a 69 € → sin arrastre».
-- Se ejecuta a mano contra el entorno AISLADO de pruebas (Stripe en modo test), nunca contra producción:
--   psql "$URL_ENTORNO_AISLADO" -v estudio="'ID_ESTUDIO'" -v sus="'ID_SUSCRIPCION'" -f scripts/room58-mix4-verificar.sql
-- (La función saldo_cuota_reparto NO se usa: lee now() de la base y no sirve con la fecha de la app adelantada.)
-- Ejecútalo DOS veces: (1) tras el alta y el recibo de 31,16 €; (2) tras la renovación del día 1.
-- Todo va dentro de una transacción READ ONLY: no puede escribir. Cada fila dice de dónde sale la evidencia:
--   STRIPE_TEST = el recibo está COBRADO y tiene PaymentIntent (el cobro pasó por Stripe en modo test)
--   SIMULADO    = COBRADO sin PaymentIntent (lo marcó la app/el reloj, no Stripe) o pendiente: NO es un cobro probado
--   CALCULO     = lo que decide la base sin tocar dinero (créditos, fechas)
begin read only;

\echo '== 1) Recibos de la suscripción (qué se cobró de verdad en Stripe test y qué no)'
select r.fecha_vencimiento, r.concepto, r.importe, r.estado, r.fecha_cobro,
       case when r.estado = 'COBRADO' and r.stripe_payment_intent_id like 'pi\_%' then 'STRIPE_TEST'
            else 'SIMULADO' end as evidencia,
       r.stripe_payment_intent_id is not null as tiene_payment_intent
  from public.recibos r
 where r.studio_id = :estudio and r.suscripcion_id = :sus
 order by r.fecha_vencimiento, r.id;

\echo '== 2) Importes esperados: alta 18/01/2027 = 31,16 €; renovación del día 1 = 69,00 € (su vencimiento es el fin del ciclo anterior, 31/01, no el 01/02)'
with r as (
  select importe, fecha_vencimiento, row_number() over (order by fecha_vencimiento, id) as n
    from public.recibos where studio_id = :estudio and suscripcion_id = :sus)
select (select importe from r where n = 1) as alta, 31.16 as esperado_alta,
       (select importe from r where n = 2) as renovacion, 69.00 as esperado_renovacion,
       (select fecha_vencimiento from r where n = 2) as vencimiento_renovacion,
       (select count(*) from r) as recibos_en_total;

\echo '== 3) Suscripción: periodo y ciclo (CALCULO)'
select s.estado, s.fecha_inicio, s.fecha_fin, s.baja_al_vencer, s.baja_efectiva_en
  from public.suscripciones s where s.studio_id = :estudio and s.id = :sus;

\echo '== 4) Créditos usados por grupo Y por periodo de cobro (CALCULO, no depende del reloj de la base: vale con la app adelantada)'
\echo '   Sin arrastre = cada periodo cuenta contra sus propios créditos (g1 2, g2 2); lo que no se usó en enero no suma en febrero.'
with u as (
  select r.cuota_grupo_id as grupo,
         public.fin_periodo_de_cuota(s.fecha_inicio::date, s.fecha_fin::date, (ss.inicio at time zone 'Europe/Madrid')::date, s.cuota_ventana_desde, s.cuota_ventana_hasta) as periodo_hasta,
         count(distinct r.sesion_id)::int as usadas
    from public.reservas r
    join public.sesiones ss on ss.id = r.sesion_id
    join public.suscripciones s on s.id = r.cuota_suscripcion_id
   where r.cuota_suscripcion_id = :sus and r.studio_id = :estudio
     and (r.estado in ('CONFIRMADA', 'ASISTIDA', 'NO_ASISTIO') or (r.estado = 'CANCELADA' and r.gasta_clase_cuota))
     and coalesce(ss.cancelada, false) = false
   group by 1, 2)
select u.periodo_hasta, u.grupo, (g.fila ->> 'sesiones')::int as creditos, u.usadas, (g.fila ->> 'sesiones')::int - u.usadas as quedan
  from u
  join public.suscripciones s on s.id = :sus
  join public.planes_tarifa p on p.id = s.plan_id and p.studio_id = s.studio_id
  cross join lateral jsonb_array_elements(p.reparto_sesiones) as g(fila)
 where g.fila ->> 'id' = u.grupo
 order by u.periodo_hasta, u.grupo;

\echo '== 5) Reservas que consumen crédito, por grupo y día'
select r.cuota_grupo_id, (ss.inicio at time zone 'Europe/Madrid')::date as dia, ss.tipo_clase_id, r.estado
  from public.reservas r join public.sesiones ss on ss.id = r.sesion_id
 where r.cuota_suscripcion_id = :sus order by dia, r.cuota_grupo_id;

rollback;
