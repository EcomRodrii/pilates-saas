# Membresías · contrato entre el motor (#3198) y el panel (#3204)

Estado a 21-dic-2026. Base: `main` en `3cf148b85`. Esto es una propuesta de contrato para acordar
**antes** de conectar los dos cambios. Leyenda de evidencia: **V** = visto en el código de `main`;
**P** = consulta de solo lectura a producción, en agregados y sin datos personales; **NC** = no
comprobado todavía; **D** = deducido.

## 1. Reparto de responsabilidades

| Responsabilidad | Dueño | Dónde vive hoy | Regla |
|---|---|---|---|
| Precio, prorrata e importe del alta | Motor | `asignar_plan_completo`, `tarifa_altas_reservar`, checkout servidor (#3198) | El panel muestra lo que el servidor calcula; nunca lo recalcula. Un importe distinto da 409 `ALTA_CAMBIADA` |
| Elegibilidad («¿puede reservar esta clase?») | Motor | `evaluar_reserva` (SQL), `reservar_plaza` | El panel pregunta y pinta el motivo; no decide |
| Saldo (sesiones, bolsas por grupo, recuperaciones) | Motor | `suscripciones.sesiones_restantes`, `saldo_cuota_reparto`, `recuperaciones`, libro `movimientos_derecho` | El panel lee; los ajustes pasan por una RPC con motivo |
| Ciclo de cobro (crear, cobrar, reintentar, conciliar) | Motor | Inngest `renovaciones` 08:00, `dunning` 08:30, `conciliar-cobros`; webhook `/api/stripe/webhook` | Una sola autoridad por obligación (ver §2) |
| Estado contractual (activa, pausada, baja programada, cancelada) | Motor | `suscripciones.estado`, `pausas_membresia`, `baja_al_vencer` | El panel lanza acciones; el motor valida y escribe |
| Catálogo (tarifas, condiciones, reparto, cupos) | Panel (edición) + Motor (validación) | `planes_tarifa`, `plan_tipos_clase`, `reparto_sesiones`, `tarifa_altas_*` | Cambiar el catálogo **no** reescribe contratos ni saldos existentes (§4) |
| Textos, flujos, pantallas y benchmark de producto | Panel (#3204) | `components/…`, ficha y sección Membresías | Sin lógica de dinero ni de saldo en el componente |

## 2. Autoridad por vía (cobro y derecho)

| Vía | Quién crea la obligación | Quién cobra | Quién marca COBRADO | Cuándo nace el derecho | Idempotencia | Evidencia |
|---|---|---|---|---|---|---|
| Alta en la ficha | `asignar_plan_completo` | nadie de forma automática (cobro a mano, Caja o enlace) | quien cobre | **en el alta**, con el recibo PENDIENTE | candado de clienta + `DUPLICADO` | V |
| Checkout online (alojado y embebido) | `tarifa_altas_reservar` (retiene la plaza) | Stripe, cargo directo en la cuenta conectada | webhook o conciliador → `confirmarCobro` | al confirmar el cobro (`entregarPlanComprado`) | sesión única por recibo, clave del intento, `event.id` | V (#3198) |
| Caja / TPV | `app/api/pos/venta` | la propia venta | la venta | en la venta | candado de clienta, `CUOTA_YA_ACTIVA` | V parcial |
| Renovación mensual | Inngest `renovaciones` 08:00 (recibo propio) | `dunning` 08:30, off-session en la cuenta conectada | síncrono si `succeeded`; SEPA por webhook o backstop | **solo al quedar COBRADO** (`aplicarRenovacionServidor`) | `rec-renov-{sus}-{mes}` + un solo PENDIENTE/EN_CURSO por cuota | V |
| Stripe Subscriptions de clientas | **ninguna** | — | — | — | — | P: 0 cuotas con `stripe_subscription_id` |
| Pausa | `crear_pausa_membresia` / pg_cron `pausas-membresia` (cada hora) | `dunning` (recibos `rec-mant-…`) | igual | la cuota pasa a PAUSADA; al reanudar se suman los días | `rec-mant-{pausa}-{fecha}` + `on conflict` | V |
| Devoluciones y disputas | `app/api/reembolsos`, `pos/devolucion`, webhook | — | — | NC: falta comprobar que retiren el periodo o el saldo | NC | NC |

**Conclusión:** hoy hay **una sola autoridad de renovación**: la app, con recibo propio y cobro
off-session. No hay dos crons ni Stripe renovando la misma cuota (V + P). El riesgo no está ahí,
sino en el **acceso sin cobro** (§3, fila A1) y en los caminos de recuperación del cobro.

## 3. Matriz existe / incompleto / ausente (motor)

| # | Capacidad | Estado | Evidencia y hueco |
|---|---|---|---|
| A1 | Separar estado financiero, acceso contractual y derecho de reserva | **Incompleto** | El alta en la ficha concede la cuota ACTIVA con el recibo PENDIENTE (V). P: 158 cuotas ACTIVA con el recibo vencido sin cobrar. El acceso lo decide la política configurable `socio_tiene_impago` (migr `20260905151515`; PENDIENTE no cuenta como impago, a propósito). No es un fallo, pero no existe un estado «pendiente de activación» |
| A2 | Recuperar el cobro con SCA/3DS | **Ausente** | `requires_action` cuenta como fallo y gasta reintento; al agotarlos se cancela la cuota y se sueltan las fijas (V, `lib/billing/stripe-cobros.ts`, `dunning-server.ts`). No hay enlace para autenticar |
| A3 | Cobrar deudas sin método guardado | **Incompleto** | Las renovaciones sin tarjeta ni SEPA nacen con `proximo_reintento = null` y nadie las cobra salvo a mano (V). P: 333 recibos MENSUAL PENDIENTE, ninguno con PaymentIntent |
| A4 | Pausa: el cobro de un recibo antiguo no deshace la pausa | **Corregido en el PR 1** (ver §6) | Antes: ACTIVA incondicional en `renovacion-server.ts` (V) |
| A5 | Pausa: no seguir generando o reintentando recibos de la cuota | **Incompleto** | Crear una pausa no anula los recibos de renovación pendientes; el dunning los reintenta cada día sin cobrar (`SUSCRIPCION_PAUSADA`, V) |
| A6 | Devolución SEPA tardía retira el periodo | **Incompleto** | Revierte los créditos pero no la extensión de `fecha_fin` (V, `dunning-server.ts`) |
| A7 | Una obligación por periodo | **Incompleto** | El id del recibo lleva el mes de hoy, no el del periodo; con un recibo FALLIDO y la cuota aún ACTIVA podría nacer otro para el mismo periodo (D) |
| A8 | Webhook retrasado, duplicado o fuera de orden | **Existe** | Reclamación por `event.id` + compare-and-set por estado + conciliador cada 5 min (V). Hueco: la reclamación caduca en 120 s (D) |
| A9 | Libro transaccional auditable | **Incompleto** | `movimientos_derecho` existe, es solo de inserción y lo escriben triggers (V). P: 5 bonos activos con saldo y **sin ningún movimiento** (y 2 con saldo 0), así que el libro aún no puede ser la autoridad del saldo. No tiene los estados comprometido / retenido / pendiente de activación |
| A10 | Bolsas por grupo (Mix 4), sin arrastre, cupo de altas, retención en el checkout | **Existe** | CI en `docs/pruebas/room58-matriz-cierre-operativo.md`; Stripe test del 18-dic, **antes** de #3198 |
| A11 | Recuperaciones limitadas o no recuperables de nuevo | **Incompleto** | `recuperaciones` + `anular_recuperacion` (V). No hay regla tipo Alazet («máx. 2, una recuperación no genera otra») configurable por tarifa: NC |
| A12 | Catálogo versionado (cambios que no reescriben contratos) | **Ausente** | El contrato lee el plan vivo (`suscripciones.plan_id` → `planes_tarifa`): cambiar el precio o el reparto afecta a las cuotas vivas (D; falta prueba) |
| A13 | Saldo no negativo por carrera | **Existe** | P: 0 saldos negativos. Consumo con `for update` y candado por reserva (V) |

## 4. Contrato de interfaz para el panel (propuesta v1)

El panel **no** recalcula precios, elegibilidad ni saldo. Consume tres operaciones del servidor,
todas idempotentes y con motivos de rechazo estables:

1. **`simular_alta(studio, socio, plan, fecha, opciones)`** → importe, desglose (prorrata, matrícula,
   descuento), primer periodo, próximo cobro, cupo, y `motivos[]` si no cabe. No escribe nada.
   Existe en parte: el servidor ya calcula y valida el importe (`ALTA_CAMBIADA`).
2. **`estado_membresia(studio, socio)`** → por contrato: estado contractual, periodo pagado, periodo
   en curso con su recibo y su estado financiero, bolsas (`disponible`, `consumido`, `recuperable`,
   `caducado`) por grupo, pausas, baja programada y acciones permitidas con su motivo si no.
3. **`evaluar_reserva`** (ya existe) → `ok` / motivo + `acciones` por código.

Motivos estables, compartidos con el panel (los que ya existen se conservan): `CUOTA_YA_ACTIVA`,
`CUOTA_EN_CURSO`, `CUOTA_DUPLICADA`, `ALTA_CAMBIADA`, `SIN_CUPO_FIJO`, `LIMITE_MENSUAL`,
`SUSCRIPCION_PAUSADA`, `YA_EN_PAUSA`, `SIN_MEMBRESIA`. Los nuevos se añaden; ninguno se renombra.

Versionado: cada respuesta lleva `version_contrato`. Un cambio incompatible sube la versión y
convive con la anterior durante un despliegue.

## 5. Bloqueos concretos

1. **Stripe Sandbox:** esta copia de trabajo no tiene `STRIPE_SECRET_KEY` de test ni los dos
   secretos de webhook (`node scripts/stripe-sandbox-check.mjs`: 3 fallos). Sin ellos no hay
   pruebas con Stripe. Hace falta que Marcos ponga una clave `sk_test_` y una cuenta conectada de
   prueba en `.env.local`; yo no puedo escribir ese fichero ni copio claves de otras carpetas.
2. **Benchmark:** lo lidera #3204. Desde el motor solo se convierten en pruebas las reglas
   documentadas (Momence, Glofox, bsport, TIMP, estudios reales); no se ha leído todavía.
3. **Producción:** cualquier migración (p. ej. reconciliar el libro, A9) necesita autorización expresa.

## 6. Plan de PR (pequeños y compatibles)

| PR | Qué | Migración | Estado |
|---|---|---|---|
| 1 | A4: cobrar una renovación no deshace una pausa (escritura condicionada al estado y al vencimiento leídos; si cambian, se recalcula; si no se estabiliza, queda sin decidir para que la siguiente confirmación lo reintente) | No | Este PR, con revisión financiera independiente |
| 2 | A5: al pausar, los recibos de renovación pendientes dejan de reintentarse; al reanudar vuelven | Sí (aditiva) | Siguiente |
| 3 | A2 + A3: enlace de pago para SCA y deudas sin método, sin cancelar por `requires_action` | No | Requiere Stripe Sandbox |
| 4 | A6: devolución SEPA tardía retira el periodo extendido | No | Requiere Stripe Sandbox |
| 5 | A9: conciliar el libro (apertura de los saldos sin movimientos) + índice único por reserva | Sí | Requiere autorización |
| 6 | `simular_alta` / `estado_membresia` v1 (§4) | No | Tras acordar §4 con #3204 |
