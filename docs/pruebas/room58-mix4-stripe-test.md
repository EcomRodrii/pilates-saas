# ROOM 58 · Mix 4 · 31,16 € → 2+2 créditos → día 1 a 69 € → sin arrastre (Stripe modo test)

> **Sustituido por `room58-matriz-cierre-operativo.md`** (20-dic-2026): esa es la matriz vigente; este texto queda como detalle.

**Estado: ejecutada el 18-dic-2026 y repetida el 21-dic-2026 tras #3198**, en local, con Stripe en modo test (ver las notas y los registros, al final). Para repetirla, usa un entorno aislado como el de #3132 (Cupos).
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

## Registro de lo comprobado con Stripe en modo test (18-dic-2026)

Todo con datos ficticios, cuenta conectada de prueba, tarjeta `4242…` y base local desechable. Ningún cobro real, ningún aviso a nadie, ninguna cuenta de estudio real.

| Escenario | Resultado observado | Código probado | Clase |
|---|---|---|---|
| Cupo de altas de una cuota (#3132), checkout alojado y webhook | sesión caducada → plaza liberada, sin suscripción ni recibo; segunda compradora recibe 409 «Esta cuota está completa de momento.»; pago aprobado → 1 suscripción ACTIVA, 1 recibo COBRADO, plaza CONFIRMADA; reenviar el evento no duplica; renovación con el cupo lleno → misma suscripción un mes más, sin plaza nueva; cancelar y cerrar la venta → 409; reabrir → vuelve a reservar | `aec89b82a` | STRIPE-TEST |
| Lo mismo con el checkout embebido | reservado; segunda compradora 409; pagado → 1 alta, 1 recibo, 1 plaza | `aec89b82a` | STRIPE-TEST |
| Mix 4, alta el 18/01/2027 | 31,16 € cobrados (14 de 31 días), suscripción ACTIVA hasta el 31/01, tarjeta guardada, créditos 2+2 | `555b2a9a3` | STRIPE-TEST |
| Mix 4, día 1 (renovación automática, variante A) | recibo de 69,00 € cobrado fuera de sesión con la tarjeta guardada, suscripción hasta el 28/02; repetir los dos cron no genera recibos ni cobros nuevos | `555b2a9a3` | STRIPE-TEST |
| Mix 4, sin arrastre | en febrero entran 2 reservas por grupo y la 3.ª da `LIMITE_MENSUAL` | `555b2a9a3` | CALCULO sobre las reservas |

Límites de esa ejecución: la fecha se simuló solo en la app (la base y Stripe iban en fecha real); los cron se invocaron a mano contra `/api/inngest`, no por el programador de Inngest; el alta de Mix 4 se hizo sin tope de altas porque con la fecha adelantada Stripe rechaza el `expires_at` de la retención; el TPV no se probó.

## Repetición tras #3198 (21-dic-2026)

Todo con datos ficticios (un estudio de prueba, dos compradoras con correo `example.test`, la tarifa Mix 4 a 69 €), Stripe en modo test con una cuenta conectada de prueba y la tarjeta `4242…`. Ningún cobro real, ningún aviso a nadie, ni producción ni el estudio de Claudia.

**Qué código.** `0df1a1505` (`main` con #3198, #3204, #3205, #3207, #3208 y #3216). `origin/main` ese día iba 12 commits por delante; en las rutas de dinero (`app/api/stripe`, `checkout-embebido`, `renovar-plan`, `pos`, `suscripciones`, `lib/billing`, `lib/inngest`) solo añadía una migración (`asistencia_segura`: el no-show del sistema no se cobra), que no toca el alta ni la renovación.

**Qué montaje.** Base local con las 982 migraciones del repositorio (con los mismos arreglos que aplica el CI para poder crearla desde cero), `next dev`, servidor de desarrollo de Inngest, `stripe listen` hacia el webhook y clave `sk_test_`. La fecha simulada vale **solo dentro de la app**: la base y Stripe iban en fecha real (21-dic-2026).

| Paso | Resultado observado | Clase |
|---|---|---|
| Alta el 18/01/2027 (checkout embebido, compradora A con sesión) | El servidor calcula **31,16 €** («parte proporcional de enero: 14 de 31 días. El 1 de febrero, 69 €») y crea el cobro de 3.116 céntimos en la cuenta de prueba, preparado para volver a cobrar. Pagado con 4242: recibo de 31,16 € COBRADO con su PaymentIntent, cuota ACTIVA del 18/01 al 31/01, tarjeta visa 4242 guardada | STRIPE-TEST |
| Los cuatro créditos | Compradora B, recién pagada y sin reservas: entran 2 de Reformer y 2 de Yoga; la tercera de cada bolsa da `LIMITE_MENSUAL`. Compradora A, con 1+1 reservas: quedan 1+1 en enero | CALCULO sobre las reservas |
| Día 1 (01/02/2027): eventos `renovaciones/studio.sweep` y `dunning/studio.sweep` con la fecha simulada | Se crea el recibo de renovación de **69,00 €** (vence el 31/01) y se cobra solo el 01/02 con la tarjeta guardada: PaymentIntent de 6.900 céntimos `succeeded` en la cuenta de prueba (modo no real); la cuota llega al 28/02. Repetir los dos eventos otras dos veces no crea nada: 2 recibos y 2 PaymentIntents en total | STRIPE-TEST |
| Sin arrastre | En febrero entran 2 de Reformer y 2 de Yoga y la tercera de cada una se rechaza (`LIMITE_MENSUAL`): lo que sobró en enero no suma (4 créditos, no 6) | CALCULO sobre las reservas |
| (a) importe manipulado | Campos de importe en la petición (`importe`, `precio`, `total`, `amount`, `importeCentimos`, `cuotaProrrateada`): se ignoran, el servidor crea igualmente el cobro de 31,16 €. Aquí **no hay 409**: este endpoint no tiene entrada de importe. El `ALTA_CAMBIADA` de #3198 es de `/api/suscripciones/asignar` (alta desde el panel) y **no se ha ejercitado** con Stripe: sigue solo en CI | STRIPE-TEST (ignorado) · NO (409) |
| (b) segunda alta con cuota viva | 409 `cuota-ya-activa`; sin recibo ni suscripción nuevos | Servidor, sin cobro |
| (c) cuota cancelada con el periodo ya pagado | 409 `periodo_ya_cobrado`; sin recibo ni cobro nuevo. La cancelación se puso directamente en la base, no por pantalla | Servidor, sin cobro |

**Incidencia del montaje.** La primera entrega de los webhooks salió con 400: mi reloj simulado desplazaba también la hora con la que se comprueba la firma de Stripe. Corregí el montaje y reenvié el evento con `stripe events resend` (200, y el recibo se marcó). Las entregas siguientes llegaron bien a la primera. No es un fallo del producto.

**No se repitió**, y por tanto no se da por probado tras #3198: el checkout alojado (`/api/stripe/checkout`), `renovar-plan` y `pos/venta`; las tarjetas que rechazan o piden 3D Secure; el alta con tope de plazas con fecha simulada (Stripe rechaza el `expires_at` de la retención); reservar y cancelar por pantalla (las reservas se hicieron con la función `reservar_plaza`, la misma que usa la app); el programador real de Inngest (los eventos se lanzaron a mano); el TPV; Stripe real.
