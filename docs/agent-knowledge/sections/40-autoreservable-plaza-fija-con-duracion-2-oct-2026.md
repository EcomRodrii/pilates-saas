<!-- content-sha256: a5234fff46e9aef4649f84f97cbf86e87756b994e7a71feeaf565b66534d7b75; original lines: 1768-1861 -->
## Autoreservable = plaza fija con duración (2-oct-2026)

El fundador pidió un botón «autoreservable» en las clases normales, ligado a las clases fijas, para estudio y alumna, con
filtros (días, semanas, meses). **No es un concepto nuevo**: es el nombre de cara al usuario de una plaza fija (para la
alumna «clase fija») pedida desde una clase normal, más el filtro que faltaba en el camino de las clases sueltas: la
**duración**. Se guarda en `plazas_fijas.vigencia_hasta`, que el motor ya respeta. Sin tablas nuevas; la única migración es la de la aprobación automática (parte A).

- **PR1 (hecho):** la alumna puede pedir una plaza suelta con `duracionMeses` (uno de `DURACIONES_MESES`; la fecha de fin la
  pone el servidor con `duracionPedida`, nunca el body) y se guarda en `solicitudes_plaza_fija` (`duracion_meses`,
  `vigencia_hasta_propuesta`, columnas que ya existían); al aprobar, la plaza llega hasta esa fecha, y si ya pasó se rechaza
  desde la bandeja. Sin duración, todo igual que antes.
- ⚠️ **Una plaza fija vencida sigue ACTIVA** (nadie la pasa a baja al vencer) y el índice único de franja
  (`estado <> 'BAJA'`) rechazaba la nueva; la ficha de la clase decía «Ya es tu clase fija» para siempre. Ahora, al CREAR una
  plaza, las vencidas de esa franja se pasan a baja antes de escribir (`plazasVencidasQueEstorban`), no cuentan para el
  límite semanal y `plazaFijaEnClase`/`plazaFijaEnFranja` reciben «hoy» (`plazaFijaViva`).
- **PR3 (hecho): «Tu clase fija termina pronto» también para plazas sin clase fija con nombre.** Mismo evento
  (`clase_fija.termina_pronto`, el mismo toggle de la alumna), misma ventana (`DIAS_AVISO_CLASE_FIJA_TERMINA`), un aviso por
  alumna y fecha de fin (`agruparTerminanPronto`). La frase final la trae el dato `{cierre}` (variable del panel): una clase fija
  con nombre «se amplía»; una plaza suelta **no tiene «ampliar»** y el aviso no lo promete: «al terminar, podrás volver a
  pedirla desde su ficha» (PR1 deja pedirla otra vez aunque la vencida siga ACTIVA). La clave de dedupe de las de clase fija
  con nombre no cambia (no se repite ningún aviso ya enviado).
- ⚠️ **`res-pf-` es un contrato, no un nombre**: nueve sitios leen ese prefijo como «paga la cuota, no consume bono, no
  rastreada» (cancelar sin devolver bono, `reservas_plaza_fija_sin_cuota`, `liberar_derecho`, acceso QR, próximas de la
  alumna, penalizaciones, `devolver-bonos`, y los rechazos de mostrador y plataformas externas). **Una reserva pagada con
  bono NUNCA debe llevar `res-pf-`**: el barrido nocturno la cancelaría como «sin cuota» y no devolvería la sesión. Por eso
  el bono NO entra en plaza fija; si se quiere, es «reservar las próximas N semanas» (N reservas normales por
  `crearReservaPublica` → `evaluar_reserva` → `reservar_plaza`, cada una descontando su sesión al reservarse).
- `materializar_plazas_fijas_interno` es un camino paralelo A PROPÓSITO (la plaza fija es un derecho preaprobado: sin tope
  semanal, lista de espera, aprobación manual ni bloqueo por impago): no se enruta por `evaluar_reserva` ni se toca.
