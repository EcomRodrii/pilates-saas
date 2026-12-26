import { defineConfig, devices } from '@playwright/test';

// Suite E2E básica (registro · reserva · pago) sobre la app real.
// El webServer arranca con env dummy de Supabase + E2E_TEST=1 (nunca contra
// producción): la resolución server-side del estudio se siembra vía E2E_TEST
// (lib/studio-seo.ts) y las lecturas/escrituras del navegador se mockean con
// page.route — deterministas y sin tocar datos reales (ver e2e/booking.spec.ts).
// Puerto configurable (E2E_PORT) — CI usa el 3000 por defecto; en local permite
// correr aunque el 3000 esté ocupado por otro dev server.
const PORT = process.env.E2E_PORT ?? '3000';
const BASE_URL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

// En CI la suite se sirve desde el BUILD DE PRODUCCIÓN (`next start`), no desde
// `next dev`. Con `next dev` cada ruta se compila bajo demanda DENTRO del test:
// era el 89% del tiempo de CI (1308s de 1473s) y la fuente de los falsos rojos
// por timeout ya conocidos en este repo. Requiere un `.next` ya construido, que
// en CI llega como artefacto del job de build.
// En local se sigue usando `next dev` por comodidad (sin esperar un build);
// para reproducir CI tal cual:
//
//     npm run build:e2e && E2E_USA_BUILD=1 npx playwright test
//
// ⚠️ `build:e2e` y no `build`, y esto NO es un detalle de estilo. Las variables
// `NEXT_PUBLIC_*` se INCRUSTAN AL COMPILAR, no se leen al arrancar: el
// `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` que este fichero pasa en `webServer.env`
// (más abajo) llega al proceso del servidor, pero el bundle ya se construyó sin
// él y dentro vale `undefined`.
//
// Lo que se ve entonces son 5 rojos en `student-descuento.spec.ts` (y el paso
// de pago de /reservar) que NO corresponden a ningún fallo del producto: la
// hoja de compra cae a «este estudio todavía no tiene los pagos activados»,
// porque `HojaCompra` decide `sinCobro = !stripeAccountId || !publishableKey`.
// En CI no pasa porque el job de build ya lleva la clave en su `env`.
//
// Costó un diagnóstico entero llegar hasta aquí desde «el spec está roto en
// main», así que queda escrito: si esos tests se ponen rojos en local, lo
// primero que hay que mirar es con qué se compiló.
const USA_BUILD = process.env.E2E_USA_BUILD === '1';

