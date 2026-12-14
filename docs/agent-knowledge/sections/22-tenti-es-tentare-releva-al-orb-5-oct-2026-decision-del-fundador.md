<!-- content-sha256: 6795ef69c9f5a1d5ada2f3c13391d565dbdc73b51c03e4f2c1e7aa4428ad3725; original lines: 458-604 -->
## Tenti es Tentare (releva al Orb, 5-oct-2026, decisión del fundador)

Tenti, la mascota, es la marca de «aquí interviene Tentare» (lo hace solo, lo
vigila o te lo ofrece) y está en **todos** los sitios donde iba el Orb, que ya no
existe: ni `tentare-orb.tsx`, ni su CSS, ni su lavanda y su rubor. La lista de
sitios, con el motivo de cada uno, la lleva la guardia
`lib/tenti/donde-vive-tenti.test.ts` (`CON_TENTI`): añadir o quitar uno es editar
esa lista con su motivo, no un import de paso.

- **Vivo en todos sus sitios, como en `/interno/tenti`** (decisión del fundador,
  5-oct-2026 por la tarde: «no se mueve en ningún lado… tampoco hace el
  sonido»; «en /interno/tenti está perfecto»). Deroga «icono quieto en lo
  diario». Un dibujo (`lib/tenti/geometria.ts`)
  y un motor: `TentiIcono` es el canvas del motor a tamaño de icono (el
  `tamano` del canvas es `ancho / 0,684`, para que el CUERPO mida lo que medía
  el icono, y se sale de la caja centrado en el cuerpo: nada se mueve), con el
  SVG quieto de reserva mientras llega el chunk, si no llega o sin canvas 2D;
  lleva la silueta del icono (`--tenti-silueta`, o el color del texto con
  `sobre="invertida"`). Parpadea, mira alrededor (`miradas` del motor, solo en
  reposo) y sigue el cursor con los ojos; en reposo NO respira, como en el
  catálogo (una respiración CSS sin fin por icono costaba, medido, más hilo
  principal que los tres canvas de Resumen juntos). Si NO va dentro de un
  botón o un enlace, se deja tocar: se aplasta, se molesta si insistes y se marea si insistes
  mucho, y el primero que se ve en la sesión saluda. Dentro de un botón o un
  enlace el clic es del botón: no es tocable. El canvas
  grande va en el logo y Listo (`TentiDiferido`, solo la propietaria) y en el
  buscador ⌘K (`TentiDecorativo`, todos los roles). **Automatizaciones, SIN
  Tenti** (fundador, 6-oct-2026: «En Automatizaciones quita a Tenti»): ni el
  canvas del resumen del día (vuelve la baldosa del Zap) ni sus dos iconos. Sin insignias en el panel. El motor llega SIEMPRE por `dynamic()`:
  nunca en el chunk inicial de una pantalla (lo vigila la guardia).
- **Tenti NO suena, en ningún sitio** (fundador, 6-oct-2026: «quítale el
  sonido a Tenti»). Se QUITÓ, no se apagó: fuera la síntesis
  (`lib/tenti/sonidos.ts`), la preferencia «Sonidos de Tenti» de Configuración ›
  Tu panel (`lib/tenti/preferencia-sonido.ts`), las props `sonido` y
  `sonarCambios`, el 'pop' del asistente, de los botones de IA y de la
  migración, el abrir/cerrar de ⌘K y el sonido del catálogo de /interno. La
  guardia («5b · Tenti no suena») falla si vuelve un `AudioContext`, un `new
  Audio`, un `.play()` o cualquiera de esos nombres en el código de Tenti, y los
  e2e (`e2e/espia-sonidos.ts`) cuentan cero intentos de sonar. Los otros sonidos
  del producto no son de Tenti y siguen: el «cha-ching» de nueva venta
  (`lib/notifications/sound.ts`) y el tecleo de la bienvenida.
