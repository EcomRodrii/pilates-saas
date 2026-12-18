-- ROOM 58 · verificación SOLO LECTURA de «Mix 4 · alta 18/01 (31,16 €) → 2+2 créditos → día 1 a 69 € → sin arrastre».
-- Se ejecuta a mano contra el entorno AISLADO de pruebas (Stripe en modo test), nunca contra producción:
--   psql "$URL_ENTORNO_AISLADO" -v estudio="'ID_ESTUDIO'" -v sus="'ID_SUSCRIPCION'" -f scripts/room58-mix4-verificar.sql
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

\echo '== 2) Importes esperados: alta 18/01/2027 = 31,16 €; día 1 (01/02/2027) = 69,00 €'
select (select importe from public.recibos where studio_id = :estudio and suscripcion_id = :sus and fecha_vencimiento <= date '2027-01-18' order by fecha_vencimiento, id limit 1) as alta_18_01,
       31.16 as esperado_alta,
       (select importe from public.recibos where studio_id = :estudio and suscripcion_id = :sus and fecha_vencimiento = date '2027-02-01' order by id limit 1) as renovacion_01_02,
       69.00 as esperado_renovacion;

\echo '== 3) Suscripción: periodo y ciclo (CALCULO)'
select s.estado, s.fecha_inicio, s.fecha_fin, s.baja_al_vencer, s.baja_efectiva_en
  from public.suscripciones s where s.studio_id = :estudio and s.id = :sus;

\echo '== 4) Créditos por grupo (CALCULO): Mix 4 = g1 2 Reformer + g2 2 Yoga/Fuerza; tras la renovación usadas = 0 (sin arrastre)'
select * from public.saldo_cuota_reparto(:estudio, :sus) order by grupo_id;

\echo '== 5) Reservas que consumen crédito, por grupo y periodo (para comprobar que lo no usado NO pasa al mes siguiente)'
select r.cuota_grupo_id, (ss.inicio at time zone 'Europe/Madrid')::date as dia, ss.tipo_clase_id, r.estado
  from public.reservas r join public.sesiones ss on ss.id = r.sesion_id
 where r.cuota_suscripcion_id = :sus order by dia, r.cuota_grupo_id;

rollback;
