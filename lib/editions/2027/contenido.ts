// ─────────────────────────────────────────────────────────────────────────────
// Tentare Editions · 2027 — «Conecta a tu cliente». El contenido.
//
// ⚠️ Nada de esto es una promesa: cada novedad está DESPLEGADA en main y comprobada contra el código, sus pruebas y las
// migraciones (auditoría del 21-dic-2026, repasada entera el 26-dic-2026; registro en docs/editions/2027-verificacion.md).
// `fuente` dice de dónde sale (PR, commit o versión del changelog). Si algo deja de ser verdad, se corrige aquí antes de publicar.
//
// Fuera a propósito (no está operativo para los estudios o está congelado): reservas y pago por WhatsApp (apagado, pendiente
// de Meta), el editor de la página de reservas (apagado), Tentare Payments (en pruebas), Tentare Manager como app del App
// Store (espera a TestFlight; lo que sí está es su web móvil), Wallet, IA con datos de salud, Network, Kiosko y el acuerdo
// de encargo (preparado, sin activar).
//
// Tres listas que no se mezclan: `lanzamientos` (lo que antes no existía), `ademas` (mejoras de lo que ya había) y
// CORRECCIONES_2027 (lo que fallaba y ya no). Cubre lo publicado desde la edición anterior (Invierno 26, 23-nov-2026).
// ─────────────────────────────────────────────────────────────────────────────

/** Quién lo tiene y cómo. Se enseña tal cual en cada novedad: nunca se vende como automático algo que hay que activar. */
export type Disponibilidad =
  | { tipo: 'todos' }
  | { tipo: 'app-store' }
  | { tipo: 'activa'; donde: string }
  /** En pruebas con algunos estudios: el resto no lo tiene. */
  | { tipo: 'beta'; donde: string }
  /** Todavía no está. Se dice para que nadie lo busque; no cuenta como novedad. */
  | { tipo: 'proximamente'; donde: string };

/** Dónde se usa. */
export type Dispositivo = 'iphone' | 'app-web' | 'web' | 'widget' | 'panel' | 'manager';

/** Qué pieza visual acompaña a una novedad (components/editions/2027/visuales.tsx). */
export type Visual =
  | 'app-inicio'
  | 'app-capturas'
  | 'demo-buscador'
  | 'demo-amigas'
  | 'constancia'
  | 'crear-clase'
  | 'manager'
  | 'membresias'
  | 'reglas-cuota'
  | 'rendimiento'
  | 'demo-autopilot'
  | 'demo-apariencia'
  | 'demo-firma';

export interface Novedad {
  /** Ancla: /editions/2027#<id>. */
  id: string;
  titulo: string;
  /** El beneficio, en una o dos frases. */
  texto: string;
  /** Lo que cambia en concreto (solo en los lanzamientos grandes). */
  puntos?: string[];
  disponibilidad: Disponibilidad;
  en: Dispositivo[];
  /** Solo si no está entero en todos los planes: qué entra en cada uno. */
  plan?: string;
  /** Matiz honesto que no cabe en el texto (condiciones, dispositivos). */
  nota?: string;
  visual?: Visual;
  /** La guía que lo explica: `categoria/articulo` de /ayuda. */
  ayuda?: string;
  /** La pantalla del panel donde se usa o se activa. */
  accion?: string;
  /** PR, commit o versión del changelog de la que sale. */
  fuente: string;
}

export interface Capitulo {
  id: string;
  numero: string;
  /** Nombre del capítulo en la barra (corto). */
  nombre: string;
  /** El titular grande del capítulo. Lo que va entre *asteriscos* se compone en la serifa cursiva. */
  titular: string;
  entradilla: string;
  /** Color del capítulo (de la paleta «amanecer» de la edición). */
  tono: 'albaricoque' | 'cielo' | 'rosa' | 'salvia' | 'arena' | 'sol' | 'lavanda' | 'tinta';
  lanzamientos: Novedad[];
  ademas: Novedad[];
}

