// ─────────────────────────────────────────────────────────────────────────────
// Registro de páginas SEO públicas — FUENTE ÚNICA DE VERDAD.
//
// De aquí salen: el sitemap (app/sitemap.ts), las migas de pan y el JSON-LD de
// cada página, el hub /funcionalidades, el bloque "relacionadas" de cada página
// y los enlaces de producto del footer.
//
// ⚠️ Existe porque ya se perdió una tanda entera: las 7 páginas de
// /comparativa/tentare-vs-* llevaban meses publicadas, con metadata y OG
// propios, y NUNCA estuvieron en el sitemap — se mantenía una lista a mano y
// nadie la actualizó al crearlas. `paginas.test.ts` recorre `app/` y falla si
// aparece una página pública que no esté aquí, de modo que el fallo no puede
// repetirse en silencio.
//
// Sin imports con alias `@/` ni extensiones implícitas: `npm test` corre con
// `node --test --experimental-strip-types`, que no resuelve ninguna de las dos
// cosas. Mismo criterio que lib/nav-config.ts.
//
// Los títulos de las páginas de primer nivel (precios, funcionalidades, soluciones, guías, comparativa, glosario) empiezan por su NOMBRE
// corto y la descripción va después de los dos puntos. Google saca los sitelinks de la marca del título de cada página, y «Precios del
// software para estudios de Pilates y yoga» sale cortado y poco claro frente a «Precios». No se hace en las de detalle.
// ─────────────────────────────────────────────────────────────────────────────

import { LEGAL } from '../legal-info.ts';
import { GUIAS, fechaModificada } from '../recursos/guias.ts';
// meta.ts y no index.ts: este registro llega al cliente (la landing lo usa) y
// index.ts arrastra el texto entero de los artículos.
import { ARTICULOS_META } from '../recursos/articulos/meta.ts';
import { ARTICULOS_BLOG_META } from '../blog/meta.ts';
import { FECHA_PERFIL } from '../blog/autor.ts';
import { fechaArticuloBlog } from '../blog/util.ts';

/**
 * Origen canónico del sitio. **No se escribe aquí**: se deriva de `LEGAL.url`,
 * que es la única definición del dominio en el repo.
 *
 * Tenerlo escrito dos veces es justo lo que produjo la divergencia que este
 * módulo arregla: `LEGAL.url` y este `BASE_URL` decían `https://tentare.app`
 * mientras el sitio se servía en `www.tentare.app`, y cada canonical apuntaba
 * a una URL que redirige. `paginas.test.ts` comprueba que nadie vuelva a
 * escribir el origen a mano en ningún otro sitio.
 */
export const BASE_URL: string = LEGAL.url;

/** Los cuatro grupos de la arquitectura, más el bloque legal. */
export type GrupoSeo = 'home' | 'software' | 'funcionalidades' | 'soluciones' | 'recursos' | 'blog' | 'ayuda' | 'legal';

export interface PaginaSeo {
  /** Ruta absoluta sin dominio y SIN barra final ('/' es la única excepción). */
  path: string;
  /** `<title>` completo de la página. Único en todo el registro. */
  titulo: string;
  /** `meta description`. Única en todo el registro. */
  descripcion: string;
  grupo: GrupoSeo;
  /** Nombre corto: migas de pan, tarjetas del hub y enlaces del footer. */
  etiqueta: string;
  /** Una línea para las tarjetas del hub y del bloque "relacionadas". */
  resumen?: string;
  /** Prioridad del sitemap (0–1). */
  prioridad: number;
  changeFrequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  /**
   * Fecha real de publicación o última revisión del CONTENIDO ('YYYY-MM-DD'),
   * para el `lastModified` del sitemap. Se omite cuando no se sabe: una fecha
   * inventada es peor señal que ninguna — Google la contrasta con lo que ve al
   * rastrear y deja de fiarse del sitemap entero si no cuadra.
   */
  actualizado?: string;
  /**
   * Interlinking. Son paths de ESTE registro (el test lo comprueba), así que un
   * enlace interno no puede apuntar a una página que ya no existe.
   */
  relacionadas?: string[];
}

/** Fecha de publicación del lote de páginas de funcionalidades y /precios. */
const PUBLICADO = '2026-08-11';
/** Lo que entra o se reescribe con la 1.03 (16-sep-2026). */
const ACTUALIZADO_1_03 = '2026-09-16';

// ─── Funcionalidades ─────────────────────────────────────────────────────────
// El orden de este array es el orden del hub /funcionalidades y del footer.