// ⚠️ Las pantallas que corren TAMBIÉN en WebKit — la lista es corta a propósito.
//
// El repo documenta como punto ciego que los e2e solo corran en Chromium: una
// API que Chrome resuelve y Safari no pasa verde y falla en el iPad de
// recepción (#565, `BarcodeDetector`), y en #994 se encontraron tres pantallas
// que decían «Copiado» con el portapapeles vacío por lo mismo.
//
// Pero pasar TODA la suite por WebKit dobla el e2e, y este repo peleó su CI de
// 24m36s a 5m44s a base de no hacer eso. El criterio es dónde un fallo solo de
// Safari le pasa a una CLIENTA REAL: `/reservar` es el widget que el estudio
// incrusta en su web y que se abre casi siempre desde un iPhone. Ahí sí se
// paga la segunda pasada.
//
// Se emula un iPhone entero (`devices['iPhone 13']`), no solo el motor: el
// viewport y el táctil forman parte de lo que se está probando.
//
// Para añadir una: que sea PÚBLICA y que su fallo lo sufra alguien de fuera
// del estudio. El panel no entra — se usa desde el iPad de recepción, sí, pero
// ahí hay alguien que puede avisar; una socia con el widget roto se va.
const SPECS_WEBKIT = [
  // El permiso y el registro de APNs: el JS de la app se ejecuta en WKWebView.
  '**/student-push-nativo.spec.ts',
  // La entrada de la app de iOS (/app): la app es la web en un WKWebView, así que
  // ESTE es su motor de verdad. Pública, la sufre la alumna antes de tener nada.
  // Siete tests de unos segundos cada uno con todo mockeado.
  '**/app-entrada.spec.ts',
  // «Descubrir» de la app Tentare: lo mismo, el primer contacto de quien la instala sin estudio.
  '**/app-descubrir.spec.ts', '**/app-gestion.spec.ts', '**/app-capa-global.spec.ts',
  // Tentare Manager: la app del equipo en el móvil (Fase 2, 21-dic-2026), pensada para correr en un WKWebView.
  '**/manager.spec.ts', '**/manager-es-el-panel.spec.ts',
  // Y lo que el equipo escribe desde el móvil, más un recorrido entero por rol. El escáner se queda en Chromium: su
  // cámara falsa es un lienzo.
  '**/manager-por-rol.spec.ts', '**/manager-altas-y-renovar.spec.ts', '**/manager-clase.spec.ts', '**/manager-lista-decidir.spec.ts',
  '**/manager-configuracion.spec.ts', '**/manager-pulido.spec.ts',
  '**/reservar-acoplar-widget.spec.ts',
  // El formulario de contacto del estudio: público, y quien lo sufre roto es
  // alguien de fuera que escribe desde el móvil y, si no le funciona, no insiste.
  '**/widget-contacto.spec.ts',
  // Login y alta: el color que Safari pinta detrás de la hora y de su barra. Cuatro tests cortos, sin nada que mockear.
  '**/acceso-fondo.spec.ts',
  // Misma pantalla y mismo criterio que acoplar-widget: los parámetros del
  // snippet embebido los sufre la visitante de la web del estudio.
  '**/widget-config-params.spec.ts',
  '**/reservar-el-servidor-dice-no.spec.ts',
  // El iframe del widget ENCOGE cuando su contenido encoge (16-oct-2026): lo que
  // se prueba —`body.scrollHeight`, `ResizeObserver` y la raíz sin `100dvh`
  // dentro de un marco de otro origen— es justo lo que un motor resuelve
  // distinto, y el hueco en blanco lo ve la visitante de su web, casi siempre
  // en un iPhone. Coste medido sumando por test (ver el PR).
  '**/reservar-embed-encoge.spec.ts',
  // El estilo de los widgets en la web del estudio (Fase B del constructor):
  // lo ve la visitante de su web, casi siempre desde un iPhone, y lo que mira
  // es justo lo que cambia de un motor a otro —fondo transparente sobre la web,
  // `color-scheme` de la raíz, variables en línea desde el primer fotograma—.
  // Coste: medirlo sumando por test en los artefactos `timings-*`, no con el
  // reloj del run entero.
  '**/reservar-estilo-web.spec.ts',
  // El botón del popup en la web del estudio (Fase D del constructor): lo ve
  // la visitante de su web desde el iPhone, y lo que se prueba —CORS, una
  // regla `<style>` y variables CSS con respaldo— es justo lo que un motor
  // puede resolver distinto. Mismo criterio de coste que el de arriba.
  '**/widget-popup-boton-vivo.spec.ts',
  // La integración sin marco con el estilo de sus widgets (Fase E): vive en el
  // DOM de la web del estudio, la mira su visitante desde el iPhone, y lo que
  // prueba —fuentes de otro origen con CORS, `color-scheme` dentro del shadow,
  // el POST con preflight— es justo lo que cambia de un motor a otro. Mismo
  // criterio de coste que los dos de arriba.
  '**/widget-nativa-estilo.spec.ts',
  // El código del widget por ID: la nativa pide lo publicado con un GET de otro
  // origen antes de montarse, y el iframe llega por un 307. Lo sufre la
  // visitante de la web del estudio, y el que un motor siga la redirección o
  // el fetch con CORS igual que otro es justo lo que no se puede dar por hecho.
  // Tres tests; mismo criterio de coste que los de arriba.
  '**/widget-codigo-por-id.spec.ts',
  // Entrar desde la nativa (16-oct-2026): la web del estudio abre una ventana de
  // Tentare en otro SITIO y hablan por `window.opener` + `postMessage`, que es
  // justo lo que cada motor resuelve distinto (y lo que se rompe en Safari si se
  // abre después de un `await`). La sufre quien quiere reservar desde el iPhone.
  // Cinco tests: en local, con la máquina cargada, ~24-35 s de trabajo en Chromium y
  // ~65 s en WebKit (sumando por test). En CI, medirlo en los `timings-*`.
  '**/widget-nativa-acceso-otro-dominio.spec.ts',
  '**/reservar-vista-mes.spec.ts',
  '**/reservar-citas-movil.spec.ts',
  '**/reservar-selector-fecha-movil.spec.ts',
  '**/network-marketplace-publico.spec.ts',
  // La pantalla de reserva a pantalla completa (Fase 2-4 del rediseño,
  // docs/rediseno-pantalla-reserva-diseno.md): cumple el criterio de sobra —
  // pública, y es el camino de "pagar y reservar sin login previo" que una
  // visitante nueva abre casi siempre desde el enlace del estudio en Instagram
  // o su propia web, o sea Safari de iPhone la primera vez que prueba Tentare.
  '**/reservar-pagar-sin-cuenta.spec.ts',
  // P0.4 (12-oct-2026): el código de descuento en /reservar. Pública y con dinero
  // delante: el botón de pagar tiene que decir lo que cobra Stripe también en el
  // iPhone. Cinco tests, mismo andamiaje que el de arriba.
  '**/reservar-codigo-descuento.spec.ts',
  '**/reservar-pago-confirmacion.spec.ts',
  // El alta pública. Cumple el criterio de arriba de sobra: es PÚBLICA y quien
  // sufre un fallo es alguien de fuera —una propietaria que todavía no es
  // clienta y que, si el formulario no le funciona, no llama: se va a otra
  // plataforma y no nos enteramos. Además llega casi siempre desde el móvil
  // (un enlace de Instagram, un WhatsApp), o sea Safari de iPhone.
  '**/alta-estudio.spec.ts',
  // El alta NUEVA (registro en una pantalla, tras ALTA_NUEVA_REGISTRO): mismo
  // criterio que la de arriba, y además valida mientras se escribe, sugiere el
  // dominio y comprueba el código sola con la sexta cifra, que es justo lo que
  // un teclado de iPhone hace distinto. Coste: sumar por test en `timings-*` (PR).
  '**/alta-nueva-registro.spec.ts',
  // Y con su piel de ahora, con la bienvenida: `inert`, animaciones y la hoja del móvil.
  '**/alta-foco.spec.ts',
  // «Tu primera clase» con el mismo marco: la hora, los días y la hoja sobre el teléfono.
  '**/primera-clase-foco.spec.ts',
  // La home nueva (nov-2026): la cabecera de cristal que se encoge al bajar y se alarga al subir, el menú móvil y el héroe a 375 px. Pública,
  // y quien llega desde Google la mira casi siempre en un iPhone; lo que cambia de un motor a otro es justo lo que prueba —el
  // `backdrop-filter`, la rejilla que se pliega (1fr → 0fr), el scroll táctil y el rebote de iOS—. Todo local; el recorrido de enlaces
  // internos se salta solo en este proyecto. Coste: sumar por test en `timings-*` (ver el PR).
  '**/landing-home.spec.ts',

  // ── MEDICIÓN, NO PROPUESTA CERRADA ──────────────────────────────────────
  // Ocho specs de la app de la alumna, añadidos para que CI diga cuánto
  // cuesta y si pasan en WebKit. Elegidos por dónde Safari SÍ se comporta
  // distinto —no por cubrir la app entera, que serían +518 s (+11 % del
  // trabajo de e2e) y la mayor parte en lógica de negocio, donde el motor no
  // cambia nada—:
  //
  //   · la hoja de filtros: `position: fixed` + portal + arrastre
  //   · el `.ics`: descarga, que es comportamiento de plataforma
  //   · los objetivos táctiles y el aislamiento por slug
  //   · el acceso
  //   · los dos que miden PÍXELES sobre foto (degradados y velos se componen
  //     distinto en cada motor)
  //   · la clase en curso, que usa `page.clock`
  //
  // ⚠️ La app de la alumna cumple el criterio escrito arriba: la sufre alguien
  // de FUERA. Una socia con la app rota no lo cuenta — se va. El panel sigue
  // fuera por lo mismo de siempre: ahí hay quien avise.
  //
  // ⚠️ Y que no se venda de más: esto NO habría cazado los dos fallos que
  // encontró el iPhone del fundador (#1867). Uno era un campo que no viajaba
  // —independiente del motor— y el otro el zoom del teclado de iOS, que
  // WebKit de Playwright no simula. Lo que cubre es la otra familia: la de
  // #565 (`BarcodeDetector`) y #994 (el portapapeles diciendo «Copiado» con
  // el portapapeles vacío).
  // El mensaje destacado arriba del inicio (decisión 11A de «Mi app y mi web» v2): lo lee la
  // alumna en su móvil, y lo que prueba —`pre-line` y una palabra larguísima que no puede
  // desbordar— es justo lo que un motor resuelve distinto. Dos tests cortos, todo mockeado.
  // Amigas, On Demand y Perfil: pantallas nuevas que la alumna usa desde el móvil (10-dic-2026).
  '**/student-amigas.spec.ts', '**/app-alumna-on-demand.spec.ts', '**/student-perfil-tarjeta.spec.ts',
  '**/student-mensaje-destacado.spec.ts',
  '**/student-anadir-al-calendario.spec.ts',
  '**/student-cabos.spec.ts',
  '**/student-acceso.spec.ts',
  // El segundo paso de la verificación en dos pasos (4-oct-2026): lo hace la
  // alumna desde su móvil al entrar, con el campo de código (`one-time-code`) y
  // una recarga entera al terminar, justo lo que cambia de un motor a otro.
  // Cinco tests, todos con mocks; su coste sale sumando por test en `timings-*`.
  '**/portal-dos-pasos.spec.ts',
  '**/student-aislamiento.spec.ts',
  '**/student-heroe-sobre-la-foto.spec.ts',
  '**/student-clase-en-curso.spec.ts',
  // Las preguntas del estudio antes de usar la app: es una PUERTA. Si se rompe
  // en Safari no es una pantalla fea, es una alumna que no puede entrar a
  // reservar y no sabe por qué. Siete pruebas cortas (~15 s en Chromium).
  '**/student-preguntas-alta.spec.ts',
  // P04 (5-oct-2026): el enlace de «Compartir esta clase» lo abre la amiga, casi siempre desde su móvil.
  '**/reservar-invitar-a-clase.spec.ts',
  // P11–P13 (5-oct-2026): la fila del horario (qué capa recibe el toque) y la tira de días (Intl, que ya falló en Safari).
  '**/student-horario-reservar-fila.spec.ts',
  '**/student-horario-dia.spec.ts',
  // La salida fija del horario desplazado (iOS, dic-2026): `position: sticky` + zona segura + tocar con el dedo, que cada motor resuelve distinto. Dos pruebas con mocks.
  '**/student-horario-clase-reservada.spec.ts',
  // «Clase fija y bonos, ordenados» (6-oct-2026): Mi plan en sus perfiles, la pestaña «Clase fija», «Lo tuyo» de Inicio
  // y PAGAR un recibo desde Recibos con la hoja de Stripe incrustada (dinero: el Checkout embebido y el `Sheet` que lo
  // monta son justo lo que cada motor resuelve distinto). La sufre la socia desde su móvil. 14 pruebas con mocks.
  '**/student-mi-plan.spec.ts',
  // «Cambiar / Añadir tarjeta» (6-oct-2026): el Checkout incrustado en modo setup dentro de un `Sheet`, en la app que la
  // alumna abre desde su iPhone (en la de iOS, una página de Stripe se iba a Safari). Dinero: guardar la tarjeta de sus
  // cobros. Ocho pruebas con mocks.
  '**/student-cambiar-tarjeta.spec.ts',
  // Las baldosas de Inicio (7-oct-2026): «Chat» es un enlace que se para (`preventDefault`) para abrir la conversación
  // con el estudio y entrar en ella. Lo toca la alumna desde su iPhone, y un toque que se queda en nada no se cuenta.
  // Cuatro pruebas con mocks.
  '**/student-inicio-baldosas.spec.ts',
  // EXCEPCIÓN al criterio de arriba, pedida por el fundador (6-oct-2026): el
  // chat de Tentare es panel, pero lo abrió desde su iPhone y «le das a escribir
  // y se hace zoom, es 0 responsive». Lo que se prueba —anchos que obligan a
  // Safari a encoger la página y campos de menos de 16 px— es justo lo que un
  // motor resuelve distinto. Dos pruebas (claro y oscuro); solo corre aquí.
  '**/asistente-movil.spec.ts',
];

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Los runners de GitHub tienen 4 vCPU y Playwright, por defecto, usa la
  // MITAD (medido: "Running 59 tests using 2 workers"). Sirviendo desde el
  // build ya no hay compilación que sature la CPU — el servidor solo entrega
  // páginas ya construidas — así que en teoría caben los 4.
  //
  // ⚠️ En la práctica, 4 workers en 4 vCPU no dejaban NINGÚN núcleo libre para
  // el propio `next start` (webServer) contra el que pegan los 4 a la vez —
  // el servidor competía por CPU con quien lo estaba probando. Bajo esa
  // saturación, una navegación o transición de estado que normalmente es
  // instantánea podía superar hasta el timeout de TEST completo (30s), no
  // solo el de un `expect` — visto en shards y specs distintos sin relación
  // entre sí (WebKit y Chromium, `alta-estudio`, `portal-bonos-compras`,
  // `portal-clase-detalle-cancelar-recuperacion`), así que no era un bug de
  // ninguno de esos tests. A 3 le queda un núcleo libre para el servidor.
  workers: process.env.CI ? 3 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'webkit-publico',
      use: { ...devices['iPhone 13'] },
      testMatch: SPECS_WEBKIT,
      // ⚠️ Medido en CI (PR #1257, 19-ago): con los 4 workers a tope, un
      // shard que agrupa varios specs de este proyecto renderiza bajo
      // contención de CPU real — una transición SÍNCRONA de React (sin red,
      // sin captcha; `siguiente()` en app/crear-estudio/page.tsx) tardó más
      // de 5s en pintar en 4 pasadas seguidas, siempre en webkit-publico,
      // nunca en chromium con el MISMO test. No es un timeout demasiado
      // corto para lo que tarda la app — es contención del runner al
      // emular un iPhone completo en paralelo. El timeout por defecto de
      // `expect` (5000ms) se queda corto solo aquí; chromium mantiene el
      // default estricto para no esconder regresiones reales ahí.
      expect: { timeout: 15_000 },
    },
  ],
  // Arranca el servidor (build o dev, ver USA_BUILD) si no hay ya uno en el
  // puerto. El env forzado aquí
  // garantiza que la E2E nunca use el backend real: valores dummy (Next no los
  // pisa con .env.local) + E2E_TEST=1 para sembrar el estudio en el servidor.
  webServer: {
    command: USA_BUILD ? `PORT=${PORT} npm run start` : `PORT=${PORT} npm run dev`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      E2E_TEST: '1',
      // La capa nueva va encendida de serie (18-dic-2026). Las e2e del diseño anterior la necesitan apagada; las del
      // diseño nuevo la piden con `?nueva=1` / `localStorage`, que mandan sobre esto.
      // El job `e2e-capa-defecto` del CI la pasa VACÍA para probar el valor de serie (`??`, no `||`: '' se respeta).
      NEXT_PUBLIC_APP_CAPA_GLOBAL: process.env.NEXT_PUBLIC_APP_CAPA_GLOBAL ?? 'off',
      // Plaza fija desde la app: el ajuste lo resuelve el SERVIDOR
      // (`lib/studio-seo.ts`), así que `page.route` no llega. Encendido aquí para
      // que la spec de la alumna pueda pedir plaza y pausa — redundante desde el
      // 22-sep (viene encendido de serie también en producción), se deja porque
      // no hace daño y documenta la intención de esas specs sin depender del default.
      E2E_PLAZA_FIJA_APP: '1',
      // El alta nueva solo con `/crear-estudio?alta=nueva` (lo lee el SERVIDOR,
      // app/crear-estudio/page.tsx): sin el parámetro, el alta de siempre, que es
      // la que prueban alta-estudio y alta-otp. Lo prueba alta-nueva-registro.
      ALTA_NUEVA_REGISTRO: process.env.ALTA_NUEVA_REGISTRO ?? 'parametro',
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://example.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'dummy-anon-key-for-ci',
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? 'dummy-service-role-key-for-ci',
      NEXT_PUBLIC_APP_URL: BASE_URL,
      // ⚠️ Esto sirve para `next dev` (compila bajo demanda y la lee), NO para
      // `E2E_USA_BUILD=1`: ahí el bundle ya está construido y el valor quedó
      // incrustado al compilar. Ver la nota de arriba y `npm run build:e2e`.
      NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? 'pk_test_dummy_e2e_key',
      // Fijo (no derivado de nada secreto de verdad): e2e/portal-preview-home.spec.ts
      // firma su propio token con este mismo valor para probar /portal-preview/[slug]
      // sin pasar por sesión de staff real (que no existe en este entorno dummy).
      HOME_PREVIEW_TOKEN_SECRET: 'e2e-test-home-preview-secret',
      // Tentare Editions: la clave de la vista previa privada, fija y de prueba (no es la de producción). Sin aprobación
      // (`TENTARE_EDITIONS_APROBADAS` vacía), la edición 2027 solo se ve con esta clave. e2e/editions.spec.ts.
      TENTARE_EDITIONS_VISTA_PREVIA: 'e2e-editions-vista-previa-clave-de-prueba-0001',
      TENTARE_EDITIONS_APROBADAS: '',
      // La demo personalizada (/demo): encendida para todos en e2e (el botón de la
      // home se prueba así) y con un secreto fijo para que e2e/demo-personalizada
      // firme su propia sesión y pruebe las rutas reales sin pasar por /iniciar
      // (que necesita una base de datos). Sin clave de Anthropic A PROPÓSITO,
      // aunque la máquina que lance la suite la tenga: el turno de Tenti tiene que
      // caer en su salida de emergencia y nunca llamar a un modelo de verdad.
      DEMO_PERSONALIZADA: 'on',
      SUSTITUCION_TOKEN_SECRET: 'e2e-test-demo-secret',
      ANTHROPIC_API_KEY: '',
      // Deja pasar la marca del estudio si el que lanza la suite la fija (ver
      // `E2E_COLOR_PRIMARIO` en lib/studio-seo.ts). Sin ella, '#1A1A1A'.
      ...(process.env.E2E_COLOR_PRIMARIO ? { E2E_COLOR_PRIMARIO: process.env.E2E_COLOR_PRIMARIO } : {}),
      // El lema y la frase del héroe se resuelven en el SERVIDOR
      // (`lib/studio-seo.ts`), así que `page.route` no llega a ellos. Ahí van
      // PUESTOS por defecto; esto es solo para pisarlos —incluido dejarlos
      // vacíos (`E2E_LEMA=`) para probar el estudio que no los ha escrito—, y
      // por eso se compara contra `undefined` y no por verdadero.
      // ⚠️ El servidor se reutiliza entre corridas (`reuseExistingServer`):
      // para cambiarlos en local hay que matarlo, no basta con reexportar.
      ...(process.env.E2E_LEMA !== undefined ? { E2E_LEMA: process.env.E2E_LEMA } : {}),
      ...(process.env.E2E_FRASE_HEROE !== undefined ? { E2E_FRASE_HEROE: process.env.E2E_FRASE_HEROE } : {}),
      ...(process.env.E2E_FRASE_MANUSCRITA !== undefined ? { E2E_FRASE_MANUSCRITA: process.env.E2E_FRASE_MANUSCRITA } : {}),
      ...(process.env.E2E_SUBTITULO_HEROE !== undefined ? { E2E_SUBTITULO_HEROE: process.env.E2E_SUBTITULO_HEROE } : {}),
    },
  },
});
