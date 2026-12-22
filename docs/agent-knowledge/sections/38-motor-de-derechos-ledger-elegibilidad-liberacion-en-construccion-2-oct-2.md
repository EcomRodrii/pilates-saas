<!-- content-sha256: c35de92c4d3a90df37da2091555fcadaa3a66f7d664cc89d1436caf3d742bfcd; original lines: 1662-1744 -->
## Motor de derechos: ledger → elegibilidad → liberación (en construcción, 2-oct-2026)

Producto (bono / cuota / clase suelta) → derechos → reserva → consumo → cancelación → ledger. Decidido con
el fundador (no se reabre): la mensual que cubre la clase gana y no consume; entre productos manda la
**especificidad** y luego la caducidad; una recuperación es el derecho a recuperar UNA sesión concreta (cubre la
clase y levanta el tope semanal, solo en tipos compatibles y hasta que caduca); el no-show cuenta como uso para
los topes; un pago correcto debe acabar en reserva garantizada o en compensación registrada; el mostrador no es
«modo dios» (se salta lo operativo que el estudio permita, con rastro; nunca la integridad).

- **Fase 1, hecha: el ledger** (`movimientos_derecho`, migr `20261002133851`). Solo de inserción; saldo = suma de
  movimientos. Lo escriben **triggers** sobre `suscripciones.sesiones_restantes` y `recuperaciones`, así que cubre
  CUALQUIER camino que mueva saldo. Las funciones del motor (`consumir_bono_interno`, `devolver_sesion_bono_*`,
  `renovar_bono_idempotente`) dicen por qué mediante `set_config('tentare.ledger', …, true)` y lo limpian justo
  después del UPDATE; lo que llega sin contexto queda como `AJUSTE_SIN_CONTEXTO` (descubre qué caminos tocan el
  saldo sin pasar por el motor). Vista `ledger_conciliacion` (debe estar vacía) y comprobación de salud
  `ledger-no-concilia`.
- ⚠️ **En sombra = no puede tumbar nada.** Los triggers capturan sus errores y avisan; no hay índices únicos hasta
  que el motor único de devoluciones sea la única salida.
- ⚠️ **`not found` tras un `PERFORM` miente:** un PERFORM también fija FOUND. En las funciones del motor,
  «no se actualizó ninguna fila» se mira con la variable del `RETURNING` (`v_saldo is null`), nunca con `not found`
  después del `set_config`. Hay un test que lo fija.
- **Fase 2, hecha: una sola salida de devolución para cancelar una clase** (`liberar_derecho`, migr
  `20261002134040`; solo service_role). Libera una reserva **ya CANCELADA de una clase ya cancelada** (no toca estados):
  devuelve al bono EXACTO que la pagó (reutiliza `devolver_sesion_bono_por_reserva`, que sella por reserva), restituye
  la recuperación que usó y aplica `cancelacion_clase_devuelve_bono` en SQL. La recuperación vuelve aunque esa política
  no devuelva el bono. Los cuatro defectos de saldo que cierra: «Eliminar clase» devolvía con un `+1` ciego DESPUÉS de
  borrar (ahora cancela y libera ANTES, y **no borra** si alguna devolución falla); una plaza fija (`res-pf-`) o una
  reserva pagada por la cuota ya no recupera nada; una reserva pagada con recuperación ya no consume además un bono
  (`consumir_bono_interno`); cancelar la clase entera restituye la recuperación (solo lo hacía la cancelación de la
  alumna). Callers: sustituciones (`instructora_baja_sin_sustituta`), mínimo de asistentes (`minimo_asistentes`),
  `/api/reservas/devolver-bonos` (panel/serie/«Eliminar»). Un motivo nuevo se da de alta en la RPC Y en
  `MOTIVOS_LIBERACION` (`lib/reservas/liberacion.ts`); un test fija que coinciden.
- ⚠️ **Lo que sigue usando la heurística, a la vista:** una reserva IMPORTADA (no rastreada, no `res-pf-`) devuelve
  `LEGADO_SIN_RASTRO` y `liberarReservaCancelada` cae a `devolverBonoServidor`: su saldo ya venía descontado de la otra
  plataforma y no hay ledger que diga qué bono pagó. Se retira cuando las importadas se clasifiquen. La cancelación de
  UNA reserva por la alumna (`cancelar_reserva_plaza` + `ejecutarCancelacionReserva`) sigue como estaba.
- **Fase 3a, hecha: dos reglas de elegibilidad y errores con acciones** (migr `20261002134242`, aplicada a producción el
  2-oct; el fichero conserva este nombre y falta relabelarlo a su versión aplicada). El **no-show cuenta como uso** para el
  tope semanal (`calcular_excede_limite_semanal`) Y para el barrido de recuperaciones semanales
  (`otorgar-semanales.ts`: si no, faltar sin avisar devolvía una recuperación por un hueco que dejó vacío ella); el tope de
  clases al día ya contaba todo lo no cancelado. Con varios bonos manda la **especificidad** (el acotado a tipos de clase
  antes que el general, luego caducidad, luego id) en `elegir_bono_consumible`, `elegirBono` (TS) y `bonoParaClase` (portal):
  son TRES copias de la misma regla y un test las ata a la fuente (el comentario viejo de `bono-cubre.ts` decía lo contrario:
  la regla cambió por decisión de producto, no por descuido). Los rechazos de reserva llevan `acciones` por CÓDIGO
  (`lib/student/reserva-acciones.ts`: `Record<CodigoReserva, …>`, un código nuevo sin fila no compila), en la API pública y
  en la v1; el botón de comprar de la app sale de `acciones` y la comparación de la frase queda solo de respaldo. «Incluida en
  tu mensualidad» sustituye a «(Infinity disponibles)» (`comoSePaga`) y la ficha de un bono ilimitado dice «Sin límite».