const FUNCIONALIDADES: PaginaSeo[] = [
  {
    path: '/funcionalidades/reservas-online',
    titulo: 'Reservas y pagos para estudios de Pilates y yoga | Tentare',
    descripcion:
      'Tus clientes reservan y pagan desde el móvil, 24/7: bono, clase suelta o cuota, con tarjeta. Reglas por tipo de clase. Empieza gratis.',
    grupo: 'funcionalidades',
    etiqueta: 'Reservas online',
    resumen: 'Reservan solas desde el móvil, con las reglas que tú pongas.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: '2026-10-15',
    relacionadas: ['/funcionalidades/lista-de-espera', '/funcionalidades/cancelaciones-y-politicas', '/funcionalidades/app-para-alumnas', '/funcionalidades/plazas-fijas', '/soluciones/programa-de-gestion-para-estudio-de-pilates'],
  },
  {
    path: '/funcionalidades/lista-de-espera',
    titulo: 'Lista de espera automática para Pilates y yoga | Tentare',
    descripcion:
      'Cuando alguien cancela, la plaza se ofrece sola a la siguiente de la lista, con un plazo de aceptación configurable por tipo de clase. El hueco no se pierde.',
    grupo: 'funcionalidades',
    etiqueta: 'Lista de espera',
    resumen: 'La plaza que se libera se ofrece sola, con plazo para aceptarla.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/reservas-online', '/funcionalidades/cancelaciones-y-politicas', '/funcionalidades/calendario-y-salas', '/funcionalidades/plazas-fijas', '/funcionalidades/automatizaciones-y-avisos'],
  },
  {
    path: '/funcionalidades/calendario-y-salas',
    titulo: 'Calendario de clases, salas y aforo por reformer | Tentare',
    descripcion:
      'Series recurrentes, varias salas y capacidad por reformer, no solo un número de aforo. Una máquina averiada baja la capacidad de esa clase sola.',
    grupo: 'funcionalidades',
    etiqueta: 'Calendario y salas',
    resumen: 'Series, salas y capacidad puesto a puesto, no un número de aforo.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/reservas-online', '/funcionalidades/control-de-asistencia', '/funcionalidades/gestion-de-instructoras', '/funcionalidades/clases-recurrentes', '/soluciones/estudio-de-pilates-reformer'],
  },
  {
    path: '/funcionalidades/gestion-de-instructoras',
    titulo: 'Gestión de instructores de Pilates y yoga | Tentare',
    descripcion:
      'Disponibilidad semanal, vacaciones y bajas, tarifa por hora y liquidación mensual. Y un aviso cuando tu estudio depende demasiado de una sola persona.',
    grupo: 'funcionalidades',
    etiqueta: 'Gestión de instructores',
    resumen: 'Disponibilidad, horas, tarifas y liquidaciones de todo tu equipo.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/sustituciones', '/funcionalidades/calendario-y-salas', '/funcionalidades/informes-y-rentabilidad', '/recursos/cuanto-cobra-una-instructora-de-pilates', '/funcionalidades/control-horario'],
  },
  {
    path: '/funcionalidades/sustituciones',
    titulo: 'Sustituciones de instructores automáticas | Tentare',
    descripcion:
      'Un instructor avisa de que no puede y Tentare busca sustituta, la contacta con tu visto bueno (o sola, en modo autónomo) y avisa a los clientes.',
    grupo: 'funcionalidades',
    etiqueta: 'Sustituciones',
    resumen: 'Tentare busca quién cubre la baja y espera tu sí: candidatas, contacto, escalado y aviso.',
    prioridad: 1,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/gestion-de-instructoras', '/funcionalidades/calendario-y-salas', '/recursos/cubrir-baja-instructora', '/soluciones/estudio-de-yoga'],
  },
  {
    path: '/funcionalidades/bonos-y-membresias',
    titulo: 'Gestión de bonos y cuotas para Pilates y yoga | Tentare',
    descripcion:
      'Bonos de sesiones con caducidad, cuotas mensuales con límites por semana o mes, planes por tipo de clase y plazas fijas con recuperaciones.',
    grupo: 'funcionalidades',
    etiqueta: 'Bonos y membresías',
    resumen: 'Bonos, cuotas con límites de clases, planes por tipo de clase y plazas fijas.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: '2026-12-21',
    relacionadas: ['/funcionalidades/cobros-recurrentes', '/funcionalidades/reservas-online', '/funcionalidades/ficha-de-clienta', '/funcionalidades/plazas-fijas', '/recursos/bonos-de-pilates'],
  },
  {
    path: '/funcionalidades/plazas-fijas',
    titulo: 'Plazas fijas: el sitio semanal de tus clientes | Tentare',
    descripcion:
      'Da a un cliente su plaza en la clase de cada semana y Tentare se la reserva sola. Con pausa para vacaciones y peticiones desde su propia app.',
    grupo: 'funcionalidades',
    etiqueta: 'Plazas fijas',
    resumen: 'Su hueco semanal, reservado solo, con pausa y reglas propias.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: '2026-12-21',
    relacionadas: ['/funcionalidades/bonos-y-membresias', '/funcionalidades/clases-recurrentes', '/funcionalidades/reservas-online', '/soluciones/estudio-de-pilates-reformer'],
  },
  {
    path: '/funcionalidades/clases-recurrentes',
    titulo: 'Clases recurrentes y renovación del horario | Tentare',
    descripcion:
      'Programa las clases que se repiten cada semana, edítalas o cancélalas en bloque y renueva la serie antes de que se acabe, sin crear clases en días de cierre.',
    grupo: 'funcionalidades',
    etiqueta: 'Clases recurrentes',
    resumen: 'Tu horario semanal, con aviso antes de acabarse y renovación sin sorpresas.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: ACTUALIZADO_1_03,
    relacionadas: ['/funcionalidades/calendario-y-salas', '/funcionalidades/plazas-fijas', '/funcionalidades/reservas-online', '/funcionalidades/citas'],
  },
  {
    path: '/funcionalidades/cobros-recurrentes',
    titulo: 'Cobros automáticos y SEPA para Pilates y yoga | Tentare',
    descripcion:
      'Cobro automático con la tarjeta guardada, tres intentos escalonados cuando falla, reembolsos desde el panel y remesa SEPA 19.14 para tu banco de siempre.',
    grupo: 'funcionalidades',
    etiqueta: 'Cobros recurrentes',
    resumen: 'Cobra solo, reintenta lo que falla y avisa cuando toca.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/facturacion', '/funcionalidades/bonos-y-membresias', '/precios', '/funcionalidades/tpv-y-caja'],
  },
  {
    path: '/funcionalidades/facturacion',
    titulo: 'Facturación para estudios de Pilates y yoga | Tentare',
    // ⚠️ Decía «firmada y transmitida a la AEAT» / «enviada a Hacienda», y el
    // envío automático NO está ocurriendo todavía — la propia página lo dice en
    // «Dónde está el límite, dicho claro». Que el título de Google prometa una
    // cosa y la página diga otra es la peor forma de perder la confianza de
    // quien te está evaluando. Aquí solo va lo que hoy es cierto.
    descripcion:
      'La facturación viene encendida: con tu NIF, cada cobro salvo el efectivo genera su factura numerada, y el cierre de año sale listo para tu gestoría.',
    grupo: 'funcionalidades',
    etiqueta: 'Facturación',
    resumen: 'Del cobro a la factura, sin emitirla a mano.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/cobros-recurrentes', '/recursos/facturacion-electronica-verifactu', '/recursos/iva-clases-de-pilates', '/seguridad', '/funcionalidades/cierre-de-ano'],
  },
  {
    path: '/funcionalidades/ficha-de-clienta',
    titulo: 'Ficha de cliente y CRM para Pilates y yoga | Tentare',
    descripcion:
      'Historial, bonos, asistencia y notas de cada cliente en un sitio, con ficha de salud (lesiones y adaptaciones) visible solo para quien debe verla.',
    grupo: 'funcionalidades',
    etiqueta: 'Ficha de cliente',
    resumen: 'Todo lo de cada cliente en una ficha, incluida su ficha de salud.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/automatizaciones-y-avisos', '/funcionalidades/bonos-y-membresias', '/seguridad', '/funcionalidades/citas', '/funcionalidades/clase-de-prueba'],
  },
  {
    path: '/funcionalidades/automatizaciones-y-avisos',
    titulo: 'Automatizaciones y avisos por app, push y email | Tentare',
    // ⚠️ El recuento de esta página se comprobó contra el código antes de
    // escribirla y NO era el que se suponía: los 10 disparadores de
    // `TriggerAutomatizacion` solo se configuran desde /marketing, que está
    // apagado (MARKETING_MODULE_ENABLED=false). Lo que un estudio puede
    // encender hoy son las 6 reglas sugeridas de /automatizaciones: el
    // recordatorio de clase (CLASE_MANANA) ya NO es una de ellas, va de serie
    // para todos los estudios (lib/notificaciones/recordatorio-clase.ts). Encima, los avisos
    // del motor de notificaciones (lib/notifications/catalog.ts), que salen por
    // app, push y email: WhatsApp y SMS se retiraron del motor con Twilio. Sin
    // número de avisos escrito a mano — el «treinta y siete» de antes llegó a 61
    // sin que nadie tocara esta línea.
    descripcion:
      'El recordatorio de clase va de serie. Además, seis reglas que enciendes tú (ausencias, pagos vencidos, altas nuevas) y decenas de avisos por app, push y email.',
    grupo: 'funcionalidades',
    etiqueta: 'Automatizaciones y avisos',
    resumen: 'Seis reglas que trabajan solas y avisos por el canal de cada una.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/ficha-de-clienta', '/funcionalidades/lista-de-espera', '/funcionalidades/cobros-recurrentes', '/funcionalidades/multi-centro'],
  },
  {
    path: '/funcionalidades/informes-y-rentabilidad',
    titulo: 'Informes de rentabilidad y ocupación de clases | Tentare',
    descripcion:
      'Ingresos, ocupación por tipo de clase, retención y el margen de cada clase: lo que pagó cada asistente menos la tarifa real del instructor.',
    grupo: 'funcionalidades',
    etiqueta: 'Informes y rentabilidad',
    resumen: 'Qué clases dan dinero de verdad, clase por clase.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/gestion-de-instructoras', '/funcionalidades/calendario-y-salas', '/funcionalidades/bonos-y-membresias', '/recursos/rentabilidad-estudio-de-pilates', '/funcionalidades/cierre-de-ano'],
  },

  {
    path: '/funcionalidades/cancelaciones-y-politicas',
    titulo: 'Política de cancelación y no-shows para tu estudio | Tentare',
    descripcion:
      'Ventana de cancelación por tipo de clase, qué pasa con el bono y, si quieres, penalización por cancelar tarde o no presentarse, con consentimiento previo.',
    grupo: 'funcionalidades',
    etiqueta: 'Cancelaciones y no-shows',
    resumen: 'Qué pasa con la plaza, con el bono y, si quieres, con el cobro.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/reservas-online', '/funcionalidades/lista-de-espera', '/funcionalidades/cobros-recurrentes', '/recursos/politica-de-cancelacion-de-clases'],
  },
  {
    path: '/funcionalidades/app-para-alumnas',
    titulo: 'App para estudios de Pilates y yoga, con tu marca | Tentare',
    descripcion:
      'Tus clientes reservan, compran y ven su progreso con tu nombre, tu logo y tus colores: desde la app de Tentare en App Store o instalada desde el navegador.',
    grupo: 'funcionalidades',
    etiqueta: 'App de marca',
    resumen: 'Tu estudio en su móvil, con tu nombre y no con el nuestro.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/reservas-online', '/funcionalidades/ficha-de-clienta', '/funcionalidades/bonos-y-membresias', '/funcionalidades/clase-de-prueba'],
  },

  {
    path: '/funcionalidades/control-de-asistencia',
    titulo: 'Control de asistencia en clases de Pilates y yoga | Tentare',
    descripcion:
      'Marca quién vino con el QR de cada cliente o sin hacer nada, y detecta a quien reserva y falla con un riesgo de plantón que pesa lo reciente.',
    grupo: 'funcionalidades',
    etiqueta: 'Control de asistencia',
    resumen: 'Quién vino y quién falló, con o sin escanear nada.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/cancelaciones-y-politicas', '/funcionalidades/calendario-y-salas', '/funcionalidades/ficha-de-clienta', '/recursos/plantilla-control-de-asistencia-pilates', '/funcionalidades/control-horario'],
  },
  {
    path: '/funcionalidades/multi-centro',
    titulo: 'Software para cadenas de centros de Pilates y yoga | Tentare',
    descripcion:
      'Varias sedes con un solo acceso y datos separados, menú compartido por cadena e instructores en varios centros con rol y tarifa propios en cada uno.',
    grupo: 'funcionalidades',
    etiqueta: 'Varias sedes',
    resumen: 'Dos o más centros, con datos separados y un solo acceso.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: PUBLICADO,
    relacionadas: ['/funcionalidades/gestion-de-instructoras', '/precios', '/seguridad'],
  },
  {
    path: '/funcionalidades/control-horario',
    titulo: 'Control horario de instructores de Pilates y yoga | Tentare',
    descripcion:
      'Jornada con entrada y salida, hora real de cada clase y CSV mensual para tu gestoría. Para instructores contratados y autónomos de tu estudio.',
    grupo: 'funcionalidades',
    etiqueta: 'Control horario',
    resumen: 'Jornada, hora real de cada clase y CSV para la gestoría.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: '2026-12-21',
    relacionadas: ['/funcionalidades/gestion-de-instructoras', '/funcionalidades/sustituciones', '/funcionalidades/control-de-asistencia', '/funcionalidades/informes-y-rentabilidad'],
  },
  {
    path: '/funcionalidades/tpv-y-caja',
    titulo: 'TPV y caja para estudios de Pilates y yoga | Tentare',
    descripcion:
      'Vende bonos, clases y productos en el mostrador con efectivo, Bizum, tarjeta o transferencia, y cierra la caja con un arqueo al final del día.',
    grupo: 'funcionalidades',
    etiqueta: 'TPV y caja',
    resumen: 'Cobra en el mostrador y cuadra el cajón al cerrar.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: '2026-12-21',
    relacionadas: ['/funcionalidades/cobros-recurrentes', '/funcionalidades/facturacion', '/funcionalidades/bonos-y-membresias', '/funcionalidades/clase-de-prueba'],
  },
  {
    path: '/funcionalidades/citas',
    titulo: 'Citas y sesiones privadas de Pilates y yoga | Tentare',
    descripcion:
      'Valoraciones, sesiones privadas, fisioterapia y sesiones online con duración, aviso de solape y estados, aparte del calendario de clases.',
    grupo: 'funcionalidades',
    etiqueta: 'Citas',
    resumen: 'Sesiones privadas y valoraciones, aparte de las clases.',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    actualizado: '2026-12-21',
    relacionadas: ['/funcionalidades/calendario-y-salas', '/funcionalidades/reservas-online', '/funcionalidades/gestion-de-instructoras', '/funcionalidades/facturacion'],
  },
  {
    path: '/funcionalidades/cierre-de-ano',
    titulo: 'Resumen de ingresos e IVA para tu gestoría | Tentare',
    descripcion:
      'Base imponible, IVA repercutido y total facturado por trimestre, en CSV o PDF, con envío automático a tu gestoría. Sin Excel, sin presentar impuestos.',
    grupo: 'funcionalidades',
    etiqueta: 'Cierre de año',
    resumen: 'Ingresos e IVA por trimestre, listos para tu gestoría.',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    actualizado: '2026-12-21',
    relacionadas: ['/funcionalidades/facturacion', '/funcionalidades/informes-y-rentabilidad', '/funcionalidades/cobros-recurrentes'],
  },
  {
    path: '/funcionalidades/clase-de-prueba',
    titulo: 'Clase de prueba para estudios de Pilates y yoga | Tentare',
    descripcion:
      'Una clase de prueba por persona nueva, gratis o de pago, con una clase concreta, y el seguimiento de cuántas pruebas acaban comprando.',
    grupo: 'funcionalidades',
    etiqueta: 'Clase de prueba',
    resumen: 'Una prueba por persona nueva y cuántas acaban comprando.',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    actualizado: '2026-12-21',
    relacionadas: ['/funcionalidades/reservas-online', '/funcionalidades/bonos-y-membresias', '/funcionalidades/tpv-y-caja', '/funcionalidades/ficha-de-clienta'],
  },
];

