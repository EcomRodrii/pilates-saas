// ─────────────────────────────────────────────────────────────────────────────
// El motor de tarjetas del Inicio adaptativo. Puro, sin `@/`.
//
// NO es un cerebro nuevo: la puesta en marcha la dice la ruta de la guía
// (`lib/guia/ruta-puesta-en-marcha.ts`), lo que espera una decisión lo dice la
// bandeja (`lib/estado-estudio.ts`), las recomendaciones de negocio el Decision
// OS (`/api/decisiones`) y «¿puede reservar una clienta nueva?» el servidor
// (`lib/onboarding/puede-reservar.ts`). Aquí solo se decide QUÉ tarjetas propias
// del Inicio tocan, en qué orden y cuándo vuelven, con reglas deterministas.
//
// Una tarjeta declara: id estable, sección, prioridad, cuándo aplica (su
// resolución es dejar de aplicar), el dato que la justifica, su acción, el
// permiso (la pantalla a la que lleva) y si se puede posponer o descartar.
// El id lleva la causa cuando la causa cambia (`reserva:STRIPE_NO_PUEDE`): una
// alerta pospuesta vuelve si el motivo pasa a ser otro.
// ─────────────────────────────────────────────────────────────────────────────

import type { ResultadoPuedeReservar, MotivoNoReserva } from '../onboarding/puede-reservar.ts';
import { ESPERAN_EN_MODULOS, enumerar } from '../modulos/menu-inicial.ts';

/** La pantalla Módulos (`HREF_MODULOS` de lib/modulos/menu.ts, que arrastra los iconos del menú y este fichero lo lee también el servidor). */
const HREF_MODULOS = '/explorar-funciones';

/**
 * El momento del estudio. No son fases cerradas: solo eligen el titular y si se
 * enseña la vista previa. Las tarjetas salen por sus hechos, no por esto.
 */
export type Momento = 'configurando' | 'lista' | 'abierta' | 'en-marcha';

export interface Hechos {
  /** 'YYYY-MM-DD' en la hora del estudio. */
  hoy: string;
  /** Pasos obligatorios de la puesta en marcha que faltan (sin contar «abrir reservas»). */
  obligatoriosPendientes: number;
  paginaOculta: boolean;
  /** `null` = aún no se sabe o este rol no puede preguntarlo. Nunca se trata como «sí». */
  puedeReservar: ResultadoPuedeReservar | null;
  numSocios: number;
  numReservas: number;
  /** Planes activos con precio, sin contar la clase de prueba. */
  numPlanesVendibles: number;
  tienePlanPrueba: boolean;
  automatizacionesActivas: number;
  /** `null` = sin comprobar. */
  sinVenir30d: number | null;
  /** Si este rol ve el Centro de Control, que ya recomienda a quién recuperar. */
  hayCentroDeControl: boolean;
  /**
   * Los módulos que un estudio nuevo aún no tiene en su menú (`useModulosQueEsperan`). Vacío en los de siempre,
   * para quien no puede añadirlos y mientras no se sabe.
   */
  modulosQueEsperan: readonly string[];
  /** La edición publicada que se puede anunciar (`slug`), si la hay. */
  edicion: { slug: string; nombre: string; href: string } | null;
}

export interface Accion {
  label: string;
  /** Sin `href`, abre «Compartir mi enlace». */
  href?: string;
  abre?: 'compartir';
}

export interface TarjetaContextual {
  id: string;
  seccion: 'atencion' | 'oportunidad' | 'descubrir';
  /** Menor = antes. */
  prioridad: number;
  titulo: string;
  /** Qué pasa y por qué importa. */
  texto: string;
  /** La frase del anuncio de recomendación. Solo la traen las que pueden salir en él. */
  sabias?: string;
  accion: Accion;
  secundaria?: Accion;
  /** Pantalla cuyo permiso exige la tarjeta. */
  permiso: string;
  posponible: boolean;
  descartable: boolean;
}