- **Cierre de integridad, hecho** (migr `20261002144018`): el ledger rechaza duplicados (UN registro de pago y UNA devolución
  por reserva, con la reserva informada: las compras, los ajustes y la devolución a ciegas no entran); la devolución a ciegas
  `devolver_sesion_bono` quedó solo para el servidor (`devolverBonoServidor` exige ya `reservaId`, y no hay otra salida); y
  `cancelar_reservas_de_sesion` cancela las reservas de una clase YA cancelada y las libera EN UNA TRANSACCIÓN (el cron de
  mínimo de asistentes, el cierre del centro y sustituciones/`cancelar_clase` la usan; antes eran un UPDATE y una llamada por
  reserva, y si el proceso moría en medio quedaba cancelado sin devolver). ⚠️ El aviso a las alumnas sigue yendo ANTES: se
  marca la clase cancelada, se avisa y entonces se llama a la RPC (exige la clase cancelada). El panel/serie, que cancela con
  RLS de cliente, sigue por `/api/reservas/devolver-bonos` reserva a reserva.
- **Anular una recuperación, por el servidor** (migr `20261002144936`, fase A): `anular_recuperacion(id, estudio)` anula una
  recuperación DISPONIBLE (no una usada) comprobando estudio y `puede_gestionar_clientas()`; el panel la llama por RPC y el
  ledger la anota como `ANULACION_RECUPERACION`, no como caducidad.
- **`recuperaciones` solo la escribe el servidor** (migr `20261002154833`, fase B): `authenticated` ya no tiene INSERT, UPDATE
  ni DELETE sobre la tabla (ni las tres políticas de escritura). Antes, quien gestionaba clientas podía insertar una
  recuperación saltándose el tope de vivas y la caducidad del estudio, o editar la fecha, todo fuera del ledger. Se crean y se
  anulan por `crear_recuperacion` / `anular_recuperacion` (SECURITY DEFINER, dueño postgres, sin RLS forzada) o por el
  servidor; la lectura no cambia. ⚠️ Una escritura directa nueva desde el navegador FALLA en producción, y un test de
  contrato lo vigila (`recuperaciones-solo-servidor-contrato.test.ts`); no devuelvas el GRANT: usa una función.
- **Fase 3b: `evaluar_reserva`** (migr `20261002145300`, solo service_role). Función SQL de solo lectura que responde si una
  socia puede reservar una clase, en qué estado entraría y quién la paga (recuperación, bono, cuota o nadie), con los mismos
  códigos de rechazo que `CodigoReserva`; el `detalle` que devuelve es el nombre de la excepción de siempre. La ató a
  `reservar_plaza` un test de PARIDAD en CI (`supabase/tests/rls-evaluar-reserva-paridad.test.ts`, 27 escenarios reales: se
  evalúa, se reserva de verdad y se exige el mismo rechazo o el mismo estado y que pague quien se anunció).
- **Fase 3c, hecha: `reservar_plaza` DECIDE con `evaluar_reserva`** (migr `20261002145629`, mismos permisos, misma firma). La
  elegibilidad vive en UN sitio: `reservar_plaza` toma sus candados (advisory por socia + fila de la sesión), llama a
  `evaluar_reserva` y, si dice que no, lanza LA MISMA excepción de siempre (`detalle`), así que el servidor ve lo mismo. Sigue
  en `reservar_plaza` lo que es de ESCRITURA: candados, consumo de la recuperación que paga el exceso del tope semanal,
  inserción de la reserva y cobro del bono (`consumir_bono_interno`). ⚠️ La llamada es `select … into v_ev`, no `v_ev := …`:
  una sentencia SQL toma instantánea NUEVA, ya con los candados, y `evaluar_reserva` (STABLE) lee con ella lo que la reserva
  anterior de esa clase confirmó mientras esperábamos. Para cambiar una regla de elegibilidad se toca `evaluar_reserva` y
  nada más; un test estático (`reservar-plaza-decide-contrato.test.ts`) falla si `reservar_plaza` vuelve a decidir por su
  cuenta. Siguen en TypeScript (`crearReservaPublica`) la clase cancelada o ya empezada, las ventanas de antelación, los
  máximos de reservas a la vez y al día, la apertura suave y las preguntas del estudio.
- **Lo que viene, en este orden:** llevar a `evaluar_reserva` los gates de TypeScript → orden de pagador por tope del producto
  que paga. Después: índices únicos (una liberación/consumo por reserva), `cancelar_sesion` transaccional, compra
  transaccional (retener plaza antes de cobrar) y excepciones del mostrador.

<!-- verified-notes -->
