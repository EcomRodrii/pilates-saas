<!-- content-sha256: 7ed04014cbeb682175f46df312bd962ba4b382af9ef60181c4f53239cfb4d795; original lines: 756-1056 -->
## Reglas de reserva/cancelación por tipo de clase — Fase 1

Cada `tipo_clase` puede sobrescribir 4 reglas que antes eran solo del estudio:
exigir plan/bono activo, antelación mínima para reservar, antelación máxima
para reservar, permitir lista de espera. Mismo patrón que
`tipos_clase.ventana_cancelacion_horas` (migr `0116`): columna nullable en
`tipos_clase`, `NULL` = hereda el default del estudio. Fuente de verdad de la
resolución: `heredaOverride()` en `lib/booking-logic.ts`, aplicada en
`crearReservaPublica` (`lib/db/supabase-data-admin.ts`) y en la RPC
`reservar_plaza` (migr `20260730152516`, parámetro `p_permite_lista_espera`).

Esto es la **Fase 1** de un pedido más grande (13 reglas). Quedan fuera a
propósito, confirmado con el usuario — no "completar" por iniciativa propia:
- **Fase 2** (lógica/estado nuevo, sin tocar dinero): mínimo de asistentes
  para confirmar la clase, aprobación manual de reserva, plazo para aceptar
  una plaza de lista de espera (hoy la promoción es automática e instantánea).
- **Fase 3** (dinero real, tarjeta guardada): penalización económica por
  cancelación tardía o no-show. Necesita diseño propio con `tentare-stripe` —
  no es una extensión trivial del patrón de Fase 1.
- **Sin plantillas reutilizables**: cada tipo de clase edita sus reglas
  directamente, igual que ya funcionaba con la ventana de cancelación. No hay
  ningún patrón de "plantilla asignable a varios tipos de clase" en el repo;
  si se quiere, es una entidad nueva de verdad, no un campo más.

### Fase 2a — aprobación manual de reserva (completa, 2026-07-30)

Primera de las tres piezas de Fase 2, la más autocontenida. Mismo patrón
"hereda": `studios.requiere_aprobacion` (default `false`) +
`tipos_clase.requiere_aprobacion` (nullable), migr `20260730192445`. Una
reserva con esta regla activa entra en estado nuevo `PENDIENTE_APROBACION`
(ampliado el CHECK de `reservas.estado`) **sin ocupar aforo ni consumir
bono** — mismo criterio que ya usaba `LISTA_ESPERA`. Al aprobar, la RPC
`resolver_reserva_pendiente` (migr `20260730192445`, endurecida en
`20260730192616`/`20260730192657` — ver nota de grants abajo) vuelve a
comprobar el aforo en ese momento con lock (`FOR UPDATE`, mismo patrón que
`reservar_plaza`) y decide `CONFIRMADA` o `LISTA_ESPERA` ahí, no antes.