/** Lo que la propietaria pospuso o descartó. `hasta: null` = descartada. */
export interface Aparcada {
  hasta: string | null;
  por: string;
  en: string;
}

export const DIAS_POSPONER = 7;
/** Con esta actividad ya no se ofrecen las tarjetas de «primeras reservas». */
export const RESERVAS_DE_ARRANQUE = 10;
export const MINIMO_SIN_VENIR = 3;

export function momentoDelEstudio(h: Pick<Hechos, 'numReservas' | 'obligatoriosPendientes' | 'paginaOculta' | 'puedeReservar'>): Momento {
  if (h.numReservas > 0) return 'en-marcha';
  if (h.obligatoriosPendientes > 0) return 'configurando';
  if (h.paginaOculta) return 'lista';
  // Sin veredicto del servidor (todavía no ha contestado, o este rol no puede preguntarlo) no se afirma ni que está
  // abierta ni que le falta: saludo y ya.
  if (!h.puedeReservar || h.puedeReservar.estado === 'SIN_COMPROBAR') return 'en-marcha';
  if (h.puedeReservar.estado !== 'SI') return 'lista';
  return 'abierta';
}

const RESERVA_NO: Partial<Record<MotivoNoReserva, { titulo: string; texto: string; accion: Accion; permiso: string }>> = {
  SIN_CLASE_FUTURA: {
    titulo: 'No hay clases que reservar',
    texto: 'No queda ninguna clase por venir en el calendario, así que tus clientes no pueden reservar nada.',
    accion: { label: 'Programar clases', href: '/calendario?nueva=1' }, permiso: '/calendario',
  },
  STRIPE_SIN_CUENTA: {
    titulo: 'Tus clientes no pueden comprar para reservar',
    texto: 'Exiges un bono o una cuota para reservar y no hay forma de pagarlo online porque Stripe no está conectado.',
    accion: { label: 'Conectar Stripe', href: '/configuracion?tab=conexiones#integracion-stripe' }, permiso: '/configuracion',
  },
  STRIPE_NO_PUEDE: {
    titulo: 'Stripe todavía no puede cobrar',
    texto: 'La cuenta está conectada, pero Stripe aún no la ha activado para cobros. Hasta entonces nadie puede comprar el bono que exiges para reservar.',
    accion: { label: 'Revisar Stripe', href: '/configuracion?tab=conexiones#integracion-stripe' }, permiso: '/configuracion',
  },
  SIN_PLAN_QUE_CUBRA: {
    titulo: 'Ningún bono o cuota cubre tus clases',
    texto: 'Exiges un plan para reservar y ninguno de los activos sirve para las clases programadas.',
    accion: { label: 'Revisar planes', href: '/productos' }, permiso: '/productos',
  },
  NECESITA_AUTORIZACION: {
    titulo: 'Las clientas nuevas no pueden reservar solas',
    texto: 'Todas las clases por venir piden tu autorización antes. Si no es lo que quieres, cámbialo en el tipo de clase.',
    accion: { label: 'Revisar clases', href: '/configuracion?tab=clases&abrir=tipos-de-clase' }, permiso: '/configuracion',
  },
};

function fechaCorta(iso: string): string {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }).format(new Date(iso));
}