- **El canvas DUERME entre parpadeos y miradas.** Pide rAF solo mientras algo
  se mueve (`animando()`: tweens, temporizadores, partículas, valores sin
  llegar —en mini con un umbral de 0,01, que no llega a medio píxel—;
  `perpetuo()`: lo que oscila sin fin) y, si no, un `setTimeout` hasta
  `proximoDespertar()` (parpadeo o mirada). Lo despiertan el estado, la
  emoción, el saludo, la paleta, `mira`, el puntero y volver a verse; fuera de
  pantalla o con la pestaña oculta no queda ni el rAF ni el temporizador. Con
  el ratón en movimiento va a 60 fps mientras se mueve (siguen el cursor).
  ⚠️ Los temporizadores cuentan en `animando()` a propósito: el hueco del
  parpadeo doble son 30 ms y sin eso se dormía con los ojos a medio cerrar (lo
  cubre `lib/tenti/motor.test.ts`). Medido (5-oct, Chromium headless con
  `next dev`, 10 s de Resumen en reposo con sus tres Tentis y el ratón quieto):
  con el SVG quieto, 0 fotogramas y ~0,3 % del hilo principal; vivos, ~100
  fotogramas y 1,1–1,5 %. En mini la cabeza gira más deprisa porque las
  miradas eran casi todo lo que se pintaba. `e2e/tenti-vivo.spec.ts` lo anota
  en cada pasada.
  **Regla del movimiento sin fin** (`movimiento` del motor, 5-oct por la
  noche): en lo diario un estado solo se mueve sin fin mientras dure algo que
  tiene fin y que la pantalla espera. Lo que describe una situación
  (`esperaTuOk` bota, `dormido` respira, `agobiado` suda, `trabajando`) entra
  con su gesto, oscila como mucho **4 s** y se queda en su pose; una petición
  con fin (la herramienta del asistente, `buscando`), **30 s**; solo el
  catálogo, `sinFin` (lo vigila la guardia). Un `esperaTuOk` botando todo el
  día en el iPad de recepción serían 60 fps sin fin.
- **Cada estado, una cosa (`lib/tenti/momentos.ts`)** (fundador, 5-oct por la
  noche: «que use todos sus estados y emociones, cada uno en su momento»).
  `SIGNIFICADO` dice qué es cada uno y `MAPA` dónde sale y con qué dato; la
  guardia y `/interno/tenti` leen esos dos objetos. **Las pantallas no escriben
  estados: los piden con su dato** (`estadoDeLaBandeja`, `estadoDelAutonomo`,
  `estadoDeHoy`, `estadoDeLaMigracion`, `estadoDelVeredicto`), salvo los literales que `MAPA` da a
  ese fichero.
  `reposo` la firma (nunca «todo bien»: lo dice el texto) · `pensando` una
  petición tuya en vuelo, con la forma `X ? 'pensando' : 'reposo'` y
  `aria-busy`, respirando por CSS · `trabajando` Tentare hace un proceso solo
  («Tentare lo está haciendo», importar en la migración) · `hecho` algo que
  veías acaba de terminar y el servidor lo confirma: con celebración en los
  hitos (Listo, el acta de la migración), breve en lo diario (el veredicto al
  terminar el análisis o al responder, `HECHO_BREVE_MS`) · `error` algo que
  Tentare hizo por ti no salió (nunca un error de formulario) · `esperaTuOk`
  algo no avanza sin tu sí · `agobiado` la bandeja llega a `UMBRAL_AGOBIO` (10,
  **sin medir todavía**: mirar el p90 antes de fiarse) · `pregunta` te pregunta
  y puedes no contestar (el mensaje del día del Centro de Control, la
  bienvenida de apertura) · `dormido` el ESTUDIO
  descansa (hoy ya no quedan clases, o no hay) · `mareado` solo al tocarlo ·
  `buscando`, con el asistente. Emociones, una vez y sin sonido: `amor` (alguien
  viene hoy por primera vez), `orgullo` (el día con más alumnas, con ≥ 56 días
  de historia y ≥ 10 alumnas), `guino` (lo único es un hueco), una vez al día
  por dispositivo; `bostezo` al volver tras 30 min fuera; `sorpresa` si la
  bandeja sube con la pantalla delante.
  ⚠️ `esperaTuOk` es SIEMPRE la cifra de la bandeja única (`nDecidir` o su
  línea), nunca un recuento propio; sin la bandeja, `reposo`. Nunca en el Centro
  de Control: sus sugerencias no bloquean nada.
  ⚠️ `dormido` va SIEMPRE con «Tentare sigue atento…» (`FRASE_DORMIDO`) y nunca
  donde se firma trabajo autónomo (piloto, Automatizaciones, «lo está
  haciendo»): se leería «Tentare apagado».
  ⚠️ `amor` excluye a quien trae historial importado (`tieneHistorialPrevio`) y
  a quien no tiene ficha: mejor sin `amor` que uno falso con una socia migrada.
  Con «reducir movimiento», quieto.
