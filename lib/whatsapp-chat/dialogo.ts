// Reservar y cancelar por el chat de WhatsApp del estudio (la alumna escribe, Tentare contesta).
//
// PURO a propósito, sin base de datos ni red: `lib/db/supabase-data-admin.ts` importa `server-only`, que revienta bajo
// `node --test`. Aquí solo se INTERPRETA lo que llega y se REDACTA lo que sale; lo que escribe (reservar, cancelar) vive en
// `servidor.ts` y pasa por las mismas funciones que la app de la alumna, nunca por una regla paralela.
//
// SIN ESTADO: cada botón lleva en su `id` lo que hace y sobre qué reserva o clase. Así no hay tabla de conversaciones que
// caduque, y un botón antiguo pulsado tarde se vuelve a comprobar entero contra la base de datos (el id nunca autoriza nada).

/** Lo que la alumna quiere hacer, ya interpretado. */
export type Intencion =
  | { tipo: 'menu' }
  | { tipo: 'listar-cancelables' }
  | { tipo: 'listar-reservables' }
  | { tipo: 'cancelar-confirmar'; reservaId: string }
  | { tipo: 'cancelar-ejecutar'; reservaId: string }
  | { tipo: 'mantener' }
  | { tipo: 'reservar'; sesionId: string };

/** Un mensaje entrante de Meta, en lo que a esto le importa. */
export interface MensajeEntrante {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
}

// Prefijos de los `id` de los botones. Cortos: Meta admite 256 caracteres y un uuid ya son 36.
const ID_MENU = 'm';
const ID_LISTAR_CANCELABLES = 'c';
const ID_LISTAR_RESERVABLES = 'r';
const ID_MANTENER = 'n';
const P_CANCELAR_CONFIRMAR = 'c1:';
const P_CANCELAR_EJECUTAR = 'c2:';
const P_RESERVAR = 'r1:';

export const ids = {
  menu: ID_MENU,
  listarCancelables: ID_LISTAR_CANCELABLES,
  listarReservables: ID_LISTAR_RESERVABLES,
  mantener: ID_MANTENER,
  cancelarConfirmar: (reservaId: string) => `${P_CANCELAR_CONFIRMAR}${reservaId}`,
  cancelarEjecutar: (reservaId: string) => `${P_CANCELAR_EJECUTAR}${reservaId}`,
  reservar: (sesionId: string) => `${P_RESERVAR}${sesionId}`,
} as const;

function sinTildes(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Un id de reserva o de clase tal y como los genera Tentare: sin espacios ni nada raro. */
const ID_SEGURO = /^[A-Za-z0-9_-]{1,80}$/;

function intencionDeId(id: string): Intencion | null {
  if (id === ID_MENU) return { tipo: 'menu' };
  if (id === ID_LISTAR_CANCELABLES) return { tipo: 'listar-cancelables' };
  if (id === ID_LISTAR_RESERVABLES) return { tipo: 'listar-reservables' };
  if (id === ID_MANTENER) return { tipo: 'mantener' };
  for (const [prefijo, tipo] of [
    [P_CANCELAR_CONFIRMAR, 'cancelar-confirmar'],
    [P_CANCELAR_EJECUTAR, 'cancelar-ejecutar'],
  ] as const) {
    if (id.startsWith(prefijo)) {
      const reservaId = id.slice(prefijo.length);
      return ID_SEGURO.test(reservaId) ? { tipo, reservaId } : null;
    }
  }
  if (id.startsWith(P_RESERVAR)) {
    const sesionId = id.slice(P_RESERVAR.length);
    return ID_SEGURO.test(sesionId) ? { tipo: 'reservar', sesionId } : null;
  }
  return null;
}

/**
 * Qué quiere la alumna. Un botón manda su `id`; un texto libre se entiende por palabras clave, y lo que no se entiende
 * enseña el menú (nunca se adivina una acción que escribe).
 */
export function interpretarMensaje(m: MensajeEntrante): Intencion {
  if (m.type === 'interactive') {
    const id = m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id;
    return (id ? intencionDeId(id) : null) ?? { tipo: 'menu' };
  }
  if (m.type === 'text') {
    const t = sinTildes(m.text?.body ?? '');
    if (/\b(cancel|anul|no voy|no puedo|no podre|no llego)/.test(t)) return { tipo: 'listar-cancelables' };
    if (/\b(reserv|apunt|quiero ir|hueco|plaza)/.test(t)) return { tipo: 'listar-reservables' };
  }
  return { tipo: 'menu' };
}

/** «mar 13 oct · 18:00», en la hora del estudio (Madrid) y no en la del servidor, que es UTC. */
export function cuandoCorto(inicioISO: string): string {
  const d = new Date(inicioISO);
  const dia = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const hora = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${dia.replace('.', '')} · ${hora}`;
}

export interface ClaseResumen { sesionId: string; nombre: string; inicioISO: string }

export const textos = {
  saludo: (nombre: string | null, estudio: string) =>
    `¡Hola${nombre ? `, ${nombre}` : ''}! Soy el asistente de ${estudio}. ¿Qué quieres hacer?`,
  noTeConozco: (estudio: string) =>
    `No encuentro tu número en ${estudio}. Escríbenos desde el móvil con el que te diste de alta, o entra en tu app para reservar.`,
  numeroRepetido: (estudio: string) =>
    `Tu número aparece en más de una ficha de ${estudio}, así que por aquí no puedo tocar tus reservas sin equivocarme. Entra en tu app o avisa al estudio.`,
  sinReservas: 'No tienes ninguna clase próxima reservada.',
  sinClases: 'No hay clases con plaza en los próximos días. Mira la app por si hay más.',
  elegirCancelar: 'Estas son tus próximas clases. ¿Cuál quieres cancelar?',
  elegirReservar: 'Estas son las próximas clases. ¿A cuál te apuntas?',
  confirmarCancelacion: (c: ClaseResumen) =>
    `Antes de cancelar, revisa los datos:\n\n*${c.nombre}*\n${cuandoCorto(c.inicioISO)}\n\nTu lugar queda libre para otra persona. ¿Confirmas la cancelación?`,
  cancelada: (c: ClaseResumen, extra: { tardia: boolean; bonoDevuelto: boolean }) => {
    const base = `Listo. Cancelamos tu clase de *${c.nombre}* del ${cuandoCorto(c.inicioISO)}.`;
    if (extra.tardia && !extra.bonoDevuelto) return `${base}\n\nComo ha sido fuera del plazo de cancelación, la sesión no se devuelve a tu bono.`;
    if (extra.bonoDevuelto) return `${base}\n\nTe hemos devuelto la sesión.`;
    return base;
  },
  yaCancelada: 'Esa clase ya estaba cancelada.',
  mantenida: 'Perfecto, mantenemos tu clase.',
  reservada: (c: ClaseResumen) => `Hecho. Te hemos apuntado a *${c.nombre}* · ${cuandoCorto(c.inicioISO)}.`,
  enListaDeEspera: (c: ClaseResumen) => `La clase *${c.nombre}* · ${cuandoCorto(c.inicioISO)} está completa: te hemos puesto en la lista de espera.`,
  noSePuedeAqui: (enlaceApp: string | null) =>
    `Esto no lo puedo hacer por aquí.${enlaceApp ? ` Hazlo desde tu app: ${enlaceApp}` : ' Habla con el estudio.'}`,
  fallo: 'Ahora mismo no he podido hacerlo. Inténtalo en unos minutos o escribe al estudio.',
} as const;