- **Decisiones del fundador (cerradas, 2-oct):** el bono SÍ, pero no como plaza fija sino como «reservar las próximas N clases»
  (B1); la alumna PIDE y el estudio elige si lo aprueba a mano o solo (parte A); la alumna puede dejar su clase fija, con
  confirmación (PR4a); un clic por serie crea la clase fija con nombre ya preparada (PR4b); duraciones solo en meses, más
  la fecha libre que ya existe en el panel. ~~«Repetir cada semana» como enlace~~ **cambiado por el fundador el 3-oct**: quiere un
  INTERRUPTOR «Auto reservable» (como el de su referencia: verde, con tick; el tamaño de la imagen era solo un ejemplo).
- **PR2 (hecho) y su cambio del 3-oct: el interruptor «Auto reservable»** (`AutoReservable`, `InterruptorAuto`). En la ficha de una
  clase normal que se repite hay un interruptor compacto (verde con tick encendido, ámbar con reloj pendiente, gris apagado) que
  sustituye al enlace «Repetir cada semana». ⚠️ **No se mueve al tocarlo** (reserva cada semana y puede cancelar clases: nada
  optimista): un toque abre lo que toque —la hoja «¿cuánto tiempo la quieres?» (`SelectorDuracion`: 1/3/6/12 meses o Sin fin, con la
  fecha exacta) y «Activar auto reservable»; para apagarlo encendido, la confirmación de dejar (`DialogoDejarClaseFija`, la MISMA
  pieza que la tarjeta de «Mis clases → Fijas»); para anular una petición, su confirmación— y solo cambia con lo que CONTESTA el
  servidor (`resuelta`+`mensaje` = encendido; petición sin `resuelta` = pendiente; error = hoja abierta con el motivo). Con **solo
  bono** no se enciende (no hay clase fija con bono): abre la hoja con «reservar las próximas N clases» (B1). Misma lógica de servidor
  de siempre: cambia la cara, no las reglas.
  - **Funciona igual en una clase fija CON NOMBRE** (desde «Ofrécelas en un clic», lo normal): activarlo pide la OFERTA entera con
    SUS duraciones (`solicitar_clase_fija`, sin «Sin fin»), encendido si ya es suya (apagarlo deja todos sus días), pendiente si la
    ha pedido, y «completa» deshabilitado. Qué enseña y qué abre lo decide UNA función pura con sus tests,
    `autoReservableDe` (`lib/student/auto-reservable.ts`), y su plaza en la franja manda sobre el catálogo (el de sueltas no ve las
    plazas de una oferta). Sustituye a `franjaDeRepeticion`, que solo sabía llevar a otra pantalla.
  - Tras cualquier cambio que confirma el servidor, la ficha vuelve a leer sus datos (`onCambio` → `refrescar`): activarla o
    reservar con el bono puede haber reservado justo ESTA clase, y el botón «Reservar» no puede quedarse viejo.
  - ⚠️ `Sheet` deja su contenido montado pero `inert` y fuera de pantalla al cerrarse: un test que quiera comprobar «no se ve» usa
    `not.toBeInViewport()`, no `toHaveCount(0)`.
  - ⚠️ La barra fija de la ficha de clase fija tiene fondo SÓLIDO en todos los estados (con degradado transparente su texto se
    pisaba con el bloque del bono al hacer scroll; no lo veía ningún test funcional, solo mirando la pantalla).
  - Los iconos del interruptor (`hecho`, `reloj`) salen del juego de `Icono`: una guardia prohíbe `<path>` fuera de él.
- **PR4a (hecho):** la alumna deja su clase fija desde la app (`dejarPlazaFijaAlumna`, acción `dejar_plaza`), por la misma
  puerta que cuando la quita el mostrador (`aplicarEstadoPlazaFija` BAJA: cancela sus clases sin penalización ni recuperación
  y mantiene las que ya están dentro del plazo de cancelación). Una clase fija CON NOMBRE se deja entera (la oferta es
  atómica) y no depende de «Peticiones desde su app»; una plaza suelta sí. La propiedad va en la lectura Y en la escritura.