- **El icono es cerrado por tipo**: anchos 18|20|22|24|28 (el 16 no existe: los
  ojos no se leen), siempre `aria-hidden`, sin `titulo`, y la misma API de
  siempre (vivo o no, los sitios no cambian), con los estados de `MAPA` salvo
  `buscando` y `mareado`, y las emociones del panel salvo `feliz` y `molesto`. Lo comprueba tsc en
  `components/tenti/tenti-icono.tipos.ts`. La silueta (`--tenti-silueta`, ≥ 3:1
  en los dos modos, `lib/tenti/paleta.test.ts`) es lo que lo despega de --card en
  claro; sobre `bg-primary`/`bg-brand`, `sobre="invertida"` (toma el color del
  texto).
- **Trajes de temporada** (`lib/tenti/trajes.ts`, 5-oct-2026: «ahora, que viene
  Halloween»): el gorro de bruja del **5-oct al 1-nov, ambos incluidos, en hora
  de Madrid** (nunca UTC ni la del navegador: el cambio de hora cae dentro; los
  bordes los prueba `trajes.test.ts`). **El dibujo es el de Coucou, portado tal
  cual** (`lib/tenti/trajes-coucou.ts`, 6-oct-2026: el fundador vio nuestro gorro
  y dijo «mal outfit»; lo quiere EXACTAMENTE como el original): los diez trajes
  del original (`OUTFITS`: beanie, santaHat, partyHat, crown, witchHat,
  sunglasses, roundGlasses, scarf, pumpkin, bow) con **sus colores, no tokens**
  (excepción deliberada a la paleta, explicada en `motor.test.ts`). No se
  redibuja ni se «mejora» aquí: si algo cambia, se cambia en Coucou y se vuelve
  a portar. Una temporada nueva (Papá Noel en Navidad) es rellenar `temporada`
  en su entrada de `TRAJES`: cero código de dibujo. El motor les da el marco de
  la cabeza del original (R, 1,14R × 0,88R, `VIEW_TILT`, yaw/pitch de la mirada)
  y un muelle para lo que cuelga (`phys`), dentro de la transformación del
  cuerpo; `back()` antes del cuerpo y `front()` tras cuerpo y ojos. Los trajes
  no caben en el cuadro: con traje el canvas crece hacia fuera
  (`lienzoDeTenti`/`MARGEN_TRAJE`, medido con todos los trajes en
  `trajes-coucou.test.ts`) con márgenes negativos, y la caja no se mueve. El SVG
  de reserva del icono va **sin traje** (solo se ve mientras carga el motor). Lo
  lleva donde Tenti se toca y **nunca dentro de un botón o un enlace** (la misma
  regla, `DENTRO_DE_UN_CONTROL`): fuera, sin otra lista, los botones de IA de
  salud. El fundador fuerza cualquiera o lo quita en SU navegador desde
  `/interno/tenti` («En este navegador, el panel lleva», localStorage
  `tenti-traje`), donde está también la hoja de seis vistas de `sheet.html` para
  compararla con la referencia; ningún estudio tiene dónde tocarlo.
- **Nunca**: marca blanca (portal, /reservar, widget, kiosko, correos a socias),
  soporte (WhatsApp, ayuda: «te responde una persona, no una IA»), pantallas de
  dinero (Cobros, Caja, cierre, facturas…) ni junto a lo que redacta un modelo
  (el Contrato, las filas del Centro de Control, el resultado de una adaptación
  o de una nota). En la web comercial se propone, no se pone.
  ⚠️ **Excepción del fundador (11-nov-2026): el botón de ayuda de la esquina es UNO solo y lleva a
  Tenti dentro** (`components/ayuda/ayuda-del-panel.tsx`, `panel-ayuda.tsx`): es el icono del botón
  y de la pestaña «Tentare» (el asistente, con su chat), nunca junto a un cobro (en Cobros, Caja…
  el botón lleva el icono sobrio) y **nunca en «Mensajes»**, que es la persona: el WhatsApp y el
  formulario van sin mascota. Antes eran dos botones apilados («no deben de estar los 2 separados»).
  ⚠️ El veredicto del día SÍ lleva a Tenti desde el 5-oct (fundador: en lugar
  del anillo; el veto de «la IA que te habla» cae con el asistente), pero
  nunca junto a un cobro: si aprobar el mensaje cobra, `estadoDelVeredicto`
  devuelve `null` y no hay cara, ni pensando.

<!-- verified-notes -->