/** Todas las tarjetas que aplican ahora mismo, sin filtrar por permisos ni preferencias. */
export function tarjetasAplicables(h: Hechos): TarjetaContextual[] {
  const t: TarjetaContextual[] = [];
  const preparada = h.obligatoriosPendientes === 0;
  const r = h.puedeReservar;
  const abierta = !h.paginaOculta && r?.estado === 'SI';
  const arrancando = h.numReservas < RESERVAS_DE_ARRANQUE;

  if (h.paginaOculta && preparada) {
    t.push({
      id: 'pagina-oculta', seccion: 'atencion', prioridad: 10,
      titulo: 'Tu página está oculta',
      texto: 'El estudio está preparado, pero tus clientes no ven las clases ni pueden reservar desde fuera.',
      accion: { label: 'Publicar la página', href: '/configuracion?tab=web' },
       permiso: '/configuracion', posponible: true, descartable: false,
    });
  } else if (preparada && r?.estado === 'NO') {
    const n = RESERVA_NO[r.motivo];
    if (n) {
      t.push({ id: `reserva:${r.motivo}`, seccion: 'atencion', prioridad: 11, posponible: true, descartable: false, ...n });
    } else if ((r.motivo === 'ANTELACION' || r.motivo === 'APERTURA_SUAVE' || r.motivo === 'CIERRE') && r.abreEl) {
      // Se arregla esperando: es una oportunidad de avisar, no una incidencia.
      t.push({
        id: `espera:${r.motivo}`, seccion: 'oportunidad', prioridad: 20,
        titulo: `Las reservas abren el ${fechaCorta(r.abreEl)}`,
        texto: 'Aprovecha para avisar a tus clientes y que tengan la app a mano ese día.',
        accion: { label: 'Compartir mi enlace', abre: 'compartir' },
       permiso: '/clientas', posponible: true, descartable: true,
      });
    }
  }

  if (abierta && arrancando) {
    t.push({
      id: 'compartir-enlace', seccion: 'oportunidad', prioridad: 30,
      sabias: '¿Sabías que si pones tu enlace en Instagram o WhatsApp, tus clientes podrían reservar sin escribirte?',
      titulo: h.numReservas === 0 ? 'Consigue tu primera reserva' : 'Que te reserven más',
      texto: h.numReservas === 0
        ? 'Tus clientes ya pueden reservar y todavía no lo ha hecho nadie. Mándales el enlace.'
        : `Llevas ${h.numReservas} ${h.numReservas === 1 ? 'reserva' : 'reservas'}. Comparte el enlace donde te siguen para llenar las siguientes clases.`,
      accion: { label: 'Compartir mi enlace', abre: 'compartir' },
       permiso: '/clientas', posponible: true, descartable: true,
    });
  }

  if (preparada && h.numPlanesVendibles > 0 && !h.tienePlanPrueba) {
    t.push({
      id: 'clase-de-prueba', seccion: 'oportunidad', prioridad: 40,
      sabias: '¿Sabías que si creas una clase de prueba, quien no te conoce podría estrenarse con un precio aparte?',
      titulo: 'Ofrece una clase de prueba',
      texto: 'Quien no te conoce se decide antes con una primera clase a un precio aparte. Aún no tienes ninguna.',
      accion: { label: 'Crear clase de prueba', href: '/productos' },
       permiso: '/productos', posponible: true, descartable: true,
    });
  }

  if (!h.hayCentroDeControl && h.sinVenir30d !== null && h.sinVenir30d >= MINIMO_SIN_VENIR) {
    t.push({
      id: 'recuperar-clientas', seccion: 'oportunidad', prioridad: 50,
      sabias: `¿Sabías que ${h.sinVenir30d} clientes llevan un mes sin venir? Si les escribes ahora, podrías recuperarlos.`,
      titulo: `${h.sinVenir30d} clientes llevan un mes sin venir`,
      texto: 'Es el momento en que un mensaje todavía funciona. Revisa quiénes son antes de escribirles.',
      accion: { label: 'Ver quiénes son', href: '/clientas?mas=sin_venir_30d' },
       permiso: '/clientas', posponible: true, descartable: true,
    });
  }

  if (h.modulosQueEsperan.includes('/informes') && !arrancando) {
    t.push({
      id: 'modulo-informes', seccion: 'oportunidad', prioridad: 45,
      titulo: 'Ya puedes ver cómo va tu estudio',
      texto: 'Con las reservas que llevas, Informes te enseña qué clases se llenan y cuánto has cobrado. Si te sirve, lo dejas en tu menú.',
      accion: { label: 'Abrir Informes', href: '/informes' },
       permiso: '/informes', posponible: true, descartable: true,
    });
  }

  // Cuando ya tiene lo básico montado, no antes: hasta entonces solo se le enseña lo que falta para abrir.
  if (h.modulosQueEsperan.length > 0 && preparada) {
    const nombres = ESPERAN_EN_MODULOS.filter(m => h.modulosQueEsperan.includes(m.href)).map(m => m.nombre);
    t.push({
      id: 'modulos', seccion: 'oportunidad', prioridad: 70,
      titulo: 'Tu menú lleva solo lo esencial',
      texto: `En Módulos ${nombres.length === 1 ? 'te espera' : 'te esperan'} ${enumerar(nombres)}. Añade solo lo que vayas a usar.`,
      accion: { label: 'Ver módulos', href: HREF_MODULOS },
       permiso: HREF_MODULOS, posponible: true, descartable: true,
    });
  }

  if (h.automatizacionesActivas === 0 && h.numSocios >= 5 && h.numReservas > 0) {
    t.push({
      id: 'automatizaciones', seccion: 'descubrir', prioridad: 60,
      sabias: '¿Sabías que si activas una automatización, Tentare podría escribir por ti a quien deja de venir?',
      titulo: 'Deja que Tentare haga el seguimiento',
      texto: 'No tienes ninguna automatización activa. Puede escribir a quien deja de venir o a quien se acaba de apuntar, con tus condiciones.',
      accion: { label: 'Ver automatizaciones', href: '/rendimiento?tab=autopilot' },
       permiso: '/rendimiento', posponible: false, descartable: true,
    });
  }

  if (h.edicion) {
    t.push({
      id: `edicion:${h.edicion.slug}`, seccion: 'descubrir', prioridad: 90,
      titulo: h.edicion.nombre,
      texto: 'Las novedades de Tentare de la temporada, en una página.',
      accion: { label: 'Ver las novedades', href: h.edicion.href },
       permiso: '/dashboard', posponible: false, descartable: true,
    });
  }

  return t.sort((a, b) => a.prioridad - b.prioridad);
}

