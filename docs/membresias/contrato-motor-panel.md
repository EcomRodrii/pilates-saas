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
| A4 | Pausa: el cobro de un recibo antiguo no deshace la pausa | **Corregido**: cuotas MENSUAL en el PR 1 (ver §6) y bonos en la migr `20261222210000` | Antes: ACTIVA incondicional en `renovacion-server.ts` (V). En bonos lo hacía `renovar_bono_idempotente` (V, migr `20261002133851`); hasta aplicar la migración, producción sigue igual |
| A14 | Entrega de una renovación ya cobrada que no pudo decidirse | **Corregido en el PR 1** | Antes: un recibo COBRADO no volvía a pasar por la entrega (`confirmarCobro` responde `ya_estaba`, `lib/billing/confirmar-cobro.ts`), y un error de lectura se guardaba como «sin entrega» para siempre. La extensión mensual y su snapshot no iban en la misma transacción: una respuesta perdida permitía sumar dos periodos |
| A5 | Pausa: no seguir generando o reintentando recibos de la cuota | **Incompleto** | Crear una pausa no anula los recibos de renovación pendientes; el dunning los reintenta cada día sin cobrar (`SUSCRIPCION_PAUSADA`, V) |
| A6 | Devolución SEPA tardía retira el periodo | **Incompleto** | Revierte los créditos pero no la extensión de `fecha_fin` (V, `dunning-server.ts`) |
| A7 | Una obligación por periodo | **Incompleto** | El id del recibo lleva el mes de hoy, no el del periodo; con un recibo FALLIDO y la cuota aún ACTIVA podría nacer otro para el mismo periodo (D) |
| A8 | Webhook retrasado, duplicado o fuera de orden | **Existe** | Reclamación por `event.id` + compare-and-set por estado + conciliador cada 5 min (V). Hueco: la reclamación caduca en 120 s (D) |
| A9 | Libro transaccional auditable | **Incompleto** | `movimientos_derecho` existe, es solo de inserción y lo escriben triggers (V). P: 5 bonos activos con saldo y **sin ningún movimiento** (y 2 con saldo 0), así que el libro aún no puede ser la autoridad del saldo. No tiene los estados comprometido / retenido / pendiente de activación |
| A10 | Bolsas por grupo (Mix 4), sin arrastre, cupo de altas, retención en el checkout | **Existe** | CI en `docs/pruebas/room58-matriz-cierre-operativo.md`; Stripe test del 18-dic, **antes** de #3198 |
| A11 | Recuperaciones limitadas o no recuperables de nuevo | **Incompleto** | `recuperaciones` + `anular_recuperacion` (V). No hay regla tipo Alazet («máx. 2, una recuperación no genera otra») configurable por tarifa: NC |
| A12 | Catálogo versionado (cambios que no reescriben contratos) | **Ausente** | El contrato lee el plan vivo (`suscripciones.plan_id` → `planes_tarifa`): cambiar el precio o el reparto afecta a las cuotas vivas (D; falta prueba) |
| A13 | Saldo no negativo por carrera | **Existe** | P: 0 saldos negativos. Consumo con `for update` y candado por reserva (V) |

## 4. Contrato de interfaz para el panel (v1 acordada)

El panel **no** recalcula precios, elegibilidad ni saldo. Consume tres operaciones del servidor, idempotentes y con motivos de rechazo estables.

1. **`simular(accion, studio, …)`**: es la `simular_alta` original, ampliada con `accion ∈ {alta, cambio, pausa, baja, reactivar}`. **No escribe nada.**
   - Entrada: `socio` y `plan` (alta); `suscripcion` (resto); `plan` y `cuando ∈ {ahora, al_renovar}` (cambio); `desde` y `hasta` (pausa); `desde` (baja).
   - Salida común:
     - `importe_ahora` y su desglose (prorrata, matrícula, descuento);
     - `ultimo_cargo` y `proximo_cargo`, cada uno con `{fecha, importe}` o null;
     - `ultimo_acceso`: último día con derecho;
     - `ancla`: día de cobro tras la acción;
     - `saldo {antes, despues}`, el del contrato y nunca sumado desde el libro;
     - `reservas {compatibles[], incompatibles[{id, motivo}]}`;
     - `motivos[]`: vacío = se puede confirmar;
     - `version_contrato`.
   - Reutiliza lo que ya existe: `baja_preaviso_evaluar` (baja), la consulta previa de `reactivar_suscripcion` (reactivar), `registrar_venta_pos(p_solo_calcular)` (Caja) y el cálculo del alta de #3198. Para pausa y cambio hace falta una evaluación nueva (lado motor).
   - Confirmar: la acción recibe lo simulado (`importe_esperado` y fechas). Si el servidor ya calcula otra cosa, devuelve 409. `ALTA_CAMBIADA` se conserva para el alta; para las demás acciones se añade `SIMULACION_CAMBIADA` (nuevo, sin renombrar nada).