export const CAPITULOS_2027: Capitulo[] = [
  {
    id: 'en-su-bolsillo',
    numero: '01',
    nombre: 'En su bolsillo',
    titular: 'Tu estudio, en el bolsillo de *cada cliente*.',
    entradilla: 'Tentare ya está en el App Store. Tus clientes descargan una sola app, entran con su cuenta y llegan a tu estudio, con tu marca.',
    tono: 'albaricoque',
    lanzamientos: [
      {
        id: 'tentare-en-el-app-store',
        titulo: 'Tentare, en el App Store',
        texto: 'Una sola app para iPhone, gratis, que sirve para todos los estudios que usan Tentare. Tu cliente entra con su cuenta de siempre y aterriza en tu estudio.',
        puntos: [
          'Avisos de verdad en el móvil: su reserva, su clase, su plaza.',
          'Entrar con Apple, y Face ID para abrir la app si quiere.',
          'Su próxima clase en un widget de la pantalla de inicio, y Siri se la dice (con iOS 16 o posterior).',
          'La clase, al calendario del iPhone con un toque (en versiones anteriores a iOS 17, con un archivo de calendario).',
          'Al enseñar su código QR, el brillo se sube solo.',
        ],
        disponibilidad: { tipo: 'app-store' },
        en: ['iphone'],
        visual: 'app-inicio',
        ayuda: 'portal/descargar-la-app',
        fuente: 'App Store: «Tentare» 1.0.1 (4 y 11-dic-2026) · ios/ · #2487 #2488 #2491 #2587 #3002',
      },
      {
        id: 'la-nueva-app-de-tus-clientes',
        titulo: 'La nueva app de tus clientes',
        texto: 'Rehecha de arriba abajo: un Inicio con lo que toca hoy, la semana entera de un vistazo y cada clase con su instructor y las plazas que quedan.',
        puntos: [
          'Clases por semana, con «Hoy» siempre a mano.',
          'Mis membresías: lo que tiene, lo que le queda y cuándo se renueva su cuota.',
          'Mensajes con tu estudio en una sola bandeja.',
          'Si sale una versión nueva mientras la usa, se recarga sola en vez de quedarse en blanco.',
        ],
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        visual: 'app-capturas',
        ayuda: 'app/que-ve-una-alumna',
        fuente: '#3195 · #3176 · #3177 · 125fb7242 · 7702559d2',
      },
      {
        id: 'reservar-y-pagar-en-una-pantalla',
        titulo: 'Reservar y pagar, en una sola pantalla',
        texto: 'Elegir la clase, pagarla y tener la plaza ya no son tres pasos. Tarjeta y Apple Pay a la vista, y si la clase está llena, la lista de espera le dice antes si tendrá que aceptar la plaza.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        nota: 'Para estudios que cobran online con Stripe. Apple Pay, en clases sueltas y bonos, en los dispositivos que lo admiten.',
        ayuda: 'pagos/conectar-stripe',
        fuente: '#3191 · 225af7c0d · ce05cdd8b · bbda32b5e',
      },
    ],
    ademas: [
      {
        id: 'app-iphone-y-app-web',
        titulo: 'Dos formas de llevarte encima',
        texto: 'En el iPhone, la app Tentare, con widget, Siri y Face ID. En cualquier móvil, también Android, la app web con el nombre y el icono de tu estudio: se añade a la pantalla de inicio y admite avisos.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        ayuda: 'portal/descargar-la-app',
        fuente: 'app/portal/[slug]/manifest.webmanifest · capacitor.config.ts · lib/nativo/puente.ts',
      },
      {
        id: 'clases-online',
        titulo: 'Clases online, también en su bolsillo',
        texto: 'Vídeos, programas y directos con reserva de plaza para tus clientes, según su plan. Ver un vídeo no gasta sesiones de su bono.',
        disponibilidad: { tipo: 'activa', donde: 'Clases online → Mostrar «On Demand» en la app de tus clientes' },
        en: ['iphone', 'app-web'],
        ayuda: 'app/clases-online',
        accion: '/ondemand',
        fuente: '6a376f936 · 052b400e3 · c3352eb2b',
      },
      {
        id: 'bandeja-de-mensajes',
        titulo: 'Una bandeja que se lee de un vistazo',
        texto: 'En la app Tentare, tus clientes ven cada conversación con su estudio: el último mensaje, la hora y lo que queda sin leer.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        fuente: 'bfe12a4e1',
      },
      {
        id: 'cambiar-correo-y-contrasena',
        titulo: 'Su correo y su contraseña, sin llamarte',
        texto: 'Tu cliente cambia su contraseña desde la app. En la app Tentare cambia también su correo, y lo confirma con un código.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        fuente: '#3154 · app/app/(global)/cuenta/datos/page.tsx',
      },
      {
        id: 'borrar-su-cuenta',
        titulo: 'Su cuenta, en sus manos',
        texto: 'Desde la propia app puede descargar sus datos o borrar su cuenta de Tentare, como pide Apple y como pide el RGPD.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        fuente: '#2512 · #2589',
      },
    ],
  },
  {
    id: 'te-encuentran',
    numero: '02',
    nombre: 'Te encuentran',
    titular: 'Que te descubra quien *todavía no te conoce*.',
    entradilla: 'En la web y en la app, quien busca clase te encuentra. Y quien te sigue, ya es tu cliente.',
    tono: 'cielo',
    lanzamientos: [
      {
        id: 'estudios-por-ciudad-y-disciplina',
        titulo: 'Un buscador de estudios en la web, sin cuenta',
        texto: 'En tentare.app/estudios cualquiera busca por ciudad o provincia y por disciplina: Pilates Reformer, Mat, Yoga o Barre. Ve tu foto, tu dirección y tus clases, y entra en tu ficha.',
        disponibilidad: { tipo: 'todos' },
        en: ['web'],
        nota: 'Salen los estudios con dirección, instructor y clases, y primero los que tienen un plan de pago.',
        accion: '/configuracion?tab=marca',
        fuente: '#3332 · app/estudios/page.tsx · lib/descubrir/portal.ts',
      },
      {
        id: 'buscador-de-estudios',
        titulo: 'Y otro dentro de la app',
        texto: 'Buscan por el nombre del estudio, la ciudad o el nombre de la clase (escriben «Reformer» o «Yoga»), sin preocuparse por las tildes ni el orden. En el iPhone, también por cercanía. Y llegan a tu ficha, con tus clases.',
        puntos: [
          'Solo salen estudios con dirección, equipo y clases: nada de fichas vacías.',
          'Viene encendido: lo apagas en Configuración → Mi app → Salir en el buscador de la app.',
          'Tu ficha enseña tu foto, tu horario y cómo reservar.',
        ],
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        visual: 'demo-buscador',
        accion: '/configuracion?tab=marca',
        fuente: '1c87e60ea · 4e215fbbe · 1cbe19e71 · components/configuracion/buscador-en-la-app.tsx',
      },
      {
        id: 'seguir-a-tu-estudio',
        titulo: 'Seguirte es empezar a ser cliente',
        texto: 'En tu ficha dentro de la app Tentare, «Seguir y darme de alta» convierte a esa persona en cliente de tu estudio con su misma cuenta. Antes de pulsar, la app le dice qué datos recibes y que acepta tus condiciones.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        fuente: '#3180',
      },
    ],
    ademas: [
      {
        id: 'mapa-al-reservar',
        titulo: 'Sabe llegar antes de reservar',
        texto: 'Al reservar en tu página, tu cliente ve en el mapa dónde está la sala y abre la ruta con «Cómo llegar».',
        disponibilidad: { tipo: 'todos' },
        en: ['web', 'widget', 'iphone', 'app-web'],
        nota: 'En tu web y en el widget sale en la pantalla donde se paga la clase; en la app, al reservar cualquiera. Si la dirección no se puede situar, aparece escrita, con su pin.',
        accion: '/configuracion',
        fuente: '#3317 · components/reserva/ficha-clase-momence.tsx · e2e/reservar-pago-kit.spec.ts',
      },
      {
        id: 'correo-reserva-confirmada',
        titulo: 'Reserva confirmada, también en su correo',
        texto: 'Quien reserva desde tu web recibe un correo con la clase, la hora, la dirección y el plazo para cancelar.',
        disponibilidad: { tipo: 'todos' },
        en: ['web', 'widget'],
        nota: 'Lo apagas en Configuración → Cómo me comunico → Correos automáticos.',
        accion: '/configuracion?tab=comunicacion&abrir=correos-automaticos',
        fuente: '#3317 · lib/reservas/cola-confirmacion.ts · migración 20261223200000',
      },
      {
        id: 'tu-ficha-en-buscadores',
        titulo: 'Tu ficha, lista para Google y las IA',
        texto: 'Si tu página de reservas es pública y tu estudio sale en el buscador de la app, tiene también su ficha en tentare.app/estudios. Los buscadores la indexan cuando el estudio ya está en marcha: clases, reservas recientes y al menos tres clientes.',
        disponibilidad: { tipo: 'todos' },
        en: ['web'],
        ayuda: 'portal/ocultar-tu-pagina',
        fuente: 'cab3f54c0 · d2dd4300a',
      },
    ],
  },
  {
    id: 'comunidad',
    numero: '03',
    nombre: 'Comunidad',
    titular: 'Más que clientes: *una comunidad*.',
    entradilla: 'Ir a clase ya no es algo que se hace a solas. En la app se encuentran, se invitan y se animan, dentro de tu estudio.',
    tono: 'rosa',
    lanzamientos: [
      {
        id: 'amigas',
        titulo: 'Amigas, dentro de tu estudio',
        texto: 'Cada cliente tiene su nombre de usuario para encontrar a sus amigas del estudio e invitarlas a una clase que ya ha reservado. Ellas se apuntan reservando, o contestan «No puedo» desde la app.',
        puntos: [
          '«Quién va» y compartir sus clases, solo si cada persona lo enciende.',
          'Bloquear y reportar, con la revisión de tu estudio.',
          'Tú puedes apagarlo para todo el estudio.',
        ],
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        visual: 'demo-amigas',
        ayuda: 'app/comunidad',
        accion: '/configuracion?tab=motivacion',
        fuente: '#3073 · 57a3263a9 · migraciones amigas_en_la_app, invitaciones_clase',
      },
      {
        id: 'constancia',
        titulo: 'La constancia, por fin a la vista',
        texto: 'Cada clase a la que va suma: a su nivel —con títulos que se desbloquean, como «Sunday Reset» o «In My Era»—, a su objetivo personal y al reto de constancia del mes. Venir se convierte en un hábito que se ve.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web'],
        nota: 'Cuenta la asistencia registrada. La clasificación del reto es voluntaria, para mayores de 18 y a partir de ocho personas apuntadas; la apagas con «Amigas en la app». El objetivo personal va dentro de «Tu progreso», que puedes quitar del Inicio.',
        visual: 'constancia',
        ayuda: 'app/que-ve-una-alumna',
        fuente: '85d3e4bdb · migraciones objetivos_personales, ranking_constancia, perfil_global',
      },
    ],
    ademas: [
      {
        id: 'feed-del-estudio',
        titulo: 'El Feed de tu estudio',
        texto: 'Lo que publicas para todos tus clientes llega al Feed de su app, junto a lo de los otros estudios a los que van.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web', 'panel'],
        ayuda: 'app/comunidad',
        accion: '/comunidad',
        fuente: '#3177',
      },
      {
        id: 'valoraciones',
        titulo: 'Valoraciones que cuentan de verdad',
        texto: 'Una valoración por cliente, tipo de clase e instructor, desde la app o el correo. La nota se publica cuando la respaldan al menos cinco clientes distintos, con los meses ya cerrados.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web', 'panel'],
        fuente: '36c6fb610 · migración valoraciones_una_por_combinacion',
      },
      {
        id: 'resenas-con-premio',
        titulo: 'Reseñas con premio',
        texto: 'Pon el enlace de tu página de reseñas y, si quieres, regala un descuento a quien valore una clase.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Cómo me comunico → Reseñas y premio' },
        en: ['iphone', 'app-web', 'panel'],
        accion: '/configuracion?tab=comunicacion&abrir=resenas-y-premio',
        fuente: 'Changelog 1.20',
      },
    ],
  },
  {
    id: 'tu-dia-a-dia',
    numero: '04',
    nombre: 'Tu día a día',
    titular: 'Tu día a día, *con menos pasos*.',
    entradilla: 'Crear una clase, repetirla todo el trimestre o pasar lista ya no te roba la tarde.',
    tono: 'salvia',
    lanzamientos: [
      {
        id: 'crear-clase-en-una-pagina',
        titulo: 'Crear una clase, en una sola página',
        texto: 'Eliges el tipo y ves lo que trae. La repites cada semana, cada dos, cada mes o cada las semanas que quieras, hasta una fecha, un número de clases o sin fin, y antes de confirmar ves las fechas que se saltan.',
        puntos: [
          'Un solo formulario para la clase suelta y la que se repite.',
          'Si algo choca, lo ves fecha a fecha. Y puedes cambiar o cancelar toda la serie.',
          'Clases fijas con su tope por tipo.',
          'Quien tiene cuota pide su clase fija desde la ficha de la clase, en la app.',
        ],
        disponibilidad: { tipo: 'todos' },
        en: ['panel', 'iphone', 'app-web'],
        visual: 'crear-clase',
        ayuda: 'reservas/crear-una-clase',
        accion: '/calendario',
        fuente: '05a1762f7 · 090f46fa2 · a48270f61 · 991b69048 · #3209 · #3272',
      },
      {
        id: 'check-in-con-un-escaneo',
        titulo: 'Check-in con un escaneo',
        texto: 'Tu cliente enseña su código QR y lo escaneas desde el móvil, con el botón de escanear del panel o de Tentare Manager, la web móvil para tu equipo. Asistencia marcada, sin listas de papel.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web', 'panel', 'manager'],
        nota: 'Lo apagas en Configuración → Cómo reservan mis clientes → Asistencia y acceso.',
        ayuda: 'instructores/la-app-de-tus-instructoras',
        accion: '/calendario/pase',
        fuente: '311925146 · #3088 · #3230',
      },
      {
        id: 'tentare-manager',
        titulo: 'Tentare Manager, distinto para cada persona',
        texto: 'La web móvil de tu equipo cambia según quién entra. No hay nada que instalar: se abre en el navegador del móvil.',
        puntos: [
          'Propietario: el día, el equipo, los cobros y los informes.',
          'Recepción: llegadas, escáner de QR y modo puerta con PIN.',
          'Instructor: sus clases, sus clientes, su fichaje y sus ausencias.',
        ],
        disponibilidad: { tipo: 'todos' },
        en: ['manager'],
        nota: 'Gerencia ve lo mismo que el propietario, salvo los ingresos. Es una web: Tentare Manager no está en el App Store.',
        visual: 'manager',
        ayuda: 'instructores/la-app-de-tus-instructoras',
        fuente: '#3230 · #3349 · #3365 · #3374 · lib/gestion/actor-reglas.ts',
      },
    ],
    ademas: [
      {
        id: 'pasar-lista',
        titulo: 'Pasar lista en la puerta',
        texto: 'Se toca el nombre y queda «Asistió». Ves quién falta por marcar y quién queda sin comprobar.',
        disponibilidad: { tipo: 'todos' },
        en: ['manager', 'iphone', 'app-web'],
        ayuda: 'instructores/la-app-de-tus-instructoras',
        fuente: '#3225 · lib/asistencia/lista-clase.ts',
      },
      {
        id: 'lista-de-espera-honesta',
        titulo: 'Una lista de espera que avisa antes',
        texto: 'Antes de apuntarse, sabe si cuando quede una plaza tendrá que aceptarla.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web', 'web'],
        ayuda: 'reservas/lista-de-espera',
        fuente: 'bbda32b5e',
      },
      {
        id: 'panel-nuevo',
        titulo: 'Un panel nuevo, también en el móvil',
        texto: 'Menú oscuro con tus módulos, contenido en un lienzo claro y los mismos botones en todas partes. Y un Inicio móvil más ligero.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        accion: '/dashboard',
        fuente: 'Changelog 1.20 · #3088',
      },
    ],
  },
  {
    id: 'membresias-y-pagos',
    numero: '05',
    nombre: 'Membresías y pagos',
    titular: 'Cobrar bien también es *cuidar*.',
    entradilla: 'Membresías, bonos y cuotas en un solo sitio, con reglas que pones tú y cobros que se explican solos.',
    tono: 'arena',
    lanzamientos: [
      {
        id: 'membresias',
        titulo: 'Todo lo contratado, en una sola sección',
        texto: 'Membresías junta tu catálogo y lo que tiene cada cliente: estado, saldo, próximo cobro y si debe algo. Asignar, cambiar de cuota, regalar una cortesía o cobrar la matrícula se hace en un solo paso.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        visual: 'membresias',
        ayuda: 'bonos/membresias-contratadas',
        accion: '/productos',
        fuente: '#3204 · #3192 · #3198',
      },
      {
        id: 'cuotas-con-tus-reglas',
        titulo: 'Cuotas con tus reglas',
        texto: 'Un máximo de clases al mes, sesiones por actividad, si cancelar tarde gasta la clase, baja con preaviso y lista de espera cuando la cuota se llena. Cada cuota, como tú la entiendes.',
        disponibilidad: { tipo: 'activa', donde: 'Membresías → editar la cuota' },
        en: ['panel'],
        visual: 'reglas-cuota',
        ayuda: 'bonos/limite-mensual-de-clases',
        accion: '/productos',
        fuente: 'migraciones limite_mensual_cuotas, cuota_sesiones_por_actividad, cuota_cancelacion_tardia_gasta_clase, mensualidades_espera_capacidad_preaviso',
      },
      {
        id: 'clase-fija-con-cuota-repartida',
        titulo: 'Clase fija, también con la cuota repartida',
        texto: 'Si tu cuota reparte sesiones por actividad, tu cliente puede tener igualmente su clase fija: cada fecha gasta una sesión de su actividad.',
        disponibilidad: { tipo: 'activa', donde: 'Membresías → editar la cuota repartida → Permitir clase fija' },
        en: ['panel'],
        ayuda: 'bonos/plazas-fijas',
        accion: '/productos',
        fuente: '#3307 · migración plaza_fija_con_reparto · components/membresias/editor-tarifa.tsx',
      },
    ],
    ademas: [
      {
        id: 'bono-cuando-la-cuota-se-agota',
        titulo: 'Agota la cuota y sigue viniendo',
        texto: 'Con el tope de la cuota agotado, tu cliente paga esa clase con un bono que haya comprado.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web', 'web', 'panel'],
        accion: '/productos',
        fuente: '#3285 · #3296',
      },
      {
        id: 'recuperaciones-en-la-semana',
        titulo: 'Recuperar dentro de la semana',
        texto: 'Quien cancela a tiempo puede reservar otra clase de esa misma semana. Si no la usa, la pierde: no se acumula.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Cómo reservan mis clientes → Recuperaciones' },
        en: ['panel'],
        ayuda: 'bonos/recuperaciones',
        accion: '/configuracion?tab=reservas',
        fuente: 'Changelog 1.20',
      },
      {
        id: 'recuperar-por-cierre',
        titulo: 'Cierras por festivo, no pierden su clase',
        texto: 'Si cierras por festivo o puente, quien perdió su clase puede recuperarla.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Cómo reservan mis clientes → Recuperaciones → Dar recuperaciones solas al cerrar la semana' },
        en: ['panel'],
        nota: 'Solo en cuotas con límite semanal, y no con «La semana es la ventana».',
        ayuda: 'bonos/recuperaciones',
        accion: '/configuracion?tab=reservas',
        fuente: '#3245 · migración recuperaciones_automaticas',
      },
      {
        id: 'pausar-una-membresia',
        titulo: 'Pausar sin perder a nadie',
        texto: 'Una membresía se pausa gratis o con una cuota de mantenimiento y, si le pones fecha de vuelta, se reactiva sola ese día.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        ayuda: 'bonos/pausar-la-membresia',
        accion: '/clientas',
        fuente: '#3058',
      },
      {
        id: 'mes-a-mes',
        titulo: 'Quién ha pagado, mes a mes',
        texto: 'En Cobros → Mes a mes ves qué clientes han pagado la cuota de cada mes, y marcas «pagado» ahí mismo.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        ayuda: 'pagos/la-pantalla-de-cobros',
        accion: '/cobros?tab=mes',
        fuente: '5a155b7e3 · 82fc0c205',
      },
      {
        id: 'penalizaciones-a-tu-manera',
        titulo: 'Penalizaciones a tu manera',
        texto: 'Decides desde qué falta se cobra la penalización y las reglas para congelar una cuota.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Cómo reservan mis clientes, y Cobros y facturas' },
        en: ['panel'],
        nota: 'El cargo se cobra con Stripe, y solo a quien tiene una tarjeta guardada.',
        ayuda: 'reservas/no-shows',
        accion: '/configuracion?tab=reservas',
        fuente: 'Changelog 1.20',
      },
    ],
  },
  {
    id: 'crecimiento',
    numero: '06',
    nombre: 'Crecimiento',
    titular: 'Saber qué funciona. *Y repetirlo*.',
    entradilla: 'Tentare te dice qué clientes nuevos llegan por tus campañas, tu página de reservas y tus widgets, y te propone qué hacer, sin enviar nada sin tu permiso.',
    tono: 'sol',
    lanzamientos: [
      {
        id: 'rendimiento',
        titulo: 'Lo que pide tu atención, en un solo sitio',
        texto: 'Resumen, Oportunidades, Autopilot y Campañas viven ahora en la misma sección. Ves cómo va el estudio, quién deja de venir y qué clases tienen hueco, y decides desde ahí.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        plan: 'Resumen y Campañas, en todos los planes. Oportunidades y Autopilot, en Estudio y Cadena, o como complemento de Founding Studio.',
        nota: 'Para propietario y gerencia.',
        visual: 'rendimiento',
        accion: '/rendimiento',
        fuente: '#3229 · #3258 · components/rendimiento/pantalla.tsx · lib/billing/entitlements.ts',
      },
      {
        id: 'campanas-y-autopilot',
        titulo: 'Campañas medidas y un Autopilot que pide permiso',
        texto: 'Cada campaña es un enlace y un QR, y ves las visitas, reservas y clientes nuevos que trae. Autopilot prepara los mensajes y tú los apruebas; solo puede enviar por su cuenta el correo con descuento a quien ha dejado de venir, si lo permites y dentro de tus límites.',
        disponibilidad: { tipo: 'activa', donde: 'Rendimiento → Autopilot, que viene en pausa' },
        en: ['panel'],
        plan: 'Campañas, en todos los planes. Autopilot, en Estudio y Cadena, o como complemento de Founding Studio; lo activa el propietario.',
        visual: 'demo-autopilot',
        accion: '/rendimiento?tab=autopilot',
        fuente: 'Crecimiento F2 y F3 · 8752a0fe0 · 92ce207ab · 518e38a6a · #3229',
      },
      {
        id: 'de-donde-llega-cada-cliente',
        titulo: 'De dónde llega cada cliente nuevo',
        texto: 'Cada campaña tiene su enlace y su QR, y Tentare cuenta cuántas altas trae: tu Instagram o el cartel del escaparate. También ves de dónde vienen las de tu página de reservas y tus widgets.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        accion: '/rendimiento?tab=campanas',
        fuente: 'Crecimiento F1 · c45d81efd · 20b1bcc8d · f72195a62',
      },
    ],
    ademas: [
      {
        id: 'tenti-en-inicio',
        titulo: 'Tenti, en tu Inicio',
        texto: 'Tenti tiene su caja en Inicio: pregúntale por tu estudio. Debajo, solo lo que pide tu atención.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        plan: 'En todos los planes, con un número de consultas al mes según el plan. Para propietario y gerencia.',
        accion: '/dashboard',
        fuente: 'Changelog 1.20 · #3229',
      },
      {
        id: 'deudas-por-whatsapp',
        titulo: 'Recordar una deuda, con el mensaje justo',
        texto: 'Desde Cobros abres tu WhatsApp con el mensaje ya escrito para lo que debe cada cliente. Lo envías tú.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        accion: '/cobros',
        fuente: '9fd82a144 · ce2bc22a8',
      },
      {
        id: 'avisos-y-correos',
        titulo: 'Avisos que llegan, correos que no sobran',
        texto: 'Los avisos en el móvil se ofrecen al reservar y tú decides cuáles se envían. Los correos estrenan diseño, y la petición de valoración no llega además por correo a quien ya la recibe en el móvil.',
        disponibilidad: { tipo: 'todos' },
        en: ['iphone', 'app-web', 'panel'],
        nota: 'Cada cliente tiene que aceptar los avisos en su móvil.',
        accion: '/configuracion?tab=comunicacion',
        fuente: 'Changelog 1.20',
      },
    ],
  },
  {
    id: 'tu-marca',
    numero: '07',
    nombre: 'Tu marca',
    titular: 'Tu marca, de tu web *a su pantalla*.',
    entradilla: 'Tu color, tu estilo y tu letra viajan juntos: de la app de tus clientes a tu página de reservas y a tus widgets.',
    tono: 'lavanda',
    lanzamientos: [
      {
        id: 'apariencia',
        titulo: 'Tu app, con tu color, tu estilo y tu letra',
        texto: 'Eliges el color, el estilo y la tipografía, y lo ves aplicado al momento. Tu página de reservas y tus widgets usan por defecto el mismo diseño que la app; a los widgets puedes darles uno propio.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Mi app → Apariencia de tu app' },
        en: ['iphone', 'app-web', 'web', 'widget'],
        visual: 'demo-apariencia',
        ayuda: 'portal/personalizar-tu-portal',
        accion: '/configuracion/apariencia',
        fuente: '#3178 · #3181 · 535ffda14',
      },
    ],
    ademas: [
      {
        id: 'pagina-de-reservas-a-tu-manera',
        titulo: 'Tu página de reservas, más tuya',
        texto: 'Logo a lo ancho, fotos de actividad grandes, la descripción solo al elegir la clase, sin nombres de instructor o con el filtro en un desplegable. Enciendes lo que quieras.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Mi web' },
        en: ['web'],
        accion: '/configuracion?tab=web',
        fuente: '#3308 · #3314 · components/configuracion/aspecto-pagina-reservas.tsx',
      },
      {
        id: 'apps-e-integraciones',
        titulo: 'Apps e integraciones, en un solo sitio',
        texto: 'Los complementos, las conexiones —Stripe, WhatsApp, Google Calendar, Zoom y más— y la API, para todos los estudios.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        ayuda: 'integraciones/integraciones-disponibles',
        accion: '/apps',
        fuente: 'Changelog 1.20',
      },
      {
        id: 'urban-sports-club',
        titulo: 'Urban Sports Club',
        texto: 'La conexión automática está en beta con estudios elegidos. Mientras llega a los demás, apuntas sus reservas en la clase para no vender dos veces el hueco.',
        disponibilidad: { tipo: 'beta', donde: 'con estudios elegidos' },
        en: ['panel'],
        accion: '/apps/integraciones',
        fuente: 'e45305520',
      },
      {
        id: 'wellhub',
        titulo: 'Wellhub',
        texto: 'La conexión automática todavía no está abierta. Mientras, apuntas sus reservas en la clase y ves en pantalla lo que pide la plataforma.',
        disponibilidad: { tipo: 'proximamente', donde: 'sin fecha todavía' },
        en: ['panel'],
        accion: '/apps/integraciones?pestana=wellhub',
        fuente: 'e45305520',
      },
      {
        id: 'etiquetas-con-color',
        titulo: 'Etiquetas con color',
        texto: 'Tu catálogo de etiquetas para clientes: crea, renombra o junta etiquetas y ponlas desde su ficha.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        ayuda: 'clientes/ficha-de-clienta',
        accion: '/configuracion?tab=altas',
        fuente: 'Changelog 1.20',
      },
      {
        id: 'academy',
        titulo: 'Academy, dentro del panel',
        texto: 'Un curso para conocer Tentare y otro, «Cambiar a Tentare», con once pasos para venir desde otro programa.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        accion: '/primeros-pasos',
        fuente: 'Changelog 1.20',
      },
    ],
  },
  {
    id: 'confianza',
    numero: '08',
    nombre: 'Confianza',
    titular: 'Bajo llave. *Y a la vista*.',
    entradilla: 'Lo que firman tus clientes, quién entra en tu panel y qué datos no salen de donde están.',
    tono: 'tinta',
    lanzamientos: [
      {
        id: 'firma-de-acuerdos',
        titulo: 'Firma de acuerdos, con su plantilla',
        texto: 'Tus clientes firman tus condiciones o tu consentimiento una sola vez o en cada reserva, con una plantilla para cada tipo de clase. Tú ves quién firmó, cuándo, con su trazo y el texto exacto.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Alta de clientes → Firma de acuerdos al reservar' },
        en: ['iphone', 'app-web', 'panel'],
        nota: 'Se firma en la app: quien reserva desde tu web tiene que firmar antes en ella. Lo que apuntas tú desde el panel y las citas no piden firma.',
        visual: 'demo-firma',
        accion: '/configuracion?tab=altas',
        fuente: '#3155 · 3470b23c3 · 8ad370679 · migraciones firma_acuerdos, plantillas_acuerdos',
      },
    ],
    ademas: [
      {
        id: 'usuarios-y-permisos',
        titulo: 'Quién entra, lo decides tú',
        texto: 'En Usuarios y permisos eliges quién entra en el panel, separas el acceso de cada instructor y puedes transferir la propiedad del estudio.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        ayuda: 'configuracion/usuarios-y-permisos',
        accion: '/configuracion/usuarios',
        fuente: '#3260',
      },
      {
        id: 'sesiones-abiertas',
        titulo: 'Tus sesiones, a la vista',
        texto: 'En Mi perfil → Cuenta y seguridad ves dónde tienes la sesión abierta, la cierras a distancia y revisas la actividad.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        accion: '/mi-perfil',
        fuente: '#3261',
      },
      {
        id: 'datos-de-salud',
        titulo: 'Los datos de salud, fuera de la IA',
        texto: 'Las funciones de IA que trabajan con fichas y notas de salud están desactivadas, y Tenti no consulta fichas de salud ni notas de sesión. Los informes de errores ocultan los campos de salud.',
        disponibilidad: { tipo: 'todos' },
        en: ['panel'],
        accion: '/configuracion/proteccion-datos',
        fuente: '#3147 · #3150 · #3170',
      },
    ],
  },
];