export function estaAparcada(a: Aparcada | undefined, hoy: string): boolean {
  if (!a) return false;
  return a.hasta === null || a.hasta >= hoy;
}

/** Las que se enseñan: aplican, el rol puede ir y nadie las ha aparcado. */
export function tarjetasVisibles(
  h: Hechos,
  aparcadas: Record<string, Aparcada>,
  puedeIr: (href: string) => boolean,
): TarjetaContextual[] {
  return tarjetasAplicables(h).filter(t => puedeIr(t.permiso) && (!t.accion.href?.startsWith('/') || puedeIr(t.accion.href))
    && !estaAparcada(aparcadas[t.id], h.hoy));
}

/** Suma días a una fecha 'YYYY-MM-DD' sin pasar por la zona del navegador. */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** El titular del Inicio según el momento. `saludo` es el de la hora del día. */
export function titularInicio(m: Momento, nombre: string, saludo: string): { titulo: string; subtitulo: string } {
  switch (m) {
    case 'configurando': return { titulo: `Vamos a preparar ${nombre}`, subtitulo: '¿En qué quieres trabajar a continuación?' };
    case 'lista': return { titulo: `${nombre} está casi lista para abrir`, subtitulo: '¿En qué quieres trabajar a continuación?' };
    case 'abierta': return { titulo: `¡${nombre} ya está en marcha!`, subtitulo: '¿En qué quieres trabajar a continuación?' };
    default: return { titulo: saludo, subtitulo: '' };
  }
}

/** Los ids que se pueden aparcar (lo comprueba el servidor antes de guardar). */
export const ID_APARCABLE = /^(pagina-oculta|compartir-enlace|clase-de-prueba|recuperar-clientas|automatizaciones|modulo-informes|modulos|(reserva|espera):[A-Z_]{3,40}|listo|edicion:[a-z0-9-]{3,40})$/;
