// ─────────────────────────────────────────────────────────────────────────────
// Tentare Editions · 2027 — «Conecta a tu cliente». El contenido.
//
// ⚠️ Nada de esto es una promesa: cada novedad está DESPLEGADA en main y comprobada contra el código y las migraciones
// aplicadas en producción (auditoría del 21-dic-2026). `fuente` dice de dónde sale (PR o versión del changelog) para que
// cualquiera pueda comprobarlo. Si algo deja de ser verdad, se corrige aquí antes de publicar.
//
// Fuera a propósito (no está operativo para los estudios o está congelado): reservas y pago por WhatsApp (pendiente de
// Meta), Tentare Payments (en pruebas), Tentare Manager como app del App Store (solo en una rama), Wallet, IA con datos
// de salud, Network, Kiosko y el acuerdo de encargo (preparado, sin activar).
//
// Cubre lo publicado desde la edición anterior (Invierno 26, 23-nov-2026): la versión 1.20 del changelog y todo lo
// desplegado en diciembre.
// ─────────────────────────────────────────────────────────────────────────────

/** Quién lo tiene y cómo. Se enseña tal cual en cada novedad: nunca se vende como automático algo que hay que activar. */
export type Disponibilidad =
  | { tipo: 'todos' }
  | { tipo: 'app-store' }
  | { tipo: 'activa'; donde: string };

/** Qué pieza visual acompaña a una novedad (components/editions/2027/visuales.tsx). */
export type Visual =
  | 'iphone-bloqueo'
  | 'app-capturas'
  | 'demo-reserva'
  | 'demo-buscador'
  | 'demo-amigas'
  | 'constancia'
  | 'demo-repetir'
  | 'demo-checkin'
  | 'membresias'
  | 'reglas-cuota'
  | 'demo-origen'
  | 'demo-autopilot'
  | 'demo-apariencia'
  | 'demo-firma'
  | 'privacidad';