2. **`estado_membresia(studio, socio)`**: como la v1 del motor, con una regla añadida:
   - `saldo_vigente` (`sesiones_restantes`, bolsas por grupo) e `historial {registrado, completo, cuadra, desde}` van **separados**;
   - el saldo nunca se deriva del libro mientras haya bonos sin conciliar (A9, PR 5);
   - «sin movimientos» no significa cero.
3. **`evaluar_reserva`** (ya existe): `ok` o motivo, más `acciones` por código.

Motivos: el servidor devuelve **códigos estables con sus datos**. El texto, el motivo legible y la solución los pone el panel, dueño de los textos según el §1. Se conservan los existentes (`CUOTA_YA_ACTIVA`, `CUOTA_EN_CURSO`, `CUOTA_DUPLICADA`, `ALTA_CAMBIADA`, `SIN_CUPO_FIJO`, `LIMITE_MENSUAL`, `SUSCRIPCION_PAUSADA`, `YA_EN_PAUSA`, `SIN_MEMBRESIA`) y se añade `SIMULACION_CAMBIADA`.

Lectura del historial: `POST /api/membresias/movimientos` (panel, PR #3232) solo pagina el historial registrado con `leerMovimientosBono` (sesión de equipo + `puede_ver_finanzas`). No es fuente de saldo. Cuando exista `estado_membresia`, el panel toma de ahí los indicadores `historial.*`.

Versionado: cada respuesta lleva `version_contrato`. Un cambio incompatible sube la versión y convive con la anterior durante un despliegue.

Fuera de la v1 (sin motor hoy, pendientes de decisión de producto): tope diario, bono compartido, franja por tarifa, estados `comprometido`/`retenido` del saldo (A9) y catálogo versionado (A12).

Acordado el 21-dic-2026: el panel (#3204 / #3232) lo propuso en #3231 con el visto bueno de Marcos, y acepta §1–§3, §5 y §6 tal cual. Sustituye la propuesta v1 del motor; `/api/membresias/simular` no se crea.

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
| 1 | A4 + A14: cobrar una renovación no deshace una pausa; la extensión mensual va en una transacción por recibo (`extender_cuota_por_recibo`); un error de la base deja la entrega **pendiente** (`recibos.entrega_pendiente_desde`) y el conciliador horario la repara sin duplicar periodo ni créditos | **Sí (aditiva)**: `20261221150000` | #3231, con revisión financiera independiente. Despliegue y reversión en §7 |
| 2 | A5: al pausar, los recibos de renovación pendientes dejan de reintentarse; al reanudar vuelven | Sí (aditiva) | Siguiente |
| 3 | A2 + A3: enlace de pago para SCA y deudas sin método, sin cancelar por `requires_action` | No | Requiere Stripe Sandbox |
| 4 | A6: devolución SEPA tardía retira el periodo extendido | No | Requiere Stripe Sandbox |
| 5 | A9: conciliar el libro (apertura de los saldos sin movimientos) + índice único por reserva | Sí | Requiere autorización |
| 6 | `simular` / `estado_membresia` v1 (§4 acordado) | Por decidir | §4 acordado el 21-dic-2026 |

## 7. PR 1 (#3231) · despliegue y reversión

La migración `20261221150000_renovacion_mensual_por_recibo.sql` solo añade: la columna
`recibos.entrega_pendiente_desde` (NULL), un índice parcial y la función
`extender_cuota_por_recibo` (solo `service_role`). No modifica ninguna función ni columna existente,
y el código antiguo no la lee.

**Ensayo en base aislada (CI, Supabase desechable, datos ficticios):**
- job «RLS — base de datos real»: aplica todas las migraciones desde cero, y esta va la última, igual
  que en producción, porque es la última por nombre;
- `supabase/tests/entregas-pendientes-renovacion.test.ts`: recibo cobrado con la entrega pendiente →
  el conciliador lo entrega una vez (dos pasadas seguidas, dos a la vez, respuesta perdida) y los
  créditos salen una vez;
- `supabase/tests/renovacion-mensual-por-recibo-reversion.test.ts`: ida → reversión → ida otra vez,
  en una transacción que se deshace, y la reversión de la columna se niega si queda alguna pendiente.

**Orden de despliegue (solo con autorización expresa de Marcos):**
1. Comprobar por nombre en `supabase_migrations.schema_migrations` que la migración no está aplicada.
2. Aplicar **solo** este fichero (`apply_migration`) y verificar por nombre y por permisos: la
   función existe, `anon` y `authenticated` no la ejecutan, y `authenticated` no escribe la columna.
   La migración se verifica a sí misma al final y falla entera si algo no cuadra.
3. Después, y solo entonces, fusionar y desplegar el código. **Al revés no:** con el código nuevo y
   sin la función, cada renovación mensual cobrada quedaría pendiente; y sin la columna, ni siquiera
   marcada (solo un aviso en Sentry).
4. Alinear el nombre del fichero con la versión que selle el registro, según la convención del repo.
5. En las primeras horas: Sentry con `tipo: entrega-pendiente` a cero, y
   `select count(*) from recibos where entrega_pendiente_desde is not null` a cero tras cada pasada
   del conciliador.

**Reversión:**
1. Revertir **primero** el código (redeploy del SHA anterior).
2. Listar las entregas pendientes (consulta en `supabase/verificacion/renovacion-mensual-por-recibo/revertir.sql`).
   El código antiguo no las recoge: cada una es un cobro sin periodo entregado y se resuelve a mano.
   Antes de cada arreglo manual, volver a leer `entrega_tipo` del recibo y `fecha_fin` de la cuota: con el
   código antiguo, una reparación del webhook puede entregarla a la vez.
3. `revertir.sql`: quita la función. La columna y el índice se conservan, porque son inertes.
4. Opcional: `revertir-columna.sql` borra la columna y el índice, y se niega si queda alguna pendiente.

La reversión manual deja la fila `20261221150000` en `supabase_migrations.schema_migrations`.
Si se revierte de forma definitiva, se hace con una migración nueva que quite la función, para que
el control de deriva entre el repo y producción no la señale.

**Para el panel:** una entrega pendiente devuelve `renovacionPendiente`, **no** `renovacionFallida`.
No debe mostrarse «renuévalo a mano»: hacerlo además de la reparación del conciliador entregaría dos
veces. El texto (p. ej. «se completará sola en la próxima conciliación automática»; sin plazo, porque la programación del conciliador en producción no está verificada) lo pone el panel (§1).
`marcar-cobrado` reenvía el campo y el panel lo muestra (`MENSAJE_COBRADO_RENOVACION_PENDIENTE`, también en lote).

**Renovar a mano con la entrega pendiente (M1, revisión final):** cerrado en la base. El trigger
`trg_suscripciones_entrega_pendiente` (misma migración) rechaza con `ENTREGA_RENOVACION_PENDIENTE` que el navegador
cambie `fecha_fin` mientras la cuota tenga un recibo con la marca. Sin él, el conciliador extendería después sobre la
fecha ya extendida: dos periodos por un cobro. El servidor no pasa por el trigger. El panel lo traduce en `lib/errores.ts`. Probado en
`validacion-3231-pausa-entrega-pendiente.test.ts`.

**Baja programada:** cobrar una renovación ya emitida pone `baja_al_vencer = false`. Es lo mismo que hacía el
código anterior (`main`): #3231 no lo cambia.

**Reactivar cuotas canceladas o caducadas:** #3231 no cambia la regla. Es una decisión pendiente, documentada aparte en `decision-reactivar-cuotas-canceladas.md`.

No se pierde ningún dato: la función no guarda nada propio, y lo que escribe (`fecha_fin`, el
snapshot) son las mismas columnas que ya escribía el código antiguo.

