// Funcionalidades que entran APAGADAS y el fundador enciende estudio a estudio,
// cada una con su variable de entorno (formato de `ASISTENTE_IA`):
//
//   on                    → encendida para todos
//   estudios:<id1>,<id2>  → solo en esos
//   cualquier otra cosa   → apagada (lo de serie)
//
// Un catálogo CERRADO: la próxima funcionalidad añade una línea aquí, no una
// ruta nueva. Se lee SOLO en el servidor (GET /api/estudio/interruptores): ni
// las variables ni los ids de estudio viajan al navegador. ⚠️ Cambiar una
// variable en Vercel no llega a producción sin un despliegue de código.
// Puro, sin `@/`.

// El formato y su lectura son los de `encendidaPara` (lib/interruptor-por-estudio.ts):
// uno solo para todos los interruptores. Este catálogo es el de los que tiene
// que conocer el NAVEGADOR (por eso pasan por un endpoint); los que solo mira
// el servidor viven allí.
import { encendidaPara } from '../interruptor-por-estudio.ts';

export const INTERRUPTORES = {
  /** Tentare Bio: la página de enlaces, cuarta entrada del editor web. Apagada de serie. Encenderla para otro estudio
   *  pide además una migración: la subida a Storage solo admite los de la política `bio_borrador_del_estudio`. */
  bio: 'BIO_ESTUDIO',
  /** Filtros y columnas nuevos de Clientas (P2.8). */
  filtrosClientas: 'CLIENTAS_FILTROS',
  /** Pegar desde una hoja en el importador de Clientas (P3.16). */
  importarPegando: 'IMPORTAR_PEGANDO',
  /** «Avisar por WhatsApp» a quien está en el equipo sin acceso (P3.14). */
  invitarWhatsApp: 'EQUIPO_INVITAR_WHATSAPP',
  /** «Desde una foto o un texto» en Calendario › Importar (P2.1). */
  horarioDesdeImagen: 'HORARIO_DESDE_IMAGEN',
  /** Niveles con ritmo y equivalencias en clases, en Motivación (P3.8). */
  nivelesConRitmo: 'GAMIFICACION_NIVELES_RITMO',
  /** Qué se ve de cada alumna en la lista de una clase (P3.11). */
  tarjetaClase: 'TARJETA_CLASE',
  /**
   * El panel rehecho al nivel de Bonsai (14-oct-2026): la guía en tres capas
   * (Primeros pasos, «Cómo funciona», ayuda «?»), las piezas base y las
   * pantallas que se van rehaciendo. Activado para todos desde el 28-nov-2026.
   */
  panelNuevo: 'PANEL_NUEVO',
  /**
   * «Pedir mi app» (Apariencia de tu app → app propia en la App Store, 15-oct-2026). Apagado de
   * serie: sin él la sección no se pinta y la ruta contesta 404. Se enciende con el piloto de
   * «marta» y a todos cuando el fundador dé el sí.
   */
  pedirApp: 'APP_PROPIA_PEDIR',
  /**
   * «Tu app» y «Tu web» rehechos (16-oct-2026, maqueta aprobada por el fundador): dos entradas
   * propias del menú, la portada «Tus widgets» de la v2 y «Contenido de tu app» v2. Activado para
   * todos desde el 28-nov-2026 junto con PANEL_NUEVO.
   */
  miWebNueva: 'MI_WEB_NUEVA',
  /**
   * «Mi app» y «Mi web» con la forma de «Tienda online» de Shopify (27-nov-2026, maqueta aprobada por el fundador):
   * vista previa grande, pantallas y widgets en rejilla. Solo con `miWebNueva`. Activado para todos desde el 28-nov-2026.
   */
  miWebShopify: 'MI_APP_WEB_SHOPIFY',
  /**
   * Semana y racha únicas (Fase 3, PR 3.3): una sola función de racha (`calcularRachaUnica`) para el
   * motor, la app de la alumna y el panel, con las reglas aprobadas por el fundador (solo ASISTIDA,
   * semanas neutras, respiro). Apagado de serie: con él apagado nada cambia en ningún estudio. Se
   * enciende estudio a estudio tras revisar con el fundador los casos de la Fase 3 (§4).
   */
  rachaUnica: 'RACHA_UNICA',
  /**
   * El alta nueva dentro del panel (21-oct-2026, maqueta aprobada): la bienvenida
   * de los pasos 3 a 5 en lugar de la de siempre, y la visita de 43 pasos que ya
   * no arranca sola. Primero en el estudio de prueba del fundador. ⚠️ No es solo
   * la variable: `/api/estudio/interruptores` lo enciende también para el estudio
   * que NACIÓ del alta nueva (`altas_estudio.version`, lib/alta/bienvenida-nueva.ts),
   * cuyo registro ya no le preguntó lo que la bienvenida de siempre da por hecho.
   */
  altaNueva: 'ALTA_NUEVA',
  /**
   * El shell del panel «a sangre» (18-nov-2026, `docs/diseno/fase-3-shell-propuesta.md`): menú a
   * todo el alto del borde izquierdo en `surface-nav` con el logo dentro, esquina interior
   * redondeada del lienzo y buscador en píldora neutra. Activado para todos desde el 28-nov-2026.
   */
  shellNuevo: 'SHELL_NUEVO',
  /**
   * El onboarding al estilo del admin de Shopify (19-nov-2026, `docs/diseno/shopify-onboarding-flujo.md`):
   * por ahora solo el «modo foco» de la bienvenida del alta nueva (fondo oscuro, píldora de salida arriba,
   * el paso como una tarjeta blanca de radio 20). Apagado de serie: sin él, ni un píxel cambia. Primero en
   * el estudio de prueba del fundador, a todos cuando él dé el sí.
   */
  onboardingNuevo: 'ONBOARDING_NUEVO',
  /**
   * La guía paso a paso de puesta en marcha (20-nov-2026, `docs/guia-puesta-en-marcha.md`): diez pasos
   * explicados, «Paso n de 10» en el menú, la barra y el Resumen, y estados vacíos que llevan al paso que
   * toca. APAGADA de serie (decisión del fundador, 20-nov-2026): `on` = todos, `estudios:<id1>,<id2>` = solo
   * esos; sin variable o `off`, todo como antes.
   */
  guiaPasoAPaso: 'GUIA_PASO_A_PASO',
  /**
   * El Inicio adaptativo (23-dic-2026): una sola portada que cambia con el momento del estudio y reúne
   * el chat, la agenda, la bandeja, la puesta en marcha y las recomendaciones. Encendido de serie;
   * `INICIO_ADAPTATIVO=off` devuelve el Inicio anterior (chat o resumen).
   */
  inicioAdaptativo: 'INICIO_ADAPTATIVO',
  /**
   * El editor de la página de reservas con la disposición del editor de temas de Shopify (24-dic-2026):
   * árbol de secciones, vista previa real y ajustes a la derecha. Apagado de serie.
   */
  editorWeb: 'EDITOR_PAGINA_RESERVAS',
  /**
   * El panel en el teléfono con la forma de la app de Shopify (`app/estilos/panel-movil.css`). Se estrenó en un estudio y
   * el 30-dic-2026 se abrió a todos. `PANEL_MOVIL=off` devuelve las pantallas de Manager a todos (exige un despliegue).
   * ⚠️ No va en el «diseño vigente» del navegador: mientras no lo diga el servidor, apagado.
   */
  panelMovil: 'PANEL_MOVIL',
} as const;

