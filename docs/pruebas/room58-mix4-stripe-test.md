# ROOM 58 · Mix 4 · 31,16 € → 2+2 créditos → día 1 a 69 € → sin arrastre (Stripe modo test)

> **Sustituido por `room58-matriz-cierre-operativo.md`** (20-dic-2026): esa es la matriz vigente; este texto queda como detalle.

**Estado: ejecutada el 18-dic-2026** en local, con Stripe en modo test (ver las notas de la ejecución, al final). Para repetirla, usa un entorno aislado como el de #3132 (Cupos).
Este documento no monta ningún Stripe propio.

## Reglas
- Solo `sk_test_…` real, fuera de producción (`lib/billing/modo-stripe.ts` bloquea lo contrario). Comprobación previa: `node scripts/stripe-sandbox-check.mjs`.
- Datos ficticios, tarjetas de prueba de Stripe, estudio de prueba. Ningún correo ni aviso real a destinatarias reales.
- No tocar producción; no fusionar; no cambiar la rama de #3132.
- Si un paso depende de un código que aún no está en ese entorno (la migración `20261218130000` de #3137 o el tope de #3132), **no se da por probado**: se anota «no ejecutado».

## Pasos
1. Estudio ficticio con cuota Mix 4: `reparto_sesiones` = g1 2 Reformer + g2 2 Yoga/Fuerza, precio 69 €, cobro día 1 activo.
2. **Alta el 18/01/2027** (comprador de prueba, tarjeta `4242…`): Checkout en modo test. Esperado: importe **31,16 €** (prorrata 18–31/01), webhook recibido, recibo COBRADO con `stripe_payment_intent_id`, suscripción ACTIVA hasta 31/01.
3. Reservar 1 clase Reformer (g1) y 1 de Yoga (g2); **dejar 1 crédito sin usar en cada grupo**.
4. Ejecutar `scripts/room58-mix4-verificar.sql` (1.ª pasada) y guardar la salida.
5. **Día 1 (01/02/2027)**: la renovación la dispara el reloj de la **app** (cron de renovaciones con fecha simulada), no un reloj de Stripe: los recibos de renovación de Tentare se cobran off-session por la app. Dos variantes, que hay que etiquetar por separado:
   - **A · cobro real en Stripe test:** el recibo de renovación se cobra con el método guardado (PaymentIntent real en modo test).
   - **B · solo reloj simulado:** si no hay método guardado o el cobro no pasa por Stripe, el recibo queda sin PaymentIntent y cuenta como SIMULADO.
6. Ejecutar de nuevo `scripts/room58-mix4-verificar.sql` (2.ª pasada).

## Qué debe salir
| Comprobación | Esperado | Clase de evidencia |
|---|---|---|
| Recibo del alta | 31,16 € COBRADO con PaymentIntent | STRIPE_TEST |
| Recibo del día 1 | 69,00 € | STRIPE_TEST solo si tiene PaymentIntent y COBRADO; si no, SIMULADO |
| Créditos tras el día 1 | g1 = 2, g2 = 2, usadas = 0 | CALCULO |
| Sin arrastre | los 2 créditos sin usar de enero no suman en febrero (total 4, no 6) | CALCULO |
| Una sola renovación | un único recibo de febrero; sin doble renovación | CALCULO |
| Capacidad | febrero sigue contando la plaza una sola vez (`tarifa_disponibilidad`) | CALCULO |

## Notas de la ejecución del 18-dic (Cupos, `555b2a9a3`)
- Con la fecha de la app adelantada, Stripe rechaza el `expires_at` de la retención de plaza (queda fuera de su ventana): el alta se hizo sin `max_altas_activas` y se repuso después. La retención se probó aparte en #3132.
- Los crons se invocaron directamente contra `/api/inngest` en desarrollo, no por el programador de Inngest.
- El verificador ya no usa `saldo_cuota_reparto` (lee el `now()` real de la base) y busca el recibo de renovación por orden, no por el vencimiento `2027-02-01` (vence el 31/01).

## Qué NO cubre
Lista de espera de mensualidad, capacidad compartida, baja con preaviso, entrega real de avisos, panel real, ni la parte del tope explícito de plazas fijas (#3131). La columna de evidencia del verificador es la que manda: un recibo marcado COBRADO sin PaymentIntent **no** es un cobro probado.