- **PR4b (hecho):** «Ofrécelas en un clic» (Calendario → Clases fijas): una serie sin clase fija se ofrece con un nombre
  sugerido y valores por defecto (`seriesSinClaseFija`, `nombreSugeridoClaseFija`); crearla a mano sigue ahí. Crear clase
  pregunta «Clase o Clase fija» como siempre.
- **B1 (hecho): reservar las próximas N clases con bono** (`reservarProximasPublico`, `/api/public/reserva-proximas`):
  N reservas normales, una a una, cada una por `evaluar_reserva` (dry-run con `exigir_entitlement: true`) →
  `crearReservaPublica` → `reservar_plaza`, que descuenta su sesión en la misma transacción. Para en cuanto el bono se
  acaba o una clase no se puede; las que se pagarían con recuperación se saltan. ⚠️ La clave de idempotencia identifica el
  INTENTO (`res-${intentoId}-${i}`), nunca el contenido: dos intentos distintos de la misma serie son dos reservas distintas.
  Nunca lleva `res-pf-` (ver arriba). Solo con bono: con cuota se pide la clase fija.
- **Parte A (hecha): aprobación automática por estudio** (`studios.plaza_fija_aprobacion` MANUAL|AUTOMATICA, por defecto
  MANUAL; `plaza_fija_auto_tope_pct` 10–100, por defecto 50; migr `20261002230422`). Gobierna SOLO las plazas SUELTAS: las
  clases fijas con nombre siguen con su propio `aprobacion_automatica` y su tope duro. No es una segunda lógica de
  aprobación: `aprobarPeticionAutomaticamente` mira las reglas del estudio y llama a `resolverPeticionPlazaFija` (la misma
  puerta que la aprobación a mano) con `userId: null` y `automatica: { cupo }`; esa rama es una puerta ESTRECHA (solo CREAR,
  nunca con `supera_limite`, solo aprobando) que el propio resolutor vuelve a comprobar.
  - ⚠️ **Pasar del límite semanal de la cuota NUNCA se aprueba solo** (decisión del fundador, 16-sep, sigue en pie).
  - Reglas que se miran antes: `motivoNoAutomatica` (manual, límite, la clase exige aprobar cada reserva, impago que
    bloquea reservar —sin poder comprobarlo, no se aprueba solo—). Cuota, nivel y duplicada las vuelve a pasar
    `guardarPlazaFijaStaff` al escribir.
  - ⚠️ **El cupo (`cupoAutomatico`: % del aforo, redondeado HACIA ABAJO) se cuenta DENTRO del candado de la base**
    (`dar_plaza_fija_con_cupo`, `pg_advisory_xact_lock` por franja): contarlo en TypeScript y escribir después deja pasar a
    dos peticiones a la vez por el último hueco, justo la carrera que ya sufrió este repo. Es `security definer` solo para
    `service_role` (verificado con `has_function_privilege`, ver `rls-grants-funciones`).
  - Lo que no pasa las reglas, o cualquier fallo, NO se pierde: la petición vuelve a PENDIENTE y el estudio la ve como
    siempre (el aviso al estudio sale después del intento, solo si no se dio). Una aprobada automática no avisa al estudio
    ni manda aviso a la alumna: lo ve en pantalla (`resuelta` + `mensaje`).
  - `resuelta_por` NULL = «se aprobó sola» (con persona detrás lleva su `userId`).
  - La lectura del ajuste es TOLERANTE (`aprobacionPlazaFija`): con el código desplegado antes que la migración cae a MANUAL,
    que es lo de siempre. Se aplicó la migración ANTES del código (aditiva, por defecto MANUAL).
  - La app dice la verdad en los dos casos: manual «tu estudio tiene que confirmarla», automático «si cumples las reglas se
    te da al momento; si no, tu estudio la confirma» (`quePasaAutomatica`).
- **Fuera de alcance, por decidir:** B2 (el panel apunta a una alumna a las próximas N), reservas por semanas/días,
  autoservicio de la clase fija con nombre por estudio, y que lo automático cubra también pausas (hoy las decide siempre el
  estudio).

<!-- verified-notes -->
