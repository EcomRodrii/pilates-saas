# ROOM 58 · matriz de cierre operativo (única)

Estado a 21-dic-2026 sobre `main` en `0df1a1505` (#3198, #3204, #3205, #3207, #3208 y #3216 ya dentro). Sustituye a `room58-mix4-evidencia-apertura.md` y a `room58-mix4-stripe-test.md` (se conservan como detalle). Datos ficticios; sin cobros, sin tarifas publicadas, sin avisos a nadie.

**Leyenda de evidencia.** `CI` = test que corre en GitHub Actions contra Postgres real. `LOCAL` = lo ejecuté a mano en una base local desechable. `STRIPE-TEST` = cobro con Stripe en modo test (cuenta conectada de prueba). `NUEVO` = test añadido en esta revisión (#3208): pasó en la CI de la PR, job «RLS — base de datos real» sobre `93608f20e`, 726 pasan y 0 fallan (también en local). `LOCAL 21-dic` = los 9 ficheros de base de datos citados en estas filas, ejecutados a mano el 21-dic en una base local creada desde cero con todas las migraciones del repositorio: 105 pasan, 0 fallan. `NO` = no se puede asegurar o no existe.

Requisitos tomados del mensaje de ROOM 58 (apertura 18-ene-2027) y de la petición de cierre. **Dato confirmado por Claudia: Mix 4 es de reserva libre** (sin plaza fija); lo que se dice de plazas fijas vale para sus otras tarifas.

| # | Requisito | Evidencia | Qué NO demuestra |
|---|---|---|---|
| 1 | **Mix 4: dos bolsas independientes** (2 Reformer; 2 Yoga/Fuerza). Las de suelo no pagan Reformer | CI `rls-cuota-reparto-sesiones.test.ts:156` y `:166`, `:190` (la reserva queda ligada a su grupo) | — |
| 2 | **Primer ciclo (alta 18/01)**: 31,16 € hasta el 31/01, 69 € el 01/02, créditos 2+2 en el primer periodo, **sin arrastre** | CI `lib/cuotas/room58-aceptacion.test.ts:10` (importes), `rls-cuota-reparto-sesiones.test.ts:328`, `:338` (sin arrastre), `:350` (meses enteros); CI `ensayo-membresias-servidor.test.ts:107` (tras #3198 el importe lo fija el servidor, una fila y un recibo, manipulado no escribe). STRIPE-TEST 18-dic: 31,16 € y 69 € cobrados, 2+2 créditos, febrero sin arrastre (`555b2a9a3`). **STRIPE-TEST 21-dic** (guion `scripts/room58-mix4-verificar.sql`, dos pasadas) | **Repetido tras #3198 (21-dic, STRIPE-TEST):** alta del 18/01 con 31,16 € cobrados (servidor: 14 de 31 días), recibo con PaymentIntent, cuota del 18/01 al 31/01, tarjeta guardada; cuatro créditos (2+2) con la tercera de cada bolsa rechazada; febrero sin arrastre (4, no 6). Detalle en `room58-mix4-stripe-test.md`. Límites: fecha simulada solo en la app, reservas por `reservar_plaza` y no por pantalla; checkout **alojado**, `renovar-plan` y `pos/venta` no se repitieron |
| 3 | **Renovación automática** el día 1, sin duplicar | STRIPE-TEST 18-dic y **21-dic (tras #3198)**: el 01/02 se genera el recibo de 69,00 € y se cobra solo con la tarjeta guardada (PaymentIntent de 6.900 céntimos cobrado en modo test); repetir los dos eventos otras dos veces no crea recibos ni cobros nuevos (2 recibos, 2 PaymentIntents). CI `rls-cupo-altas-tarifa.test.ts:196` (renovar con cupo lleno no ocupa otra plaza ni se bloquea) | Programador real de Inngest (los eventos se lanzaron a mano); tarjetas que rechazan o piden 3D Secure; cobros en TPV; Stripe real |
| 4 | **Bajas con preaviso de 7 días**; fuera de plazo renueva una vez | CI `mensualidades-espera-capacidad-preaviso.test.ts:57` (7 días exactos), `:68` (febrero/bisiesto), `:81` (fuera de plazo renueva UNA vez, el reintento no mueve la baja), `:254` (renovación en otra fecha), `:272` (alta del 18/01: último cobro correcto) | La pantalla real y el texto que ve la alumna en producción; que la tarifa de Claudia tenga el preaviso activado (apagado de serie; **no he leído la configuración de producción**) |
| 5 | **Cancelación con crédito a su bolsa**: 8 h Reformer y Red Pilates, 2 h el resto | CI `rls-cuota-reparto-sesiones.test.ts:211` (a tiempo devuelve a su grupo), `:224` (tarde con la regla: sigue contando), `:235` (sin la regla vuelve). **NUEVO** Reformer (ventana 8 h, resto 2 h del estudio): a 5 h gasta, a 9 h devuelve; Yoga/Fuerza a 5 h devuelven y a 1 h gastan. **NUEVO** Red Pilates (8 h): a 5 h gasta, a 9 h devuelve, y el grupo de Yoga no se mezcla | La regla exige que **la tarifa tenga activada** «perder la clase al cancelar tarde» (apagada de serie): sin ella, siempre se devuelve. Que el estudio de Claudia tenga las ventanas y la regla configuradas no se ha comprobado |
| 6 | **Plazas fijas: tope por clase** (2 de 4 Reformer, 3 de 5 Red Pilates) | **NUEVO** `rls-plaza-fija-cupo.test.ts:137`: tope 2 y 3 por tipo; la siguiente se rechaza (`SIN_CUPO_FIJO`) por la aprobación automática y por escritura directa; un tipo sin tope no se toca. Antes solo había la prueba del umbral, no la del tope por tipo. Migración `plazas_fijas_tope_explicito` en producción | Que las plazas restantes queden libres para reservas libres de punta a punta (es la reserva normal; no hay test conjunto) |
| 7 | **Las fijas descuentan sesiones de la mensualidad, también en meses de 5 semanas** (tarifas con horario fijo) | CI `rls-cuota-plaza-fija-tope-mensual.test.ts:101` a `:161` (de serie se reserva la quinta semana; con el ajuste, solo las 4 primeras; sin duplicar al repasar). Para cuotas con máximo mensual simple | **No aplica a Mix 4**: es de reserva libre (confirmado por Claudia), así que no hay bloqueo. Dato técnico, no bloqueo: `rls-cuota-reparto-sesiones.test.ts` fija que una cuota repartida no cubre clase fija; si algún día se quisiera horario fijo en Mix 4, habría que decidirlo y construirlo |
| 8 | **Cupo de altas de una cuota**: pendientes consumen, renovar no bloquea, baja efectiva reabre | CI `rls-cupo-altas-tarifa.test.ts:101` (carrera por la última plaza), `:123` (pago pendiente aparta, abandonado libera), `:196` (renovar), `:211` (baja programada ocupa, efectiva libera), `:236` (cierre manual no reabre). CI `ensayo-membresias-servidor.test.ts:254` (tras #3198: cupo al límite, rechazo sin escrituras parciales). STRIPE-TEST 18-dic en cuenta conectada (#3132): caducada libera, segunda compradora 409, pago confirma, reenvío no duplica | TPV con Stripe; compra con Apple Pay/Bizum |
| 9 | **Lista de espera de cuotas, separada de la de clases** | CI `mensualidades-espera-capacidad-preaviso.test.ts:103`, `mensualidades-alta-espera-e2e.test.ts:78` (sin duplicados, un solo aviso, no reserva plaza; con #3184 también «0 reservas»), `mensualidades-aviso-espera-canal.test.ts`, e2e `cuota-capacidad-espera-panel.spec.ts` | **Envío real**: los avisos reales están apagados de serie (`CUOTA_ESPERA_AVISOS_REALES`) y no se ha enviado ninguno a nadie |
| 10 | **Capacidad compartida con plazas fijas y margen** | CI `mensualidades-capacidad-sintetica.test.ts:31` (Fuerza 4/8, Fusión 4 y Mix 4; margen configurable; plaza fija que se da de baja devuelve su plaza; carrera por la última), `:190`, `:265`; `mensualidades-espera-capacidad-preaviso.test.ts:154`; `mensualidades-cupo-checkout-abandonado.test.ts:88` a `:164` | Cuotas ordinarias sin reparto **no cuentan** en la capacidad (comportamiento fijado por `:190`) |
| 11 | **Elegibilidad Yoga por tarifa** | **COMPROBADO en base de datos (CI de #3208).** `rls-cuota-reparto-sesiones.test.ts`: una cuota de solo Reformer no reserva Yoga ni Fuerza; una de solo Yoga no reserva Reformer ni Fuerza; Mix 4 reserva Yoga y Fuerza (`:166`); Fusión 4 (2 Yoga + 2 Fuerza): agotado Yoga, otro Yoga no entra aunque sobren las de Fuerza | Que las tarifas **reales** de ROOM 58 estén montadas así: no consultado |
| 12 | **Elegibilidad Yoga por franja horaria** | **COMPROBADO lo que existe:** la hora no decide. Una tarifa de solo Yoga reserva Yoga de las 07 y de las 20 (UTC). Además, el modelo de tarifas (`plan_tipos_clase`, `reparto_sesiones`) no tiene columna de horario. **PROBADO 21-dic (LOCAL, datos ficticios):** con un tipo de clase por franja («Yoga mañana», «Yoga tarde») una tarifa de 12 solo mañana y otra de 8 solo tarde restringen bien (ver «Yoga por franja horaria») | **PENDIENTE DE DECISIÓN:** si Claudia quiere «esta tarifa solo a tales horas», no existe y habría que construirlo. No se ha hecho nada |

## Estado en producción (solo lectura del historial, sin escribir)

Aplicadas: `cuota_sesiones_por_actividad`, `saldo_cuota_reparto`, `cupo_altas_tarifa`, `plazas_fijas_tope_explicito`, `mensualidades_espera_capacidad_preaviso`, `baja_preaviso_ultimo_cobro_por_recibo`, `cambiar_cuota_al_renovar`, `membresias_altas_y_bajas_en_servidor`, `anonimizar_socio_reservas_de_alta`. Que el **código** correspondiente esté desplegado y publicado no lo he comprobado.

## Cupo compartido, lista de espera y elegibilidad: probado, inexistente y no verificable

| Tema | Probado (con qué) | No existe | No se puede verificar |
|---|---|---|---|
| **Capacidad compartida** (fila 10) | CI + LOCAL 21-dic con calendarios sintéticos: Fuerza 4/8, Fusión 4 y Mix 4, plazas fijas y margen, carrera por la última plaza | Las cuotas ordinarias **sin reparto** no cuentan en la capacidad (comportamiento fijado a propósito por `mensualidades-capacidad-sintetica.test.ts:190`) | El calendario, los aforos y el margen **reales** de ROOM 58: no consultados |
| **Lista de espera de cuotas** (fila 9) | CI + LOCAL 21-dic: separada de la de clases, sin duplicados, un solo aviso, no reserva plaza | Envío real de avisos: **apagado de serie** (`CUOTA_ESPERA_AVISOS_REALES`) | Cómo llega el aviso a una persona real: no se ha enviado nada a nadie |
| **Elegibilidad por tarifa** (fila 11) | CI de #3208 y LOCAL 21-dic: la decide el tipo de clase de cada grupo de la tarifa; cada grupo con su cupo | — | Que las tarifas **reales** de ROOM 58 estén montadas así: no consultadas |
| **Elegibilidad por horario** (fila 12) | Solo que la hora **no** decide: una tarifa de solo Yoga reserva Yoga a las 07 y a las 20 (UTC) | **No existe ninguna regla por franja horaria** en las tarifas (ni columna ni lógica) | Nada que verificar mientras no se decida construirla |

## Cuatro cosas que no hay que mezclar

| No confundir | Con esto | Por qué importa |
|---|---|---|
| **Stripe en modo test** (cobros reales de la API de pruebas de Stripe: el cobro de 31,16 € y el de 69,00 € figuran como cobrados en la cuenta de prueba) | **Cron lanzado a mano** (los eventos `renovaciones/studio.sweep` y `dunning/studio.sweep` se mandaron al servidor de desarrollo de Inngest con la fecha del 01/02 simulada solo en la app) | Se probó **lo que hace el código cuando le llega ese día**, no que el programador real lo dispare a las 08:00 del 1 de febrero ni que Stripe, la base y la app coincidan en hora. Eso último no está probado |
| **Checkout embebido** (la alumna paga; el importe lo calcula el servidor y un importe enviado por el cliente se **ignora**; rechaza con 409 la segunda cuota viva y el periodo ya cobrado) | **Alta de panel** (`/api/suscripciones/asignar`: la hace el equipo, con cobro manual, matrícula o cortesía; ahí sí hay 409 `ALTA_CAMBIADA` si cambia el importe o las fechas) | Son dos rutas distintas con reglas distintas. Con Stripe se ejercitó **solo la primera**; el alta de panel está solo en CI (`cortesia-servidor`, `ensayo-membresias-servidor.test.ts`). Tampoco se repitieron el checkout alojado, `renovar-plan` ni `pos/venta` |
| **Calendario sintético** (clases y aforos inventados: Fuerza 4/8, Fusión 4, Mix 4, plazas fijas, margen) | **Calendario real de ROOM 58** | Las pruebas de capacidad demuestran la regla, no que el calendario, los aforos y el margen de Claudia estén bien montados. No se han consultado |
| **Cuotas con reparto** (Mix 4, Fusión 4: cuentan en la capacidad compartida) | **Cuotas ordinarias sin reparto** (no cuentan) | Una cuota ordinaria que no declare su reparto **no ocupa capacidad compartida**: es un comportamiento fijado a propósito (`mensualidades-capacidad-sintetica.test.ts:190`). Si algún día debe contar, hay que modelarla como bloque o con reparto, no esperar que cuente sola |

### Fuerza 4/8 ordinarias: qué cuenta y qué configuración sirve (contrastado en `main` el 21-dic, solo lectura, sin ejecutar)

- **Hoy no cuentan** en la capacidad compartida: la venta no queda limitada por el aforo compartido; un cupo propio por tarifa, si está configurado, sigue aplicando. No restan plazas a Fuerza (`mensualidades-capacidad-sintetica.test.ts:190`; el panel las marca «capacidad no controlada»). Fusión 4 y Mix 4 sí cuentan porque declaran su reparto.
- **No se puede activar a mano:** la base prohíbe `controla_capacidad` en una tarifa sin reparto (`planes_tarifa_controla_capacidad_check`, migración `20261218130000`).
- **Lo que no se pierde:** una reserva ocupa plaza de la clase sea cual sea la tarifa. El hueco es solo la previsión de cupo al vender la tarifa.
- **Configuración válida:** declarar Fuerza 4 y Fuerza 8 como cuota repartida con un solo grupo (4 u 8 sesiones solo de Pilates Fuerza). Así cuentan (caso «Fuerza con reparto» del mismo test: 4 de 4).
- **Condiciones:** (1) tarifa **nueva**: una que ya tiene clientas no se convierte (`TARIFA_CON_CLIENTES`, `rls-cuota-reparto-sesiones.test.ts:471`) y habría que pasarlas al renovar; (2) **sin plazas fijas**: una cuota repartida no cubre clase fija (`:424`); (3) la renovación y el saldo con **un solo grupo no están probados**: las pruebas usan Mix 4.
- **No consultado:** cómo son las tarifas reales de Fuerza en ROOM 58 (plaza fija, número de clientas).

## Cómo reproducir: cupo pendiente → liberación

Todo con datos ficticios y una base local desechable; no hace falta Stripe ni red.

1. Crear una base local desde cero con **todas** las migraciones del repositorio. El CI necesita unos ajustes sobre una **copia** de `supabase/migrations/` (los renombrados y quitados de `.github/workflows/ci.yml`, pasos «solo para este job») y el seed vacío; usa un identificador de proyecto propio, no el de producción.
2. Exportar `SUPABASE_LOCAL_URL`, `SUPABASE_LOCAL_ANON_KEY`, `SUPABASE_LOCAL_SERVICE_ROLE_KEY` y `SUPABASE_LOCAL_DB_URL` con los valores de `supabase status -o env`.
3. Ejecutar: `node --import ./scripts/register-test-hooks.mjs --test --experimental-strip-types supabase/tests/rls-cupo-altas-tarifa.test.ts supabase/tests/mensualidades-cupo-checkout-abandonado.test.ts`.

Qué demuestra cada paso del recorrido:

| Paso | Dónde se comprueba |
|---|---|
| Un cobro abierto (pendiente) **aparta** la última plaza; otra compradora recibe `CUPO_ALTAS_LLENO` (o `CAPACIDAD_LLENA` si la cuota comparte calendario) | `rls-cupo-altas-tarifa.test.ts:123`; `mensualidades-cupo-checkout-abandonado.test.ts:88` |
| El plazo vencido **no** la suelta por reloj: sigue apartada mientras el cobro pueda completarse | `rls-cupo-altas-tarifa.test.ts:123` |
| Liberarla «porque es de otro cobro» no funciona; solo se suelta con la referencia correcta | `rls-cupo-altas-tarifa.test.ts:123` |
| Cuando el cobro ya no puede ocurrir (Stripe lo da por caducado) vuelve a la venta y entra otra compradora | `rls-cupo-altas-tarifa.test.ts:123`; el barrido que la recupera: `mensualidades-cupo-checkout-abandonado.test.ts:88` y `:108` |
| Un intento vigente **no** se libera; si Stripe no contesta, conserva la plaza | `mensualidades-cupo-checkout-abandonado.test.ts:129` y `:148` |
| Pago tardío tras liberar y revender: una sola alta, sin duplicar | `mensualidades-cupo-checkout-abandonado.test.ts:164` |
| Confirmación repetida (el webhook dos veces) cuenta una sola vez | `rls-cupo-altas-tarifa.test.ts:140` |

Límite: Stripe está **simulado** en esa prueba (un doble que solo contesta «caducada»); no ejercita la ruta HTTP del checkout. Con Stripe en modo test solo se vio, el 18-dic, que una sesión caducada libera la plaza y que una segunda compradora recibe 409 (#3132).

## Yoga por franja horaria: limitaciones

- **No existe** una regla «esta tarifa solo a tales horas». La tarifa elige **tipos de clase** (y sus grupos), no horas; la hora es un dato de cada clase del calendario.
- Una tarifa de solo Yoga reserva **cualquier** clase de Yoga a cualquier hora (comprobado a las 07 y a las 20, hora UTC). No hay nada que «probar» de la franja mientras no exista.
- La alternativa **sin código** (un tipo de clase por franja) **está probada en LOCAL el 21-dic-2026** con datos ficticios y una base de datos real: tipos «Yoga mañana», «Yoga tarde» y un «Yoga» genérico; tarifa de 12 sesiones solo con «Yoga mañana» y tarifa de 8 solo con «Yoga tarde».
  - La tarifa de 12 reserva Yoga mañana; Yoga tarde y el Yoga genérico se rechazan (`SIN_ENTITLEMENT`); la reserva 13 se rechaza (`LIMITE_MENSUAL`).
  - La tarifa de 8 reserva Yoga tarde; Yoga mañana se rechaza (`SIN_ENTITLEMENT`); la reserva 9 se rechaza (`LIMITE_MENSUAL`).
  - **Es configuración, no regla nativa:** la tarifa sigue sin tener horas. Si se crea una clase en el tipo equivocado, la hora no lo impide. Las clases ya creadas hay que pasarlas al tipo nuevo; un «Yoga» genérico que se quede sin mover no lo reserva ninguna de las dos tarifas.
  - **Informes (probado):** el informe de clases agrupa por tipo y, dentro, por día y hora: salen bloques separados para Yoga mañana, Yoga tarde y Yoga.
  - **Widget (solo lectura de código, no probado en pantalla):** la página de reservas pinta un filtro por tipo, así que saldrían dos filtros en vez de uno; las tarjetas de tarifa repartida listan los tipos por nombre.
  - **Sin comprobar:** la ventana de cancelación y las plazas fijas son por tipo (comprobado en otra prueba), por lo que los tipos nuevos habría que configurarlos como el Yoga actual. La prueba fue desechable y no está en el repositorio.
- Que las tarifas reales de ROOM 58 tengan montado el Yoga de alguna de esas formas: **no consultado**.

## Resumen del cierre

**Probado:** filas 1 a 11, salvo lo que cada fila marca en «Qué NO demuestra». El cobro con Stripe en modo test (alta de 31,16 €, cuatro créditos y renovación de 69,00 €) está **repetido tras #3198** el 21-dic.

**Pendiente o sin verificar:**

| Pendiente | Estado real | Alternativas (decide Marcos; nada de esto está hecho) |
|---|---|---|
| **Elegibilidad de Yoga por horario** (fila 12) | No existe regla por franja horaria. Solo se probó que la hora no decide | **A.** No construirla: cada tarifa elige tipos de clase, no horas. **B.** Sin código: un tipo de clase por franja («Yoga mañana», «Yoga tarde») y dar a cada tarifa el que toque; **probado en local el 21-dic**, pero duplica tipos y calendario y no impide crear una clase en el tipo equivocado. **C.** Construir la regla (migración y pantalla): lo más exacto y lo más caro; antes hay que saber qué pide Claudia |
| **Capacidad compartida con los datos reales** (fila 10) | Solo con calendarios sintéticos | **A.** Aceptar la prueba sintética. **B.** Repetirla con una copia ficticia del calendario real (hace falta que alguien lo aporte). **C.** Leer en solo lectura la configuración real, con autorización |
| **Lo no repetido de Stripe test tras #3198** | Checkout **alojado**, `renovar-plan` y `pos/venta`; tarjetas que rechazan o piden 3D Secure; `ALTA_CAMBIADA` de `/api/suscripciones/asignar` (alta desde el panel), que sigue solo en CI. En el checkout embebido, un importe manipulado **se ignora** (31,16 € igualmente), no da 409 | **A.** Repetir esos casos en modo test, uno por uno, con autorización. **B.** Dejarlos en CI y decirlo así. **Stripe real** queda fuera: nunca se ha probado ni se pide |

## Otras limitaciones

1. **TPV y avisos reales**: sin probar. Los avisos reales de la lista de espera están apagados de serie.
2. **Configuración real del estudio** (preaviso, ventanas de cancelación, regla de perder la clase, tarifas de Yoga): no consultada.
3. **Producción**: solo se leyó el historial de migraciones (arriba). No se ha comprobado que el código de #3198, #3204 y #3208 esté desplegado.
4. **CI de `main`**: la del commit de fusión `4bdf09718` salió «cancelada» (otra fusión llegó detrás y la sustituyó); no se ha leído como verde. La de la PR sí pasó entera. Los fallos intermitentes anteriores del job de base de datos eran de otros tests y los corrigieron #3205 y #3207.
5. La repetición con Stripe se hizo sobre `0df1a1505`; `main` iba 12 commits por delante y solo añadía una migración en las rutas de dinero (`asistencia_segura`, el no-show del sistema no se cobra), que no toca el alta ni la renovación.

## Contacto

Nada de esto se ha comunicado a Claudia ni se ha publicado ninguna tarifa.