**Regla de negocio, no de reloj**: ninguna reserva puede aprobarse después de
que su clase haya empezado — la guardia vive DENTRO de la RPC (si
`sesiones.inicio <= now()`, fuerza `CANCELADA` pase lo que pase con
`p_aprobar`), no en el cron. El cron `app/api/cron/reservas-pendientes`
(pg_cron, `*/10`, sin fan-out por estudio — es una query global; corregido en
la auditoría del 2026-09-16: este texto decía `lib/inngest/reservas-pendientes.ts`
cada 5 min; ese fichero existió y se retiró al pasar a pg_cron (#934), y la
cadencia real la fija `lib/inngest/crons-cadencia.test.ts`) solo hace el
aviso proactivo a la socia vía `expirarReservaPendiente()`; si el cron se
retrasara o no corriera un tick, la regla de negocio seguiría siendo
correcta, solo el aviso llegaría tarde. Corría cada minuto; se bajó a 5 min
(#758) y hoy es `*/10`, porque eran ~87.600 invocaciones de Vercel al mes (el
70 % de las de todos los crons juntos) para una tabla en la que casi siempre
no hay nada que expirar — decisión de producto explícita del fundador, el
precio es que el aviso puede tardar hasta 9 minutos más.

**Cero eventos de notificación nuevos salvo uno** (petición explícita del
usuario: reusar antes que crear estado/evento nuevo). `RESERVA_APROBADA` y
`LISTA_ESPERA` tras aprobar reusan `emitirReserva()` tal cual. El rechazo
manual y la expiración automática son el MISMO evento
(`emitirReservaCancelada()`) con un `motivo: 'rechazada' | 'expirada'` que
solo cambia el texto del mensaje — no hay `RESERVA_EXPIRADA_SIN_APROBAR`. El
único evento nuevo es `RESERVA_PENDIENTE_APROBACION` (avisa a
mostrador/PROPIETARIO/MANAGER/RECEPCION, no a la socia).

Autorización: `puedeGestionarCalendario()` (`lib/permisos-reglas.ts`) vive en
la API route (`app/api/reservas/resolver-pendiente/route.ts`), NO en la RPC
— porque la RPC se llama vía `getSupabaseAdmin()` (service-role), donde
`auth.uid()` es `NULL` y cualquier guardia basada en `auth.uid()` dentro de
la RPC quedaría bypaseada en silencio. Mismo criterio que ya usa
`crearReservaPublica`.

⚠️ **Gotcha de grants ya pisado una vez, que puede volver a pasar**: al hacer
`CREATE OR REPLACE FUNCTION` con una firma NUEVA (`reservar_plaza` pasó de
5 a 6 argumentos), Postgres crea un objeto función distinto con el grant por
defecto `EXECUTE ON FUNCTION ... TO PUBLIC` — **no hereda** el `REVOKE` que
tenía la firma anterior. `REVOKE ... FROM anon` NO basta (anon hereda de
`PUBLIC`, no tiene el privilegio directo); hace falta `REVOKE ... FROM
PUBLIC` + `GRANT ... TO authenticated, service_role, postgres` explícito.
Verificar siempre con `has_function_privilege('anon', '<función>'::regproc,
'EXECUTE')` tras cambiar la firma de cualquier RPC ya endurecida.

### Fase 2b — plazo para aceptar una plaza de lista de espera (completa)

Segunda pieza de Fase 2. Antes, `cancelar_reserva_plaza` promocionaba
**instantáneamente** a la primera de `LISTA_ESPERA` cuando se liberaba un
hueco. Con esta regla activa (`studios.lista_espera_plazo_aceptacion_minutos`
default `0` + `tipos_clase.lista_espera_plazo_aceptacion_minutos` nullable =
hereda, migr `20260731130000`), en vez de confirmar directo le abre una
**oferta** con plazo (metadata `reservas.oferta_expira_en`, sin estado nuevo
— mismo principio que `0059_confirmacion_riesgo_planton`: la reserva sigue en
`LISTA_ESPERA`). Si no la acepta a tiempo, **pierde el sitio entero**
(`CANCELADA`, decisión de producto — no se reordena "al final de la cola") y
se ofrece a la siguiente.

⚠️ **El override se resuelve en SQL directo, no con `heredaOverride()` en
TS** — a diferencia de Fase 1/2a. Motivo de entonces: `cancelar_reserva_plaza`
era ejecutable por `authenticated` desde el navegador (`dbCancelarReservaPlaza`).
**Ya no lo es** (corregido el 6-oct-2026, medido con `has_function_privilege`:
anon y authenticated `false`, solo service_role): el último llamador de
navegador se retiró en `20260902211300` (P-1, 21ª pasada) y hoy todos pasan por
`ejecutarCancelacionReserva` (`lib/db/supabase-data-admin.ts`, `admin.rpc`).
El plazo sigue en SQL porque se decide en la MISMA transacción que promociona
(`promocionar_siguiente_espera`), igual que `ventana_cancelacion_horas`.

**Orden de la cola (PR-13, 6-oct-2026)**: quien pagó la clase y se quedó sin
plaza (pago `COMPENSADA` con `pagos_clase.prioridad_espera_desde`) va la
PRIMERA; el resto, por `creado_en`. Lo aplican `renumerar_lista_espera` (la
que RE-numera la cola entera: `cancelar_reserva_plaza` y
`expirar_oferta_lista_espera` la llaman, ya no copian el UPDATE) y
`promocionar_siguiente_espera`, con el mismo `ORDER BY` (lo fija
`lib/reservas/cola-prioridad-contrato.test.ts`). ⚠️ Al ENTRAR en la cola,
`reservar_plaza` (vía `evaluar_reserva`) y `resolver_reserva_pendiente` ponen
«la última» (`count + 1`) sin renumerar: correcto para quien llega sin
prioridad, pero una pendiente aprobada con `creado_en` antiguo puede enseñar un
puesto que no es el del orden hasta la siguiente renumeración (de antes de
PR-13). Riesgo aceptado: la prioridad se anota después de entrar en la cola; si
en medio se libera plaza, sube la de delante.

Lógica de promoción extraída a un helper compartido
(`promocionar_siguiente_espera`, `SECURITY INVOKER`, nunca expuesto directo a
`authenticated`/`anon`) reutilizado por `cancelar_reserva_plaza` (al liberarse
un hueco) y por la nueva RPC `expirar_oferta_lista_espera` (al caducar una
oferta, para intentarlo con la siguiente) — mismo patrón de extracción que
`*_usa_helpers.sql` en el resto del repo. `aceptar_oferta_lista_espera`
consume el bono en TS al confirmar (no en la RPC), mismo criterio que
`resolver_reserva_pendiente`/Fase 2a.

**Regla de negocio, no de reloj** (mismo patrón que Fase 2a): el cron
`app/api/cron/lista-espera-ofertas-expirar` (pg_cron) corre cada 5 min — la
cadencia es correcta, el fichero ya no: `lib/inngest/lista-espera-ofertas.ts`
existió y se retiró al pasar a pg_cron (#930; corregido el 2026-09-16 y de
nuevo el 2026-10-07) — (no cada minuto como
Fase 2a — aquí no hay una regla de seguridad de "clase ya empezada" en juego,
solo UX de cuánto tarda en enterarse la siguiente persona de la cola).

⚠️ **Gotcha nuevo, distinto del de grants**: cuando una función PL/pgSQL usa
`RETURNS TABLE(...)`, Postgres expone esas columnas como VARIABLES dentro del
cuerpo — si luego se hace `SELECT <col> INTO ... FROM otra_función(...)` y esa
otra función devuelve una columna con el MISMO NOMBRE, o si el propio cuerpo
filtra `WHERE <col> = ...` sobre una tabla con una columna que coincide con
una de sus propias `RETURNS TABLE`, Postgres lo rechaza como ambiguo
(`42702: column reference "X" is ambiguous`) — pasó tres veces en esta fase
(`cancelar_reserva_plaza`/`expirar_oferta_lista_espera` llamando al helper, y
`aceptar_oferta_lista_espera` filtrando por `estado` teniendo `estado` como
columna de su propio `RETURNS TABLE`). Se detectó con la verificación en vivo
(`execute_sql` + `ROLLBACK`) antes de abrir PR — se arregla calificando SIEMPRE
con alias de tabla (`reservas AS r`, `r.estado`) cualquier columna que
coincida en nombre con una salida de `RETURNS TABLE`, migr
`20260731132000`.

### Fase 2c — mínimo de asistentes para confirmar la clase (completa)

Tercera y última pieza de "Fase 2". `studios.minimo_asistentes_por_clase`
(default `0` = sin mínimo) + `tipos_clase.minimo_asistentes_por_clase`
(nullable = hereda), migr `20260731140000`. Si a **2 horas fijas** del inicio
(no configurable) no hay suficientes reservas `CONFIRMADA`, la sesión se
cancela sola — **sin fase de aviso previo** (a diferencia de
`confirmacion-riesgo`, que sí tiene ASK + CORTE): coherente con que la regla
es opt-in, el estudio ya sabe lo que implica al activarla.

⚠️ **Única regla de "Fase 2" cuyo override se resuelve con `heredaOverride()`
en TS, no en SQL directo** — a diferencia de Fase 2b. Motivo: el chequeo
ocurre solo dentro del cron server-side (`app/api/cron/minimo-asistentes`
por pg_cron —no `lib/inngest/minimo-asistentes.ts`, que se retiró al pasar a
pg_cron (#934); corregido el 2026-09-16—, cada 15 min, sin fan-out — query global de sesiones en la próxima ventana de
2h, mismo patrón de doble filtro SQL+JS que `confirmacion-riesgo`), nunca en
una RPC invocable por `authenticated`, así que no aplica la restricción que
forzó SQL directo en `cancelar_reserva_plaza`.

⚠️ **Única cancelación de sesión completa que SÍ devuelve bono** — decisión de
producto explícita: `dbCancelarReservasPorSesiones` (cancelación manual de la
propietaria, cliente) sigue sin devolver, pero `cancelarSesionPorMinimoNoAlcanzado`
(`lib/db/supabase-data-admin.ts`, server-only) sí, porque aquí no es decisión
de la socia. Reutiliza `devolverBonoServidor`/`datosClaseParaEmail` ya
existentes; `CancelacionClaseEmail` ya soportaba `bonoDevuelto`, no hizo falta
plantilla nueva. Nueva columna `sesiones.cancelada_motivo` (NULL = manual,
`'minimo_no_alcanzado'` = automática) para distinguir en el histórico.

Sin RPC ni política RLS nueva — migración puramente aditiva, `get_advisors`
sin hallazgos nuevos. Verificado en vivo con `execute_sql`+`ROLLBACK` las
queries de cancelación (idempotencia del compare-and-set incluida); el
tramo de devolución de bono reutiliza lógica de `bono-logic.ts` ya testeada
aparte, no se pudo ejecutar end-to-end sin Supabase local (misma limitación
que las fases anteriores).

### Fase 3 — penalización económica por cancelación tardía/no-show (completa)

Última pieza de las 13 reglas de reserva/cancelación pedidas originalmente.
A diferencia de 1/2a/2b/2c, mueve **dinero real**: cargo a la tarjeta guardada
de la socia (`stripe.paymentIntents.create` vía `cobrarReciboOffSession`,
Connect direct-charge, la misma función que ya usan `charge-off-session` y el
cron de dunning — cero código nuevo en webhooks/disputas, todo heredado por
`metadata.origen`). `studios.penalizacion_importe_eur` (NULL/0 = desactivada)
+ `tipos_clase.penalizacion_importe_eur` (nullable = hereda), migr
`20260730225253`, más `studios.penalizacion_cobro_automatico` (default
`false` = espera aprobación manual de un rol con `puedeMoverDinero`, igual
que `charge-off-session` hoy) para que la propietaria elija automático o
manual — decisión de producto explícita, no un valor fijo.

Detección centralizada en BD, no en TS: cancelación tardía dentro de
`cancelar_reserva_plaza`, no-show vía trigger sobre `reservas` (cubre tanto
el barrido por lotes como el marcado manual del panel sin duplicar lógica —
mismo principio "la BD decide una vez" que el resto del repo). Tabla nueva
`penalizaciones` (no una columna en `reservas`): una detección encadena
`DETECTADA → OMITIDA_*/PENDIENTE_APROBACION → RECIBO_CREADO → COBRADA/FALLIDA`,
y ese historial de POR QUÉ no se cobró (sin tarjeta, sin consentimiento,
revertida) tiene que quedar auditable sin leer logs. RLS igual que
`recibos`/`suscripciones`: solo PROPIETARIO/RECEPCION.

Cron `lib/inngest/penalizaciones.ts` (**cada hora**, `0 * * * *` — este texto
decía «cada 10 min», corregido el 2026-09-16 contra el propio fichero y contra
`lib/inngest/crons-cadencia.test.ts`) crea el recibo y cobra
(automático) o lo deja `PENDIENTE_APROBACION` (manual, endpoint nuevo
`app/api/penalizaciones/aprobar/route.ts` + card `PenalizacionesPendientes`
en el dashboard — "una lista + un botón", no una pantalla nueva). Guard de
consentimiento: reutiliza el mecanismo YA EXISTENTE, no uno nuevo —
`AceptacionContrato.versionTexto` guarda el TEXTO LEGAL COMPLETO aceptado
(`textoLegalCompleto(studioConfig)`), no un número de versión, así que basta
comparar el texto guardado contra el texto actual: en cuanto se activa la
regla y se añade la cláusula (`lib/legal-textos.ts`), toda socia existente
deja de tener consentimiento vigente automáticamente (su texto guardado no la
incluye) sin construir un esquema de versiones paralelo.

⚠️ **El corte automático por riesgo de plantón NO debe penalizar, y
`p_socio_id IS NOT NULL` era la señal equivocada para excluirlo.** La primera
migración excluía ese caso (`confirmacion-riesgo.ts`, nadie pulsó "cancelar")
asumiendo que solo esa llamada pasaba `p_socio_id: null` — pero el panel de
staff (`dbCancelarReservaPlaza`) TAMBIÉN pasa `p_socio_id: null`, así que esa
condición habría desactivado la penalización en el caso más común de verdad
(cancelación desde mostrador). Encontrado con `execute_sql`+`ROLLBACK` antes
de abrir PR. Arreglado con un parámetro explícito nuevo,
`p_omitir_penalizacion boolean default false`, puesto a `true` solo por el
caller automático — corrección en una segunda migración
(`20260730225804`), con el consiguiente re-endurecimiento de grants (ver
gotcha de abajo, van dos veces en esta fase por el mismo motivo que Fase 2a/2b).

⚠️ **Gotcha de grants, tercera vez en el repo**: cambiar la firma de
`cancelar_reserva_plaza` (3→4 argumentos, dos veces en esta fase) crea de
nuevo una función con `EXECUTE` por defecto a `PUBLIC` — `REVOKE ... FROM
PUBLIC` + `GRANT` explícito + `has_function_privilege` en cada migración que
toque la firma, sin excepción.

**Descartado a propósito, no reabrir**: anclar la aprobación manual en
`automation_logs` (su CHECK `(rule_id IS NOT NULL) <> (automatizacion_id IS
NOT NULL)` exige una fila real de `automation_rules`/`automatizaciones`, y
`automatizaciones.accion` no tiene ningún valor de cobro — habría que
falsear el origen) o en el `Recomendacion`/Decision OS existente (`COBRAR_RECIBOS`
en `lib/decision/tipos.ts` está atado a `decisionSessionId`/`algorithmVersion`/
el motor de especialistas, no pensado para insertarse ad-hoc desde un cron
ajeno a esa pipeline). Se construyó un endpoint y una tabla dedicados en su
lugar.

⚠️ **Límite conocido, no resuelto por diseño**: si un no-show se marca por
error y se revierte (`OMITIDA_REVERTIDA`), y la misma reserva se vuelve a
marcar no-show genuinamente después, el trigger NO regenera la detección
(`ON CONFLICT (reserva_id, tipo) DO NOTHING` ve la fila ya existente y no
hace nada, sin importar su estado). Verificado en vivo con
`execute_sql`+`ROLLBACK`. Caso raro (revertir y volver a marcar la MISMA
reserva) — se documenta en vez de complicar el trigger con una máquina de
estados completa para un caso límite sin pedir explícitamente esa cobertura.

Ni `cancelarSesionPorMinimoNoAlcanzado` (Fase 2c) ni
`dbCancelarReservasPorSesiones` (cancelación manual de serie) llaman nunca a
`cancelar_reserva_plaza` — ambas hacen `UPDATE reservas` directo — así que
ninguna cancelación masiva de sesión iniciada por el estudio puede disparar
una penalización por construcción, sin necesitar ningún flag adicional ahí.

No probado end-to-end con un `paymentIntent` real (sin Stripe test mode
configurado en este entorno) — mismo tipo de limitación que fases
anteriores, pero aquí más seria por ser dinero real: recomendado probar el
primer cobro en un estudio de prueba antes de activar la regla para clientes
reales.

**Cobro automático: la penalización sigue a su recibo (2026-09-15).** En
automático los reintentos son del dunning, no del cron: un rechazo real (o sin
tarjeta) deja RECIBO_CREADO con el recibo armado, y un adeudo SEPA en
`processing` no se da por cobrado. La penalización la cierra `seguirAlRecibo`
(`lib/billing/penalizacion-aprobar-reglas.ts`) leyendo el ESTADO del recibo
(COBRADO → COBRADA, FALLIDO → FALLIDA), lo llame el dunning al terminar con el
recibo o el barrido horario del cron, que cubre también el webhook y Cobros.
⚠️ El dunning solo cobra un recibo `rec-penaliz-*` con la penalización en
RECIBO_CREADO o COBRADA (esta última, un SEPA que falló después), y el cron
saca del dunning el recibo de toda FALLIDA que escribe. ⚠️ Un recibo que ya está
FALLIDO **no se vuelve a cobrar solo**: la penalización queda FALLIDA (clave de
idempotencia nueva + la socia pagando desde el portal = dos cargos). El dueño
único de «recibo cobrado» (#1987) puede llamar a `seguirPenalizacionAlRecibo`
como un efecto más; no hay que copiar nada.

Con Fase 3 cerrada, las 13 reglas de reserva/cancelación pedidas
originalmente están **completas**.

### Tres decisiones que son de cada estudio (7-oct-2026, migr `20261007122300`)

Salieron de una auditoría y el fundador las dejó como **elección de la propietaria**, no como regla del código:
`studios.cancelacion_tardia_devuelve_recuperacion` (de serie **sí**: la recuperación que pagó una reserva vuelve aunque se
cancele tarde; apagado, la consume), `studios.lista_espera_reserva_plaza_ofrecida` (de serie **no**: una plaza ofrecida a
la lista de espera cuenta como libre para quien reserva ahora; encendido, cuenta como ocupada mientras corre su plazo y
quien llega entra en la espera) y `studios.reserva_pendiente_cuenta_para_tope` (de serie **no**: una reserva pendiente de
aprobar no gasta cupo de «reservas a la vez»; el tope por día sí cuenta todo lo no cancelado). Los tres valores de serie
son el comportamiento de antes: no se cambian por iniciativa propia, se ofrecen en Configuración (`reglas-reserva.ts`).
⚠️ Los dos primeros viven en SQL (`cancelar_reserva_plaza`, `evaluar_reserva`: la elegibilidad se decide ahí y en ningún
otro sitio) y el tercero en `contarReservasActivasFuturas`; ninguno por tipo de clase (no hay override).

<!-- verified-notes -->

- 2026-12-30 · Vigente al aplicar `20261230093200` · `lista_espera_reserva_plaza_ofrecida` decide solo sobre quien reserva DIRECTAMENTE.
  «Ofrecer plaza» y aprobar una reserva pendiente respetan siempre la oferta viva, con el ajuste o sin él; aprobar encima
  devuelve `PLAZA_OFRECIDA` y la reserva sigue pendiente. Evidencia: `supabase/tests/aprobar-a-mano-lista-de-espera.test.ts`.
- 2026-12-30 · Decisión del fundador · Vigente al aplicar `20261230093300` · Una reserva ya pagada que se aprueba con la clase llena
  espera delante de quien no ha pagado; entre pagadas, por hora de pago. Lo lee el orden de la cola (no se escribe en
  `pagos_clase`), sin el tope de 20 minutos de quien entra directamente en la espera (`MINUTOS_PRIORIDAD`). `resolver_reserva_pendiente` renumera al
  dejarla en la espera: su aviso de «la última» en «Orden de la cola» ya no aplica. Misma evidencia.