/** Lo que fallaba y ya no. Va aparte: arreglar no es lanzar. De la más reciente a la más antigua. */
export interface Correccion { fecha: string; texto: string; fuente: string }

export const CORRECCIONES_2027: Correccion[] = [
  { fecha: '2026-12-25', texto: 'El formulario de tarjeta vuelve a responder dentro del widget de tu web.', fuente: '#3345' },
  { fecha: '2026-12-25', texto: 'Entrar con código tiene ahora un límite de intentos por correo.', fuente: '#3356' },
  { fecha: '2026-12-25', texto: 'Si en un mismo móvil entra otra persona, los avisos de la anterior dejan de llegar.', fuente: '#3355' },
  { fecha: '2026-12-24', texto: 'Un mismo bono ya no puede dejar dos pagos abiertos entre la app y la web.', fuente: '#3342' },
  { fecha: '2026-12-23', texto: 'Si el banco pide confirmar un cobro con tarjeta guardada, queda pendiente y tu cliente lo confirma en su app.', fuente: '#3289' },
  { fecha: '2026-12-22', texto: 'Cobrar un bono en pausa suma las sesiones sin reactivarlo.', fuente: '#3275' },
  { fecha: '2026-12-22', texto: 'La foto de perfil y los marcos de los retos se ven bien y no parpadean al navegar.', fuente: '#3270 · #3276' },
  { fecha: '2026-12-21', texto: 'Una falta sin comprobar no se cobra: si nadie pasó lista, de serie no cuenta como falta.', fuente: '#3220' },
  { fecha: '2026-12-10', texto: 'Si la base de datos responde un momento con un error, Tentare reintenta la lectura antes de enseñar un fallo.', fuente: '9429b5508' },
];

export function todasLasNovedades(capitulos: Capitulo[] = CAPITULOS_2027): Novedad[] {
  return capitulos.flatMap((c) => [...c.lanzamientos, ...c.ademas]);
}

/** Las que ya se pueden usar: lo que se cuenta en la portada. «Próximamente» no es una novedad. */
export function novedadesQueYaEstan(): Novedad[] {
  return todasLasNovedades().filter((n) => n.disponibilidad.tipo !== 'proximamente');
}
