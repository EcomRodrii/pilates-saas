<!-- content-sha256: 9d075453c8ce827515b294fd8c98411c8bdacb8417b86e9fb6a1034f1fefa3ef; original lines: 1557-1661 -->
## Arquitectura operativa: cuatro capas (2026-09-14)

Diseño completo en `docs/TENTARE-OS-ARQUITECTURA-OPERATIVA.md`. Lo que no se reabre:

- **Un dueño por hecho de negocio.** Si un efecto (consumir bono, avisar, sellar
  factura) ya tiene función dueña, el cambio va ahí; si hay copias, se unifican
  antes de añadir otra. Estado a 30-sep-2026:
  - **«Reserva confirmada»: resuelto** (#1980). Las tres llamadas a `reservar_plaza`
    (`lib/db/supabase-data-admin.ts`) terminan en `trasReservaCreada`,
    `trasPlazaConfirmada` o `trasPromocionDeEspera`; cualquier camino nuevo que
    confirme plaza llama a su dueño.
  - **«Clase suelta»: una tarifa PUNTUAL de una sesión que gasta la reserva**
    (decisión del fundador, 2-oct-2026), en la app y en el mostrador.
    - En el mostrador la vende el servidor al reservar (`crearReservaMostrador`
      con `claseSuelta`: `sus-suelta-<reserva>` + `rec-suelta-<reserva>`
      PENDIENTE). Se anula si la plaza no sale, y el cobro va después por
      `marcar-cobrado`.
    - Así le vale la política de cancelación como a un bono: a tiempo vuelve la
      sesión, tarde o sin presentarse se pierde, y nunca se devuelve dinero solo.
    - ⚠️ Nunca un recibo suelto para una clase: ninguna regla de cancelación lo
      ve. Fue lo que hizo #2467 durante unas horas.
  - **«Cobro confirmado»: el navegador, cerrado** (#2399 + PR4, 1-oct-2026). Webhook/
    conciliador/POS-confirmar, SEPA/dunning, off-session y el «marcar cobrado» del panel
    (`POST /api/cobros/marcar-cobrado`, `origen: 'manual'`) convergen en `confirmarCobro`
    (`lib/billing/confirmar-cobro.ts`), y **COBRADO desde el navegador lo veda la base de
    datos**: el trigger `trg_recibos_cobrado_solo_servidor` (migr `20261001131500`) rechaza
    (42501), para quien no es `es_llamada_servicio()`, crear un recibo cobrado, pasarlo a
    cobrado, sacarlo de cobrado y cambiar el importe, el método, la fecha o el cargo de uno
    cobrado. El alta de socia con «ya está cobrado» (y su matrícula), «Nueva factura» y el
    cobro de una cita crean el recibo PENDIENTE y lo cobra `cobrarEnServidor`.
    ⚠️ Un flujo nuevo que necesite un recibo cobrado va por el servidor (`confirmarCobro`),
    nunca por `dbInsertRecibo`: la base de datos lo rechaza y `dbInsertRecibo`/`dbUpdateRecibo`
    lo dicen antes de ir a la red. ⚠️ Lo que SÍ sigue escribiendo COBRADO, y es legítimo, es
    el servidor por su cuenta, sin pasar por `confirmarCobro`: el POS (`lib/pos/venta-servidor.ts`),
    `entregar-plan-comprado` y el webhook al revertir una devolución.
    **Y el resto del recibo también** (migr `20261002094636`): `authenticated` no tiene
    INSERT/UPDATE de TABLA sobre `recibos`, solo las columnas de
    `lib/cobros/recibo-escritura-navegador.ts` (crear: id, estudio, socia, suscripción,
    concepto, importe, estado, vencimiento, `es_renovacion`; actualizar: `estado` e
    `intentos_reintento`, que son la remesa SEPA y «Reintentar»). ⚠️ Una columna NUEVA de
    `recibos` nace NO escribible desde el navegador: añadirla a esa lista y al GRANT es una
    decisión, y un test cruza lista y migración. ⚠️ Un REVOKE de columna no resta de un
    grant de tabla: por eso es REVOKE de tabla + GRANT por columnas, en ese orden.
    `aplicar_politica_recibos_al_cancelar_cuota` es SECURITY DEFINER por esto (era lo único
    que escribía recibos con el rol de quien cancela una cuota). El trigger cierra también
    DEVUELTO: no se crea ni se pasa a devuelto desde el navegador, y de un devuelto el
    navegador solo puede salir a EN_CURSO si lo devolvió el BANCO (mismo criterio que
    `esReciboCobrable`); uno reembolsado por Stripe o por la caja no se reabre (la socia
    volvería a pagarlo). **Desde el 2-oct (migr `20261002105604`) un DEVUELTO no cambia de
    estado desde el navegador**: la única salida que quedaba era el «Reintentar» del panel
    viejo (→ EN_CURSO sin mandar nada a ningún banco, de ahí los «en el banco» que no fueron a
    ninguna remesa); ahora lo hace el servidor (`reintentarPorElBanco`, → PENDIENTE). Y un recibo NACE
    pendiente desde el navegador, y un EN_CURSO con un cobro en vuelo (cargo, sesión de pago
    o reintento programado) no vuelve a pendiente a mano: cambiaría la clave de idempotencia
    del siguiente cobro.
    ⚠️ El servidor solo renueva un recibo con `es_renovacion = true`; el navegador
    renovaba también por tener suscripción. Por eso «Nuevo cobro» (Cobros y la ficha
    de la clienta) lleva la casilla «Es la renovación de su plan»
    (`components/cobros/casilla-renovacion.tsx`): sin marcar, el cobro es una venta y
    no toca el plan. ⚠️ El recibo del cobro de una CITA lleva el id de la cita,
    `rec-cita-<cita>` (`lib/cobros/recibo-de-cita.ts`): cobrar la misma cita dos veces —un
    intento sin confirmar, recargar la página, otro clic— encuentra el recibo y sigue con
    él en vez de crear otro. Si el recibo que ya había no cuadra (otro importe, anulado,
    devuelto) no se cobra ni se marca la cita pagada: se manda a revisarlo. Lo que se
    cobra una vez por motivo lleva el motivo en el id (`rec-penaliz-…`, `rec-renov-…`).
  - **Dinero que sale: dos hechos, dos dueños** (2-oct-2026, decisión del fundador;
    regla compartida pantalla/servidor en `lib/billing/devolucion-reglas.ts`).
    «Le he devuelto el dinero» es un REEMBOLSO: DEVUELTO con `importe_devuelto =
    importe` en el MISMO UPDATE, ya no se debe (`lib/billing/reembolso-manual.ts`:
    devolución `manual:<recibo>`, penalización REEMBOLSADA, créditos, SALIDA de caja
    `mov-dev-<recibo>` y libro). «El banco lo devolvió» es DEUDA: DEVUELTO con 0
    devuelto (`marcarReciboDevuelto`), y solo para lo que un banco puede devolver
    (tarjeta, SEPA o sin método): el efectivo, el Bizum y la transferencia los rechaza
    el servidor. Lo que entró por Stripe no usa ninguno: se devuelve por Stripe.
    ⚠️ Antes un solo «Devolver» escribía siempre el segundo, y una devolución en
    mano dejaba a la clienta debiendo y bloqueada por impago.
  - **Lo que está en el banco tiene salida.** Una remesa deja EN_CURSO sin cargo de
    Stripe; lo cierra una persona: «El banco lo ha cobrado» (`confirmarCobro`, origen
    `banco`: SOLO EN_CURSO y con `COLUMNAS_COBRO_EN_MARCHA` a null en el propio
    UPDATE, método SEPA, sin caja) o «El banco lo devolvió» (`marcarReciboDevuelto`
    desde EN_CURSO, mismas guardas). «Reintentar por el banco» (`reintentarPorElBanco`)
    lo devuelve a PENDIENTE para la próxima remesa —antes el navegador lo ponía
    EN_CURSO sin mandar nada—, y solo con domiciliaciones y mandato VIGENTE.
    ⚠️ «Lo ha cobrado» y «lo devolvió» desde EN_CURSO solo valen para lo que PUDO salir
    en una remesa (`lib/billing/remesa-del-recibo.ts`: el estudio tiene sus datos de
    acreedor y la clienta, una domiciliación). Si no, el servidor los rechaza y el panel
    solo ofrece «No llegó a ir al banco» (→ PENDIENTE): darlo por cobrado inventaría un
    ingreso y una factura. Y «Cobrar varias» va como lote (`lote: true`): no cobra lo que
    tenga una sesión de pago, el datáfono o un reintento en marcha, y el propio UPDATE lo
    vuelve a exigir (`sinCobroEnMarcha` en `confirmarCobro`).
- **De serie ≠ personalizable.** Recordatorio de clase, confirmación, lista de
  espera, bono agotado, reintento de cobro, valoración y búsqueda de sustituta son
  producto, no reglas. `CLASE_MANANA` ya no se ofrece (duplicaba el recordatorio
  nativo); el motor la sigue ejecutando si alguien la tuviera encendida (0 el 14-sep).
- **La bandeja única** (`lib/estado-estudio.ts`, `/api/estado-estudio`, sección
  fija `estado` de la home, contador «por decidir» sobre Inicio) es la ÚNICA
  cifra de «lo que espera tu visto bueno». Cualquier estado nuevo que bloquee a
  la propietaria se añade ahí, no en una tarjeta suelta. ⚠️ Nunca dice «todo
  bien»: las sugerencias del Decision OS no cuentan en ella y el ActionCenter las
  sigue contando aparte (#1401).
- **Todo aviso de problema tiene su aviso de resolución** (`SUSTITUCION_CUBIERTA`
  cierra `INSTRUCTORA_BAJA`).
- **Menú por pregunta** (Operación / Equipo / Negocio / Estudio) y sin entradas
  nuevas: una función nueva vive dentro de un módulo existente.

<!-- verified-notes -->