/**
 * Comparativas cuyos datos se volvieron a comprobar en la web pública del
 * competidor el 7-oct-2026 (precios, prueba, permanencia). El resto conserva la
 * revisión del 29-sep-2026: su fecha no se toca sin revisarlas de verdad.
 */
const REVISADAS_7_OCT = new Set<string>(['tentare-vs-bsport', 'tentare-vs-eversports', 'tentare-vs-momence', 'tentare-vs-mindbody', 'tentare-vs-lorari', 'tentare-vs-bonsai', 'tentare-vs-timp']);

// ─── Registro completo ───────────────────────────────────────────────────────

export const PAGINAS: PaginaSeo[] = [
  {
    path: '/desarrolladores',
    titulo: 'API de Tentare: documentación para desarrolladores',
    descripcion: 'Conecta tu estudio con la API v1 de Tentare: autenticación, permisos, sedes, paginación, errores y especificación OpenAPI para crear integraciones.',
    grupo: 'software', etiqueta: 'API y desarrolladores',
    prioridad: 0.6, changeFrequency: 'monthly', actualizado: '2026-12-26',
    relacionadas: ['/funcionalidades', '/seguridad', '/ayuda'],
  },
  {
    // Título y descripción de la home (6-oct-2026): `app/page.tsx` los lee de
    // aquí (`paginaDe('/')`), igual que el sitemap y los tests. Título ≤ 60 y
    // descripción ≤ 155 para que Google no los recorte; la keyword principal
    // («software para estudios de Pilates») va delante y la variante («programa
    // para centros de Pilates») en la descripción, en frase natural. Sin «Nº1»:
    // es una afirmación comparativa y la home habla sin compararse. Antes
    // llevó la coletilla «en Barcelona» (retirada el 2026-09-10, auditoría SEO:
    // la intención local la cubre /network/instructoras/ciudad/barcelona).
    // 7-oct-2026: «de gestión» entra en el título. Search Console (3 meses):
    // «gestión pilates» y «gestión centros de pilates» suman 75 impresiones en
    // las posiciones 45 y 89, mientras «software gestión pilates» ya está en la
    // 2: la palabra que falta en el título es justo la que más se busca. El h1
    // ya decía «Software de gestión para estudios de Pilates». La marca vuelve
    // al final: unos dos de cada tres clics de la home llegan buscando «tentare».
    // 24-dic-2026: entra «Barre» (petición del fundador) y «en España» pasa a decirlo la descripción: los dos no caben en 60 caracteres.
    path: '/',
    titulo: 'Software de gestión para Pilates, Yoga y Barre | Tentare',
    descripcion:
      'Software para estudios de Pilates Reformer, yoga y barre en España: reservas por sala, plazas fijas, bonos, cuotas, cobros y app con tu marca. Empieza gratis.',
    grupo: 'home',
    etiqueta: 'Inicio',
    prioridad: 1,
    changeFrequency: 'weekly',
    relacionadas: ['/funcionalidades', '/precios', '/comparativa', '/soluciones/programa-de-gestion-para-estudio-de-pilates'],
    actualizado: '2026-12-24',
  },
  {
    path: '/precios',
    titulo: 'Precios: software para Pilates, yoga y barre | Tentare',
    descripcion:
      'Sin permanencia: Founding Studio gratis hasta 150 reservas en los últimos 30 días (si pasas, 29 €/mes), Estudio 79 € y Cadena 249 €. Empieza gratis.',
    grupo: 'software',
    etiqueta: 'Precios',
    resumen: 'Tres planes, precio público, sin permanencia y Founding Studio gratis.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: '2026-10-15',
    relacionadas: ['/funcionalidades', '/comparativa', '/funcionalidades/cobros-recurrentes'],
  },
  {
    path: '/funcionalidades',
    titulo: 'Funciones: software para Pilates, yoga y barre | Tentare',
    descripcion:
      'Todo lo que hace Tentare, área por área: reservas, plazas fijas, lista de espera, bonos, membresías, cobros, facturación, app con tu marca, equipo e informes.',
    grupo: 'funcionalidades',
    etiqueta: 'Funcionalidades',
    resumen: 'El mapa completo del producto, área por área.',
    prioridad: 0.9,
    changeFrequency: 'monthly',
    actualizado: '2026-12-25',
    relacionadas: ['/precios', '/comparativa', '/recursos'],
  },
  ...FUNCIONALIDADES,

  // ── Tentare Network — marketplace público de instructoras de Pilates y Yoga ──
  // Rediseño 2026-08: `/network` pasa de ruta bloqueada (buscador privado de
  // la propietaria, movido a /network/buscar) a landing pública del
  // marketplace — ver el comentario sobre PREFIJOS_NO_INDEXABLES más arriba.
  {
    path: '/network',
    titulo: 'Tentare Network: Encuentra tu instructor de Pilates y Yoga',
    descripcion: 'Directorio público de instructores de Pilates y Yoga, por especialidad, ciudad y disponibilidad. El alta de perfiles nuevos está cerrada por ahora.',
    grupo: 'funcionalidades',
    etiqueta: 'Tentare Network',
    resumen: 'El directorio público de instructores de Pilates y Yoga.',
    prioridad: 0.8,
    changeFrequency: 'weekly',
    relacionadas: ['/network/instructoras', '/funcionalidades/sustituciones', '/recursos/como-ser-instructora-de-pilates'],
  },
  // `changeFrequency: 'daily'`: a diferencia del resto del registro (páginas
  // de contenido estático), el listado cambia con cada perfil nuevo
  // publicado. El perfil individual (/network/instructoras/[slug]) y las
  // variantes por ciudad (/network/instructoras/ciudad/[ciudad](/[especialidad]))
  // son dinámicos — no se registran aquí (rutasEstaticas() ya los excluye,
  // mismo criterio que /portal/[slug]) — pero SÍ son indexables: la excepción
  // vive en EXCEPCIONES_INDEXABLES, no aquí.
  {
    path: '/network/instructoras',
    titulo: 'Instructores de Pilates y Yoga | Tentare Network',
    descripcion: 'Encuentra instructores de Pilates y Yoga disponibles cerca de ti. Filtra por especialidad, ubicación y disponibilidad.',
    grupo: 'funcionalidades',
    etiqueta: 'Marketplace de instructores',
    resumen: 'El marketplace de Tentare Network, con filtros reales.',
    prioridad: 0.7,
    changeFrequency: 'daily',
    relacionadas: ['/network', '/funcionalidades/sustituciones'],
  },
  // Registrado tras la auditoría SEO 2026-08-18: ya estaba excepcionada en
  // EXCEPCIONES_INDEXABLES (por eso es rastreable) pero faltaba en este
  // registro, así que no entraba en el sitemap ni en el interlinking —
  // paginas.test.ts lo caza. Prioridad menor que el marketplace: es el
  // punto de conversión, no de descubrimiento.
  {
    path: '/network/crear-perfil',
    titulo: 'Crea tu perfil de instructor | Tentare Network',
    descripcion: 'El alta de perfiles nuevos en Tentare Network está cerrada por ahora. Quien ya tiene perfil puede seguir editándolo.',
    grupo: 'funcionalidades',
    etiqueta: 'Alta de instructor',
    resumen: 'El alta de perfiles nuevos, cerrada por ahora.',
    prioridad: 0.5,
    changeFrequency: 'monthly',
    relacionadas: ['/network', '/network/instructoras'],
  },
  // Términos y privacidad propios de Network (2026-08-30, tras el clon
  // literal de la landing #1482): la relación es de tres partes
  // (instructora↔estudio↔Tentare), distinta de una suscripción SaaS — los
  // /terminos y /privacidad generales no la cubren. `grupo: 'legal'` como
  // el resto de páginas legales, aunque viven bajo /network (route group
  // `(legal)`, no aporta segmento de URL — mismo mecanismo que
  // app/(legal)/).
  {
    path: '/network/terminos',
    titulo: 'Términos y condiciones: Tentare Network',
    descripcion: 'Condiciones de uso de Tentare Network: cómo funciona el contacto entre instructores y estudios, verificación de perfiles y moderación.',
    grupo: 'legal',
    etiqueta: 'Términos de Network',
    prioridad: 0.3,
    changeFrequency: 'yearly',
    relacionadas: ['/network', '/network/privacidad'],
  },
  {
    path: '/network/privacidad',
    titulo: 'Política de privacidad: Tentare Network',
    descripcion: 'Cómo trata Tentare Network los datos de instructores y estudios: qué se publica, qué queda privado y cómo se verifica un perfil.',
    grupo: 'legal',
    etiqueta: 'Privacidad de Network',
    prioridad: 0.3,
    changeFrequency: 'yearly',
    relacionadas: ['/network', '/network/terminos'],
  },

  // ── Ya existían antes de este registro ────────────────────────────────────
  {
    path: '/comparativa',
    // Intención propia (7-oct-2026): el hub de «Tentare frente a cada uno» y la
    // tabla de precios de los 14. La lista editorial («el mejor software…») es de
    // /recursos/mejor-software-para-estudios-de-pilates; antes los dos títulos
    // decían «13 comparados» y competían por la misma búsqueda.
    titulo: 'Comparativa: 13 programas de software para Pilates | Tentare',
    descripcion:
      'bsport, Eversports, Mindbody, TIMP, Lorari, Bonsai y 7 más frente a Tentare: precio publicado, permanencia, app con tu marca y funciones, con fuente y fecha.',
    grupo: 'software',
    etiqueta: 'Comparativa',
    resumen: 'Tentare frente a las trece plataformas con las que más se compara.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: '2026-11-30',
    relacionadas: ['/precios', '/funcionalidades', '/recursos/mejor-software-para-estudios-de-pilates', '/seguridad'],
  },
  // relacionadas y descripcion por competidor: la descripción NO es una
  // plantilla única — cada una es la misma que ya está escrita a mano en su
  // page.tsx (verificada línea a línea el 2026-08-13), porque cada
  // competidor tiene un punto débil distinto y una plantilla genérica se
  // queda corta o sobreclama (p.ej. Lorari/Bonsai no confirman en público
  // dónde alojan los datos, así que su descripción no menciona esa cláusula).
  // Las relacionadas son las dos funcionalidades donde la propia tabla
  // ✓/✗/≈ de esa página marca la diferencia más grande frente a ESE
  // competidor concreto — ver docs/SEO-AI-MASTERPLAN.md §28.
  ...([
    ['tentare-vs-mindbody', 'Mindbody', ['/funcionalidades/cobros-recurrentes', '/seguridad'],
      'Mindbody publica desde 99 € al mes por ubicación; el resto, a consultar. Tentare es gratis hasta 150 reservas en 30 días, sin permanencia. Punto por punto.'],
    ['tentare-vs-bsport', 'bsport', ['/funcionalidades/sustituciones', '/funcionalidades/facturacion'],
      'bsport no publica precios: hay que pedir presupuesto. Compáralo con Tentare (gratis hasta 150 reservas en los últimos 30 días, sin permanencia), función por función.'],
    ['tentare-vs-momence', 'Momence', ['/funcionalidades/cobros-recurrentes', '/funcionalidades/facturacion'],
      'Momence no publica precios: pide hablar con ellos. Tentare es gratis hasta 150 reservas en 30 días, sin permanencia. Cobros y funciones, punto por punto.'],
    ['tentare-vs-timp', 'TIMP', ['/funcionalidades/sustituciones', '/funcionalidades/cobros-recurrentes'],
      'TIMP publica desde 50 €/mes para un profesional (no consta si incluye IVA). Tentare es gratis hasta 150 reservas en 30 días, sin permanencia. Punto por punto.'],
    ['tentare-vs-eversports', 'Eversports', ['/funcionalidades/cobros-recurrentes', '/funcionalidades/facturacion'],
      'Eversports publica desde 33 €/mes (anual) o 41 €/mes (mensual), sin IVA y según reservas. Tentare es gratis hasta 150 reservas en 30 días. Punto por punto.'],
    ['tentare-vs-lorari', 'Lorari', ['/funcionalidades/sustituciones', '/funcionalidades/facturacion'],
      'Lorari: 16 €/mes + IVA mes a mes, o 12 € pagando el año (hasta 50 alumnos). Frente a Tentare (gratis hasta 150 reservas en los últimos 30 días, sin permanencia).'],
    ['tentare-vs-bonsai', 'Bonsai', ['/funcionalidades/facturacion', '/funcionalidades/sustituciones'],
      'Bonsai: plan gratis con un 3 % extra por cobro, o desde 29 €/mes + IVA con pago anual. Tentare es gratis hasta 150 reservas en 30 días, sin permanencia.'],
    // Estos 5 no salieron de una lista genérica de "competidores conocidos"
    // como los 8 de arriba — son los que de verdad aparecen en el SERP español
    // para "gestión pilates"/"gestión centros de pilates", las 2 únicas
    // queries con volumen real en Search Console a 20-ago-2026 (auditoría GSC,
    // ver docs/ si se documenta). Cada dato de sus filas se verificó en vivo
    // en su web pública — donde no se encontró un dato, la fila dice
    // "no encontrada"/"no especifica", nunca se asumió.
    ['tentare-vs-viday', 'ViDay', ['/funcionalidades/sustituciones', '/precios'],
      'ViDay publica desde 39 €/mes (plan Individual), IVA no incluido. Tentare es gratis hasta 150 reservas en 30 días, sin permanencia. Punto por punto.'],
    ['tentare-vs-gesyoga', 'GesYoga', ['/funcionalidades/sustituciones', '/precios'],
      'GesYoga publica desde 12 €/mes (plan Personal), IVA no incluido. Tentare es gratis hasta 150 reservas en 30 días, sin permanencia. Funciones y límites.'],
    ['tentare-vs-bookyway', 'BookyWay', ['/funcionalidades/sustituciones', '/funcionalidades/facturacion'],
      'BookyWay no tiene suscripción: 1,50 € por usuario adicional tras 30 días. Tentare es gratis hasta 150 reservas en 30 días, sin permanencia. Punto por punto.'],
    ['tentare-vs-deporweb', 'DeporWeb', ['/funcionalidades/sustituciones', '/precios'],
      'DeporWeb no publica precios. Frente a Tentare (gratis hasta 150 reservas en los últimos 30 días, sin permanencia): plaza por reformer, aforos y app con tu marca.'],
    ['tentare-vs-flowstark', 'Flowstark', ['/funcionalidades/sustituciones', '/precios'],
      'Flowstark es gratis hasta 50 clientes o 19 €/mes + impuestos. Frente a Tentare (gratis hasta 150 reservas en los últimos 30 días, sin permanencia), punto por punto.'],
  ] as const).map(([slug, nombre, relacionadasFuncionalidad, descripcion]): PaginaSeo => ({
    path: `/comparativa/${slug}`,
    // Lo que se busca de un competidor es su precio y su alternativa («bsport
    // precios», «timp precios», «alternativa a mindbody»), no «Tentare vs X»:
    // nadie busca aún la marca. La descripción responde el precio con el dato
    // verificado de su fila. Y desde el 7-oct-2026 el título hace la pregunta que hace quien evalúa: «¿merece la
    // pena?». La página la responde arriba del todo («En resumen»), así que el
    // título no promete nada que no esté. Sin «opiniones»: la página no recoge
    // reseñas de usuarios del competidor, y prometerlas sería engañar al clic.
    // Sin «| Tentare»: con él pasaban de 60 caracteres y Google ya enseña el
    // nombre del sitio encima del título.
    titulo: `¿${nombre} merece la pena? Precios y alternativa para Pilates`,
    // Desde el 23-sep las descripciones no prometen un cruce de datos que la
    // página ya no hace (dónde alojan los datos, comisiones…): dicen que se
    // compara con lo que consta en la web pública del competidor. bsport,
    // que se buscaba con «precio», conserva la suya.
    descripcion,
    grupo: 'software',
    etiqueta: `Tentare vs ${nombre}`,
    // Fecha de la última revisión contra la web pública del competidor (visible
    // en pantalla y en el JSON-LD). Se pone SOLO si se ha revisado de verdad:
    // una fecha inventada es peor que ninguna (ver `actualizado`). Las 12
    // comparativas de esta plantilla se revisaron el 23-sep-2026, y de nuevo
    // el 29-sep-2026 (ampliación de filas, PRs #2349-#2352). El 7-oct-2026 se
    // volvieron a comprobar siete (REVISADAS_7_OCT): solo esas llevan la fecha
    // nueva.
    actualizado: REVISADAS_7_OCT.has(slug) ? '2026-10-07' : '2026-09-29',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    // /precios sigue alcanzable desde el footer de estas páginas — aquí el
    // hueco lo gana /soluciones/cambiar-de-software: quien termina de leer
    // "Tentare vs X" está decidiendo si (y cómo) cambiarse, no mirando precio.
    relacionadas: [...relacionadasFuncionalidad, '/soluciones/cambiar-de-software'],
  })),
  // Glofox lleva su entrada propia (título y descripción a medida), pero la página
  // usa la misma plantilla CompetitorPage que las demás desde el 11-oct-2026.
  {
    path: '/comparativa/tentare-vs-glofox',
    titulo: '¿Glofox merece la pena? Precios y alternativa para Pilates',
    descripcion:
      'Glofox: precio publicado (en dólares), permanencia, plaza por reformer y app con tu marca. Tentare es gratis hasta 150 reservas en 30 días, sin permanencia.',
    grupo: 'software',
    etiqueta: 'Tentare vs Glofox',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    // Revisada de nuevo el 29-sep-2026 (corrección de la fila Stripe/GoCardless, PR #2349).
    actualizado: '2026-09-29',
    relacionadas: ['/funcionalidades/sustituciones', '/precios', '/soluciones/cambiar-de-software'],
  },
  {
    path: '/soluciones/cambiar-de-software',
    titulo: 'Cambiarte a Tentare desde otro software, sin perder nada',
    descripcion:
      'Migración de clientes, bonos, clases, reservas y pagos históricos, revisada antes de tocar nada y reversible con un clic.',
    grupo: 'soluciones',
    etiqueta: 'Cambiarte de software',
    resumen: 'Cambiarte sin perder tus datos.',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    actualizado: '2026-08-13',
    relacionadas: ['/comparativa', '/precios', '/recursos/checklist-elegir-software-estudio', '/recursos/mejor-software-para-estudios-de-pilates'],
  },
  {
    // Las TRES páginas principales por disciplina (decisión del fundador, 25-dic-2026):
    // Pilates (`programa-de-gestion-para-estudio-de-pilates`), yoga (esta) y barre. Una
    // por disciplina y no una por búsqueda: «programa», «software», «app de reservas» o
    // «bonos» de cada disciplina las responde la misma página, no páginas casi iguales.
    // El motor de reservas, bonos y cobros es el mismo para las tres (`tipos_clase`): las
    // páginas no prometen funciones exclusivas de ninguna.
    path: '/soluciones/estudio-de-yoga',
    titulo: 'Programa para Centros y Estudios de Yoga | Tentare',
    descripcion:
      'Organiza clases, talleres, bonos, membresías, reservas y pagos automáticos de tu centro de yoga, con una app con tu marca. Empieza gratis, sin tarjeta.',
    grupo: 'soluciones',
    etiqueta: 'Centro de yoga',
    resumen: 'Clases, talleres, bonos y membresías de tu centro de yoga.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: '2026-12-25',
    relacionadas: ['/funcionalidades/bonos-y-membresias', '/soluciones/estudio-de-barre', '/soluciones/programa-de-gestion-para-estudio-de-pilates', '/recursos/como-abrir-un-estudio-de-yoga'],
  },
  {
    // Antes barre era solo un apartado de /soluciones (`#barre`), que sigue y enlaza esta página.
    path: '/soluciones/estudio-de-barre',
    titulo: 'Programa para Centros y Estudios de Barre | Tentare',
    descripcion:
      'Controla el aforo de cada clase, la lista de espera, las membresías y las reservas online de tu estudio de barre, con tu marca. Empieza gratis, sin tarjeta.',
    grupo: 'soluciones',
    etiqueta: 'Estudio de barre',
    resumen: 'El aforo de cada clase, la lista de espera y las membresías de tu estudio de barre.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: '2026-12-25',
    relacionadas: ['/funcionalidades/lista-de-espera', '/funcionalidades/bonos-y-membresias', '/soluciones/estudio-de-yoga', '/soluciones/programa-de-gestion-para-estudio-de-pilates'],
  },
  // Para quien VA A ABRIR (fase 2.3 de la web, 20-oct-2026): la intención es la
  // del programa con el que abrir, no la de cómo se abre (eso es la guía de
  // /recursos, que esta página enlaza). «Varias sedes» se queda en
  // /funcionalidades/multi-centro: una segunda página competiría con ella.
  {
    path: '/soluciones/abrir-un-estudio',
    titulo: 'Software para abrir tu estudio de Pilates o yoga | Tentare',
    descripcion:
      'Abre con tu horario, tu página de reservas y tu app listos en tu primera sesión. Gratis mientras empiezas, sin tarjeta y sin permanencia.',
    grupo: 'soluciones',
    etiqueta: 'Abrir un estudio',
    resumen: 'Tu horario, tus reservas y tu app, listos antes de la primera clase.',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    actualizado: '2026-12-26',
    // Sin guías: la página ya las lista enteras; aquí, el producto.
    relacionadas: ['/funcionalidades/reservas-online', '/funcionalidades/app-para-alumnas', '/funcionalidades/bonos-y-membresias', '/precios'],
  },
  // Página pilar del estudio de REFORMER (fase 5 del rediseño, 23-sep). No
  // compite con la home («software de gestión para estudios de Pilates»): la
  // intención aquí es la del estudio boutique de máquinas —plaza por reformer,
  // aforo por sala, plazas fijas—, que es el cliente principal y no tenía
  // página propia.
  {
    path: '/soluciones/estudio-de-pilates-reformer',
    titulo: 'Software para estudios de Pilates Reformer | Tentare',
    descripcion:
      'Reservas por reformer, aforo por sala, plazas fijas y lista de espera automática para estudios de Pilates reformer. Empieza gratis, sin tarjeta.',
    grupo: 'soluciones',
    etiqueta: 'Estudio de Pilates reformer',
    resumen: 'Cada reformer, una plaza: aforo por sala, plazas fijas y lista de espera.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: '2026-12-21',
    relacionadas: ['/funcionalidades/calendario-y-salas', '/funcionalidades/lista-de-espera', '/funcionalidades/plazas-fijas', '/recursos/precios-reformer-mat'],
  },
  {
    // LA página de Pilates (25-dic-2026). Nació para «programa de gestión para un
    // estudio de pilates en España» (11-oct-2026) y conserva su URL. La home es la
    // marca y las tres disciplinas; la de Reformer, el detalle de las máquinas.
    path: '/soluciones/programa-de-gestion-para-estudio-de-pilates',
    titulo: 'Programa para Centros de Pilates y Reformer | Tentare',
    descripcion:
      'Reservas por reformer, plazas fijas, recuperaciones, mensualidades y cobros en una sola plataforma, con una app con tu marca. Empieza gratis, sin tarjeta.',
    grupo: 'soluciones',
    etiqueta: 'Centro de Pilates',
    resumen: 'El centro entero: reservas, plazas fijas, recuperaciones, mensualidades y cobros.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: '2026-12-25',
    relacionadas: ['/funcionalidades/plazas-fijas', '/funcionalidades/cobros-recurrentes', '/soluciones/estudio-de-pilates-reformer', '/comparativa'],
  },
  // Índice de /soluciones: hasta el 23-sep era un 404 aunque colgaran de él
  // tres páginas.
  {
    path: '/estudios',
    titulo: 'Estudios de Pilates y yoga con reserva online | Tentare',
    descripcion:
      'Encuentra un estudio de Pilates o yoga: dirección, horario, precios y reserva online. Estudios que gestionan sus clases con Tentare.',
    grupo: 'software',
    etiqueta: 'Estudios',
    resumen: 'Los estudios en los que puedes reservar online.',
    prioridad: 0.7,
    changeFrequency: 'daily',
    relacionadas: ['/soluciones'],
  },
  {
    path: '/soluciones',
    titulo: 'Soluciones: Pilates, yoga y barre | Tentare',
    descripcion:
      'Un programa para tu centro de Pilates (Reformer, Mat o suelo), yoga o barre: reservas, plazas fijas, membresías y cobros. Elige tu caso y mira el precio.',
    grupo: 'soluciones',
    etiqueta: 'Soluciones',
    resumen: 'Tentare según el tipo de estudio.',
    prioridad: 0.6,
    changeFrequency: 'monthly',
    actualizado: '2026-12-25',
    relacionadas: ['/soluciones/programa-de-gestion-para-estudio-de-pilates', '/soluciones/estudio-de-yoga', '/soluciones/estudio-de-barre', '/soluciones/estudio-de-pilates-reformer', '/soluciones/abrir-un-estudio', '/funcionalidades/multi-centro', '/soluciones/cambiar-de-software'],
  },
  {
    path: '/recursos',
    titulo: 'Guías: gestionar un estudio de Pilates y yoga | Tentare',
    descripcion:
      'Guías prácticas para estudios de Pilates, yoga y barre: ocupación, precios, sustituciones, retención y la parte administrativa que nadie te contó.',
    grupo: 'recursos',
    etiqueta: 'Recursos',
    resumen: 'Guías prácticas de gestión, sin humo.',
    prioridad: 0.8,
    changeFrequency: 'weekly',
    relacionadas: ['/glosario', '/funcionalidades'],
  },
  // Los artículos escritos como datos (lib/recursos/articulos): su <title>, su
  // descripción y su enlazado salen del propio artículo, que es la fuente única.
  ...ARTICULOS_META.map((a): PaginaSeo => ({
    path: `/recursos/${a.slug}`,
    titulo: `${a.tituloSeo} | Tentare`,
    descripcion: a.descripcion,
    grupo: 'recursos',
    etiqueta: a.titulo,
    resumen: a.resumen,
    actualizado: a.actualizado ?? a.publicado,
    prioridad: 0.7,
    changeFrequency: 'monthly',
    relacionadas: a.relacionadas,
  })),
  // El blog personal del fundador (lib/blog): su propio grupo, aparte de los artículos corporativos de /recursos.
  // El listado y los artículos salen de lib/blog/meta.ts (solo lo PUBLICADO: un borrador no entra en el sitemap).
  {
    path: '/blog',
    titulo: 'Blog del fundador de Tentare: emprendimiento y tecnología | Tentare',
    descripcion:
      'El blog personal de Marcos Roca Rodríguez, fundador de Tentare: emprendimiento, tecnología, startups y cómo se construye un software para Pilates, yoga y barre.',
    grupo: 'blog',
    etiqueta: 'Blog del fundador',
    resumen: 'Emprendimiento, tecnología y la construcción de Tentare, contados por su fundador.',
    prioridad: 0.6,
    changeFrequency: 'monthly',
    ...(ARTICULOS_BLOG_META.length ? { actualizado: ARTICULOS_BLOG_META.map(fechaArticuloBlog).sort().at(-1)! } : {}),
    relacionadas: ['/blog/marcos-roca', '/sobre-tentare', '/recursos'],
  },
  {
    path: '/blog/marcos-roca',
    titulo: 'Marcos Roca Rodríguez | Fundador de Tentare',
    descripcion:
      'Marcos Roca Rodríguez es el fundador de Tentare, una plataforma de gestión para centros de Pilates, yoga y barre. Tiene 23 años y trabaja desde Barcelona.',
    grupo: 'blog',
    etiqueta: 'Marcos Roca Rodríguez',
    resumen: 'Quién es el fundador de Tentare y de qué escribe.',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    actualizado: FECHA_PERFIL,
    relacionadas: ['/blog', '/sobre-tentare', '/precios'],
  },
  ...ARTICULOS_BLOG_META.map((a): PaginaSeo => ({
    path: `/blog/marcos-roca/${a.slug}`,
    titulo: `${a.tituloSeo} | Tentare`,
    descripcion: a.descripcion,
    grupo: 'blog',
    etiqueta: a.titulo,
    resumen: a.resumen,
    actualizado: fechaArticuloBlog(a),
    prioridad: 0.6,
    changeFrequency: 'monthly',
    relacionadas: ['/blog/marcos-roca', ...a.enlaces],
  })),
  // Las guías salen de su registro (lib/recursos/guias.ts), que también da las
  // fechas de su JSON-LD: antes esta lista las repetía a mano.
  ...GUIAS.map((g): PaginaSeo => ({
    path: `/recursos/${g.slug}`,
    titulo: g.tituloSeo,
    descripcion: g.descripcionSeo,
    grupo: 'recursos',
    etiqueta: g.titulo,
    actualizado: fechaModificada(g),
    prioridad: 0.7,
    changeFrequency: 'monthly',
    relacionadas: ['/recursos'],
  })),
  {
    path: '/glosario',
    titulo: 'Glosario: software para Pilates y yoga | Tentare',
    descripcion:
      'Definiciones claras y neutrales de los términos del sector: software de gestión, pilates reformer, Veri*factu, lista de espera automática, CRM de estudio y más.',
    grupo: 'recursos',
    etiqueta: 'Glosario',
    resumen: 'Qué significa cada término del sector, sin marketing.',
    prioridad: 0.8,
    changeFrequency: 'monthly',
    actualizado: '2026-08-13',
    relacionadas: ['/recursos', '/funcionalidades'],
  },
  // Página de entidad (fase 5b, 23-sep): quién hay detrás. La pide el autor de
  // las guías y el JSON-LD de la organización (`founder`).
  {
    path: '/sobre-tentare',
    titulo: 'Qué es Tentare: producto, funciones y empresa',
    descripcion:
      'Tentare es la plataforma española de gestión integral para centros de Pilates (Reformer, Mat o suelo), yoga y barre. Funciones, precios y quién está detrás.',
    grupo: 'software',
    etiqueta: 'Sobre Tentare',
    resumen: 'Quién hay detrás y cómo trabajamos.',
    prioridad: 0.5,
    changeFrequency: 'yearly',
    actualizado: '2026-12-25',
    relacionadas: ['/seguridad', '/precios', '/comparativa'],
  },
  {
    path: '/marca',
    titulo: 'Recursos de marca y logos | Tentare',
    descripcion: 'Descarga los logos de Tentare en SVG y PNG, consulta los colores del logo y accede a capturas y a la ficha de la empresa.',
    grupo: 'software',
    etiqueta: 'Marca',
    resumen: 'Logos, capturas y recursos de marca.',
    prioridad: 0.4,
    changeFrequency: 'monthly',
    actualizado: '2027-01-02',
    relacionadas: ['/prensa', '/sobre-tentare'],
  },
  {
    path: '/prensa',
    titulo: 'Prensa: datos, logos y contacto | Tentare',
    descripcion:
      'Sala de prensa de Tentare: datos de precios de Pilates que puedes citar, logos, capturas del producto y contacto para periodistas.',
    grupo: 'software',
    etiqueta: 'Prensa',
    resumen: 'Datos, logos y contacto para periodistas.',
    prioridad: 0.3,
    changeFrequency: 'monthly',
    actualizado: '2026-12-31',
    relacionadas: ['/sobre-tentare', '/marca', '/blog', '/recursos'],
  },
  {
    path: '/seguridad',
    titulo: 'Seguridad y privacidad | Tentare',
    descripcion:
      'Cómo protege Tentare los datos de tu estudio y de tus clientes: aislamiento por estudio, base de datos en la UE, RGPD, pagos con Stripe y copias de seguridad.',
    grupo: 'recursos',
    etiqueta: 'Seguridad',
    resumen: 'Aislamiento por estudio, RGPD y base de datos en la UE.',
    prioridad: 0.6,
    changeFrequency: 'monthly',
    actualizado: '2026-12-26',
    relacionadas: ['/funcionalidades/ficha-de-clienta', '/comparativa', '/sobre-tentare'],
  },

  // ── Centro de Ayuda ──────────────────────────────────────────────────────
  // Solo las dos páginas ESTÁTICAS (home y novedades) van aquí — las categorías
  // y artículos son rutas dinámicas (app/ayuda/[categoria] y
  // app/ayuda/[categoria]/[articulo]), que paginas.test.ts excluye del barrido
  // de app/ por definición, y que app/sitemap.ts añade aparte desde
  // lib/ayuda/registro.ts (mismo patrón que los perfiles de Network).
  {
    path: '/academy',
    titulo: 'Academy: aprende Tentare paso a paso | Tentare',
    descripcion: 'Rutas de aprendizaje, guías y vídeos para configurar tu estudio de Pilates o yoga en Tentare, de la primera clase al primer cobro, a tu ritmo.',
    grupo: 'ayuda',
    etiqueta: 'Academy',
    resumen: 'Rutas, guías y vídeos para aprender Tentare paso a paso.',
    prioridad: 0.8,
    changeFrequency: 'weekly',
    actualizado: '2026-11-28',
    relacionadas: ['/ayuda'],
  },
  {
    path: '/ayuda',
    titulo: 'Centro de Ayuda: Documentación de Tentare',
    descripcion: 'La documentación oficial de Tentare: cómo configurar tu estudio, reservas, pagos, bonos, el portal de reservas, el widget y qué hacer cuando algo falla.',
    grupo: 'ayuda',
    etiqueta: 'Centro de Ayuda',
    resumen: 'Documentación oficial de Tentare, paso a paso.',
    prioridad: 0.8,
    changeFrequency: 'weekly',
    actualizado: '2026-12-26',
  },
  {
    path: '/edicion/invierno-26',
    titulo: 'Tentare Edición Invierno 26 | Todo lo nuevo en Tentare',
    descripcion: 'Más de 250 actualizaciones de Tentare desde la versión 1.0: la app de tus clientes, el calendario, los cobros, tu web y tu equipo.',
    grupo: 'ayuda',
    etiqueta: 'Tentare Edición Invierno 26',
    prioridad: 0.6,
    changeFrequency: 'monthly',
    actualizado: '2026-11-23',
    relacionadas: ['/ayuda/novedades', '/ayuda'],
  },
  // Tentare Editions. Las guarda la puerta de publicación (lib/editions/publicacion.ts): hasta que una edición se
  // publica, su página da 404 y app/sitemap.ts no la incluye.
  {
    path: '/editions',
    titulo: 'Tentare Editions · Todas las ediciones',
    descripcion: 'Las grandes actualizaciones de Tentare, contadas edición a edición: qué cambia para tu estudio y para tus clientes.',
    grupo: 'ayuda',
    etiqueta: 'Tentare Editions',
    prioridad: 0.5,
    changeFrequency: 'monthly',
    relacionadas: ['/edicion/invierno-26'],
  },
  {
    path: '/editions/2027',
    titulo: 'Tentare Editions 2027 · Conecta a tu cliente',
    descripcion:
      'Tentare en el App Store, una app nueva para tus clientes, un buscador de estudios, comunidad, membresías con tus reglas y campañas que se miden.',
    grupo: 'ayuda',
    etiqueta: 'Tentare Editions 2027',
    prioridad: 0.7,
    changeFrequency: 'monthly',
    actualizado: '2026-12-26',
    relacionadas: ['/editions', '/ayuda/novedades'],
  },
  {
    path: '/ayuda/novedades',
    titulo: 'Novedades de Tentare | Centro de Ayuda',
    descripcion: 'Nuevas funcionalidades, mejoras y correcciones publicadas en Tentare, versión a versión.',
    grupo: 'ayuda',
    etiqueta: 'Novedades',
    prioridad: 0.5,
    changeFrequency: 'weekly',
    actualizado: '2026-12-06',
    relacionadas: ['/ayuda'],
  },

  // ── Legales ───────────────────────────────────────────────────────────────
  // `titulo`/`descripcion` van ya con el texto real de cada page.tsx (más
  // descriptivo que el `${etiqueta} — Tentare` genérico de antes) — solo se
  // estandarizó el separador a "—" para que coincida con el resto del sitio
  // (`/seguridad`, `/glosario`…), que usaban "—" mientras estas 4 usaban "·".
  // `etiqueta` se queda corta a propósito: la usan breadcrumbs/footer/nav.
  ...([
    ['/legal', 'Aviso legal', 'Aviso legal | Tentare',
      'Información legal y datos identificativos del titular de tentare.app conforme a la LSSI-CE.'],
    ['/privacidad', 'Privacidad', 'Política de privacidad | Tentare',
      'Cómo Tentare trata los datos personales conforme al RGPD y la LOPDGDD: qué datos, con qué base legal y cómo ejercer tus derechos.'],
    ['/terminos', 'Términos', 'Términos y condiciones | Tentare',
      'Condiciones de uso del servicio Tentare para estudios de Pilates: contratación, planes, pagos y cancelación.'],
    ['/cookies', 'Cookies', 'Política de cookies | Tentare',
      'Qué cookies y tecnologías similares utiliza tentare.app, para qué sirven y cómo puedes gestionarlas o rechazarlas.'],
    ['/soporte', 'Soporte', 'Soporte | Tentare',
      'Cómo pedir ayuda con Tentare y con su app: quién gestiona tus reservas y pagos, cómo escribirnos y cómo borrar tu cuenta.'],
  ] as const).map(([path, etiqueta, titulo, descripcion]): PaginaSeo => ({
    path,
    titulo,
    descripcion,
    grupo: 'legal',
    etiqueta,
    prioridad: 0.3,
    changeFrequency: 'yearly',
    actualizado: path === '/soporte' ? '2026-12-26' : '2026-08-13',
  })),
];