export interface Novedad {
  /** Ancla: /editions/2027#<id>. */
  id: string;
  titulo: string;
  /** El beneficio, en una o dos frases. */
  texto: string;
  /** Lo que cambia en concreto (solo en los lanzamientos grandes). */
  puntos?: string[];
  disponibilidad: Disponibilidad;
  /** Matiz honesto que no cabe en el texto (condiciones, dispositivos). */
  nota?: string;
  visual?: Visual;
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
          'Entrar con Apple, y Face ID para abrir la app si ella quiere.',
          'Su próxima clase en un widget de la pantalla de inicio, y Siri se la dice (con iOS 16 o posterior).',
          'La clase, al calendario del iPhone con un toque (en versiones anteriores a iOS 17, con un archivo de calendario).',
          'Al enseñar su código QR, el brillo se sube solo.',
        ],
        disponibilidad: { tipo: 'app-store' },
        visual: 'iphone-bloqueo',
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
        visual: 'app-capturas',
        fuente: '#3195 · #3176 · #3177 · 125fb7242 · 7702559d2',
      },
      {
        id: 'reservar-y-pagar-en-una-pantalla',
        titulo: 'Reservar y pagar, en una sola pantalla',
        texto: 'Elegir la clase, pagarla y tener la plaza ya no son tres pasos. Tarjeta y Apple Pay a la vista, y si la clase está llena, la lista de espera le dice antes si tendrá que aceptar la plaza.',
        disponibilidad: { tipo: 'todos' },
        nota: 'Para estudios que cobran online con Stripe. Apple Pay, en clases sueltas y bonos, en los dispositivos que lo admiten.',
        visual: 'demo-reserva',
        fuente: '#3191 · 225af7c0d · ce05cdd8b · bbda32b5e',
      },
    ],
    ademas: [
      {
        id: 'clases-online',
        titulo: 'Clases online, también en su bolsillo',
        texto: 'Vídeos, programas y directos con reserva de plaza para tus clientes, según su plan. Ver un vídeo no gasta sesiones de su bono.',
        disponibilidad: { tipo: 'activa', donde: 'Lo activas en Clases online, con «Mostrar On Demand en la app de tus clientes»' },
        fuente: '6a376f936 · 052b400e3 · c3352eb2b',
      },
      {
        id: 'borrar-su-cuenta',
        titulo: 'Su cuenta, en sus manos',
        texto: 'Desde la propia app puede descargar sus datos o borrar su cuenta de Tentare, como pide Apple y como pide el RGPD.',
        disponibilidad: { tipo: 'todos' },
        fuente: '#2512 · #2589',
      },
    ],
  },
  {
    id: 'te-encuentran',
    numero: '02',
    nombre: 'Te encuentran',
    titular: 'Que te descubra quien *todavía no te conoce*.',
    entradilla: 'La app Tentare tiene un buscador de estudios. Quien busca clase te encuentra; quien te sigue, ya es tu cliente.',
    tono: 'cielo',
    lanzamientos: [
      {
        id: 'buscador-de-estudios',
        titulo: 'Un buscador de estudios dentro de la app',
        texto: 'Buscan por nombre, por zona o por disciplina —Reformer, Mat, Yoga…—, con las palabras en el orden que quieran y sin preocuparse por las tildes. Y llegan a tu ficha, con tus clases.',
        puntos: [
          'Solo salen estudios con dirección, equipo y clases: nada de fichas vacías.',
          'Viene encendido: lo apagas en Configuración → Mi app → Salir en el buscador de la app.',
          'Tu ficha enseña tu foto, tu horario y cómo reservar.',
        ],
        disponibilidad: { tipo: 'todos' },
        visual: 'demo-buscador',
        fuente: '1c87e60ea · 4e215fbbe · 1cbe19e71 · components/configuracion/buscador-en-la-app.tsx',
      },
      {
        id: 'seguir-a-tu-estudio',
        titulo: 'Seguirte es empezar a ser cliente',
        texto: 'En tu ficha, «Seguir y darme de alta» la hace cliente de tu estudio con su misma cuenta de Tentare. Antes de pulsar, la app le dice qué datos recibes y que acepta tus condiciones.',
        disponibilidad: { tipo: 'todos' },
        fuente: '#3180',
      },
    ],
    ademas: [
      {
        id: 'tu-ficha-en-buscadores',
        titulo: 'Tu ficha, lista para Google y las IA',
        texto: 'Si tu página de reservas es pública y tu estudio sale en el buscador de la app, tiene también su ficha en tentare.app/estudios, con los datos que entienden los buscadores.',
        disponibilidad: { tipo: 'todos' },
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
        texto: 'Cada cliente tiene su nombre de usuario para encontrar a sus amigas del estudio e invitarlas a una clase. Ellas responden «voy» o «no puedo» desde la app.',
        puntos: [
          '«Quién va» y compartir sus clases, solo si ella lo enciende.',
          'Bloquear y reportar, con la revisión de tu estudio.',
          'Tú puedes apagarlo para todo el estudio.',
        ],
        disponibilidad: { tipo: 'todos' },
        visual: 'demo-amigas',
        fuente: '#3073 · 57a3263a9 · migraciones amigas_en_la_app, invitaciones_clase',
      },
      {
        id: 'constancia',
        titulo: 'La constancia, por fin a la vista',
        texto: 'Cada clase a la que va suma: a su nivel —con títulos que se desbloquean, como «Sunday Reset» o «In My Era»—, a su objetivo personal y al reto de constancia del mes. Venir se convierte en un hábito que se ve.',
        disponibilidad: { tipo: 'todos' },
        nota: 'La clasificación del reto es voluntaria: solo sale quien se apunta, y tu estudio puede apagarla con «Amigas en la app».',
        visual: 'constancia',
        fuente: '85d3e4bdb · migraciones objetivos_personales, ranking_constancia, perfil_global',
      },
    ],
    ademas: [
      {
        id: 'feed-del-estudio',
        titulo: 'El Feed de tu estudio',
        texto: 'Lo que publicas para todos tus clientes llega al Feed de su app, junto a lo de los otros estudios a los que van.',
        disponibilidad: { tipo: 'todos' },
        fuente: '#3177',
      },
      {
        id: 'valoraciones',
        titulo: 'Valoraciones que cuentan de verdad',
        texto: 'Una valoración por cliente, tipo de clase e instructor, desde la app o el correo. La nota se publica cuando la respaldan al menos cinco clientes distintos, con los meses ya cerrados.',
        disponibilidad: { tipo: 'todos' },
        fuente: '36c6fb610 · migración valoraciones_una_por_combinacion',
      },
      {
        id: 'resenas-con-premio',
        titulo: 'Reseñas con premio',
        texto: 'Pon el enlace de tu página de reseñas y, si quieres, regala un descuento a quien valore una clase.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Comunicación → Reseñas y premio' },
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
        texto: 'Eliges el tipo y ves lo que trae. La repites cuatro semanas, tres meses, seis meses o un año, y antes de confirmar Tentare te enseña las fechas que se saltan.',
        puntos: [
          'Un solo formulario para clases y salas.',
          'Clases fijas con su tope por tipo, y la frase que dice cuántas clases cubren.',
          'Tus clientes piden su clase fija desde la app, en Mis reservas.',
        ],
        disponibilidad: { tipo: 'todos' },
        visual: 'demo-repetir',
        fuente: '05a1762f7 · 090f46fa2 · a48270f61 · 991b69048 · #3209',
      },
      {
        id: 'check-in-con-un-escaneo',
        titulo: 'Check-in con un escaneo',
        texto: 'Tu cliente enseña su código QR y tú lo escaneas desde la barra de Tentare Manager, el panel en tu móvil. Asistencia marcada, sin listas de papel.',
        disponibilidad: { tipo: 'todos' },
        visual: 'demo-checkin',
        fuente: '311925146 · #3088',
      },
    ],
    ademas: [
      {
        id: 'lista-de-espera-honesta',
        titulo: 'Una lista de espera que avisa antes',
        texto: 'Antes de apuntarse, sabe si cuando quede una plaza tendrá que aceptarla.',
        disponibilidad: { tipo: 'todos' },
        fuente: 'bbda32b5e',
      },
      {
        id: 'faltas-sin-comprobar',
        titulo: 'Una falta sin comprobar no se cobra',
        texto: 'La penalización por no venir solo se cobra sola si tú lo activas, y de serie «Sin comprobar» (nadie pasó lista) no cuenta como falta.',
        disponibilidad: { tipo: 'todos' },
        fuente: '#3220 · migración asistencia_segura',
      },
      {
        id: 'panel-nuevo',
        titulo: 'Un panel nuevo, también en el móvil',
        texto: 'Menú oscuro con tus módulos, contenido en un lienzo claro y los mismos botones en todas partes. Y un Inicio móvil más ligero.',
        disponibilidad: { tipo: 'todos' },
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
        visual: 'membresias',
        fuente: '#3204 · #3192 · #3198',
      },
      {
        id: 'cuotas-con-tus-reglas',
        titulo: 'Cuotas con tus reglas',
        texto: 'Un máximo de clases al mes, sesiones por actividad, si cancelar tarde gasta la clase, baja con preaviso y lista de espera cuando la cuota se llena. Cada cuota, como tú la entiendes.',
        disponibilidad: { tipo: 'activa', donde: 'En cada cuota, dentro de Membresías' },
        visual: 'reglas-cuota',
        fuente: 'migraciones limite_mensual_cuotas, cuota_sesiones_por_actividad, cuota_cancelacion_tardia_gasta_clase, mensualidades_espera_capacidad_preaviso',
      },
    ],
    ademas: [
      {
        id: 'pausar-una-membresia',
        titulo: 'Pausar sin perder a nadie',
        texto: 'Una membresía se pausa gratis o con una cuota de mantenimiento, y vuelve sola cuando termina la pausa.',
        disponibilidad: { tipo: 'todos' },
        fuente: '#3058',
      },
      {
        id: 'mes-a-mes',
        titulo: 'Quién ha pagado, mes a mes',
        texto: 'Cada cuota con sus meses en fila, y «Marcar pagado» en el mismo sitio.',
        disponibilidad: { tipo: 'todos' },
        fuente: '5a155b7e3 · 82fc0c205',
      },
      {
        id: 'penalizaciones-a-tu-manera',
        titulo: 'Penalizaciones a tu manera',
        texto: 'Decides desde qué falta se cobra la penalización y las reglas para congelar una cuota.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Reservas y Cobros' },
        fuente: 'Changelog 1.20',
      },
      {
        id: 'recuperaciones-en-la-semana',
        titulo: 'Recuperar dentro de la semana',
        texto: 'Quien cancela a tiempo recupera esa misma semana, sin acumular clases.',
        disponibilidad: { tipo: 'activa', donde: 'Viene apagado; lo activas en Configuración → Reservas → Recuperaciones' },
        fuente: 'Changelog 1.20',
      },
    ],
  },
  {
    id: 'crecimiento',
    numero: '06',
    nombre: 'Crecimiento',
    titular: 'Saber qué funciona. *Y repetirlo*.',
    entradilla: 'Tentare te dice de dónde llega cada cliente nuevo, mide tus campañas y te propone qué hacer, sin enviar nada sin tu permiso.',
    tono: 'sol',
    lanzamientos: [
      {
        id: 'de-donde-llega-cada-cliente',
        titulo: 'De dónde llega cada cliente nuevo',
        texto: 'Tus enlaces y tus QR llevan su origen, y Tentare cuenta cuántas altas trae cada uno: tu Instagram, el cartel del escaparate o la web.',
        disponibilidad: { tipo: 'todos' },
        visual: 'demo-origen',
        fuente: 'Crecimiento F1 · c45d81efd · 20b1bcc8d · f72195a62',
      },
      {
        id: 'campanas-y-autopilot',
        titulo: 'Campañas medidas y un Autopilot que pide permiso',
        texto: 'Cada campaña es un enlace y un QR, y ves las visitas, reservas y clientes nuevos que trae. Autopilot escribe a tus clientes dentro de los límites que pones tú —con tu aprobación o en automático—, y deja los días que tú decidas antes de volver a escribir a la misma persona. Los descuentos automáticos vienen apagados.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Mi web → Widgets para tu web; Autopilot viene apagado' },
        visual: 'demo-autopilot',
        fuente: 'Crecimiento F2 y F3 · 8752a0fe0 · 92ce207ab · 518e38a6a',
      },
    ],
    ademas: [
      {
        id: 'tenti-en-inicio',
        titulo: 'Tenti, en tu Inicio',
        texto: 'Cuando terminas la puesta en marcha, Inicio es una conversación para preguntar por tu estudio. Tu resumen sigue a un toque.',
        disponibilidad: { tipo: 'todos' },
        fuente: 'Changelog 1.20',
      },
      {
        id: 'deudas-por-whatsapp',
        titulo: 'Recordar una deuda, con el mensaje justo',
        texto: 'Desde el Centro de Control abres WhatsApp con un mensaje para esa deuda concreta, comprobada al pulsar.',
        disponibilidad: { tipo: 'todos' },
        fuente: '9fd82a144 · ce2bc22a8',
      },
      {
        id: 'bandeja-de-mensajes',
        titulo: 'Una bandeja que se lee de un vistazo',
        texto: 'Cada conversación con su último mensaje, su hora y lo que queda sin leer.',
        disponibilidad: { tipo: 'todos' },
        fuente: 'bfe12a4e1',
      },
      {
        id: 'avisos-y-correos',
        titulo: 'Avisos que llegan, correos que no sobran',
        texto: 'Los avisos en el móvil se ofrecen justo al reservar y tú decides cuáles se envían. Los correos estrenan diseño, y quien recibe el aviso no recibe además el correo.',
        disponibilidad: { tipo: 'todos' },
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
        texto: 'Eliges el color, el estilo y la tipografía, y lo ves aplicado al momento. Tu página de reservas y tus widgets estrenan el mismo diseño que la app.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Mi app' },
        visual: 'demo-apariencia',
        fuente: '#3178 · #3181 · 535ffda14',
      },
    ],
    ademas: [
      {
        id: 'apps-e-integraciones',
        titulo: 'Apps e integraciones, en un solo sitio',
        texto: 'Los complementos, las conexiones —Stripe, WhatsApp, Google Calendar, Zoom y más— y la API, para todos los estudios.',
        disponibilidad: { tipo: 'todos' },
        fuente: 'Changelog 1.20',
      },
      {
        id: 'wellhub-y-urban-sports',
        titulo: 'Wellhub y Urban Sports Club, sin sorpresas',
        texto: 'Antes de conectarlos ves en pantalla —y te llegan por correo— los requisitos de cada plataforma.',
        disponibilidad: { tipo: 'activa', donde: 'En Apps e integraciones → Integraciones de terceros' },
        fuente: 'e45305520',
      },
      {
        id: 'etiquetas-con-color',
        titulo: 'Etiquetas con color',
        texto: 'Tu catálogo de etiquetas para clientes: crea, renombra o junta etiquetas y ponlas desde su ficha.',
        disponibilidad: { tipo: 'todos' },
        fuente: 'Changelog 1.20',
      },
      {
        id: 'academy',
        titulo: 'Academy, dentro del panel',
        texto: 'Un curso para conocer Tentare y otro, «Cambiar a Tentare», con once pasos para venir desde otro programa.',
        disponibilidad: { tipo: 'todos' },
        fuente: 'Changelog 1.20',
      },
    ],
  },
  {
    id: 'confianza',
    numero: '08',
    nombre: 'Confianza',
    titular: 'Bajo llave. *Y a la vista*.',
    entradilla: 'Lo que firman tus clientes, sus datos de salud y la estabilidad del día a día, cuidados como cuidas tu sala.',
    tono: 'tinta',
    lanzamientos: [
      {
        id: 'firma-de-acuerdos',
        titulo: 'Firma de acuerdos, con su plantilla',
        texto: 'Tus clientes firman tus condiciones o tu consentimiento una sola vez o en cada reserva, con una plantilla para cada tipo de clase. Tú ves quién firmó, cuándo, con su trazo y el texto exacto.',
        disponibilidad: { tipo: 'activa', donde: 'Configuración → Alta de clientes → Firma de acuerdos al reservar' },
        visual: 'demo-firma',
        fuente: '#3155 · 3470b23c3 · 8ad370679 · migraciones firma_acuerdos, plantillas_acuerdos',
      },
      {
        id: 'datos-de-salud',
        titulo: 'Los datos de salud, fuera de la IA',
        texto: 'Las funciones de IA no reciben datos de salud salvo activación expresa, los informes de errores los ocultan y la exportación de datos de un cliente incluye sus firmas.',
        disponibilidad: { tipo: 'todos' },
        visual: 'privacidad',
        fuente: '#3147 · #3150 · #3170',
      },
    ],
    ademas: [
      {
        id: 'sin-caidas',
        titulo: 'Un corte momentáneo ya no tumba la app',
        texto: 'Si la base de datos tarda un instante, la app de tus clientes aguanta y se recupera sola.',
        disponibilidad: { tipo: 'todos' },
        fuente: '9429b5508',
      },
    ],
  },
];

export function todasLasNovedades(capitulos: Capitulo[] = CAPITULOS_2027): Novedad[] {
  return capitulos.flatMap((c) => [...c.lanzamientos, ...c.ademas]);
}