export type Interruptor = keyof typeof INTERRUPTORES;

/**
 * Los que ya están ENCENDIDOS DE SERIE para todos (decisión del fundador): sin la variable, o con cualquier
 * valor, están encendidos; solo `off` los apaga (el freno de emergencia, que sí exige un despliegue).
 * - `onboardingNuevo` (19-nov-2026): el onboarding al estilo Shopify.
 * - `altaNueva` (19-nov-2026): la bienvenida del alta nueva.
 * - `panelNuevo`, `shellNuevo`, `miWebNueva`, `miWebShopify` (28-nov-2026): el rediseño global
 *   del panel, el menú y los módulos de Configuración aprobado por el fundador.
 */
// El shell y el sistema de Configuración Shopify se han aprobado para Tentare
// (28-nov-2026). `off` sigue siendo el interruptor de emergencia; no se mantiene
// un diseño distinto por estudio después de aprobar el rediseño.
export const ENCENDIDOS_DE_SERIE: readonly Interruptor[] = [
  'onboardingNuevo',
  'altaNueva',
  'panelNuevo',
  'shellNuevo',
  'miWebNueva',
  'miWebShopify',
  'inicioAdaptativo',
  'panelMovil',
];

export function interruptoresDe(studioId: string, entorno: Record<string, string | undefined>): Record<Interruptor, boolean> {
  return Object.fromEntries(
    (Object.keys(INTERRUPTORES) as Interruptor[]).map(k => {
      const valor = entorno[INTERRUPTORES[k]];
      if (ENCENDIDOS_DE_SERIE.includes(k)) return [k, (valor ?? '').trim().toLowerCase() !== 'off'];
      return [k, encendidaPara(valor, studioId)];
    }),
  ) as Record<Interruptor, boolean>;
}

/**
 * Lo que contesta el endpoint, o `null` si el navegador pregunta por una sede
 * que no es la de la sesión (se cambió en otra pestaña o en otro dispositivo
 * justo antes). Con `null` la ruta contesta 409 y el navegador no recuerda
 * nada: ni el «sí» de una sede bajo la otra, ni un «no» falso de 30 minutos.
 */
export function interruptoresPara(
  studioDeLaSesion: string,
  studioPedido: string | null,
  entorno: Record<string, string | undefined>,
): Record<Interruptor, boolean> | null {
  if (studioPedido !== null && studioPedido !== studioDeLaSesion) return null;
  return interruptoresDe(studioDeLaSesion, entorno);
}