// ─── Consultas ───────────────────────────────────────────────────────────────

const PORPATH = new Map(PAGINAS.map((p) => [p.path, p]));

export function paginaDe(path: string): PaginaSeo | undefined {
  return PORPATH.get(path);
}

export function porGrupo(grupo: GrupoSeo): PaginaSeo[] {
  return PAGINAS.filter((p) => p.grupo === grupo);
}

/** Las 10 páginas de funcionalidad, en orden, sin el hub. */
export function funcionalidades(): PaginaSeo[] {
  return FUNCIONALIDADES;
}

/**
 * Las páginas relacionadas de `path`, ya resueltas. Silencia las que no existan
 * en vez de reventar en runtime: el test es quien tiene que cazar un path roto,
 * no la propietaria que está leyendo la página.
 */
export function relacionadasDe(path: string): PaginaSeo[] {
  return (paginaDe(path)?.relacionadas ?? []).map((r) => PORPATH.get(r)).filter((p): p is PaginaSeo => Boolean(p));
}

/** URL absoluta de un path del registro. `/` no lleva barra final duplicada. */
export function urlDe(path: string): string {
  return path === '/' ? BASE_URL : `${BASE_URL}${path}`;
}

// Qué no se indexa: vive en ./no-indexables.ts (ligero, lo usa el navegador en
// todas las pantallas); se reexporta aquí para que el registro siga siendo la
// puerta de entrada de siempre.
export { PREFIJOS_NO_INDEXABLES, EXCEPCIONES_INDEXABLES, NOINDEX_PROPIO, RUTAS_REDIRECCION, esNoIndexable } from './no-indexables.ts';
