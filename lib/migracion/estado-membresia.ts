// El estado de un bono o de una cuota, tal y como lo escribe el software anterior.
//
// Hay TRES respuestas, y no dos:
//   · vacío     → el archivo no dice nada. Entra ACTIVA, o EXPIRADA si su fecha de fin ya pasó
//                 (lo decide `cicloDeMembresiaImportada`).
//   · entendido → uno de los cuatro estados de Tentare.
//   · ilegible  → dice algo que no sabemos leer: la fila NO se importa y se explica por qué.
//
// ⚠️ Es dinero. Antes lo ilegible se leía como vacío, y vacío es «activa»: un bono «Vencida», «Finalizada» o
// «Congelada» sin fecha de fin volvía a entrar vigente y con todas sus sesiones. Por eso esta lista solo reconoce
// el texto COMPLETO de la celda: con trozos, «Inactiva» o «Pendiente de activar» contienen «activa».

import type { EstadoSuscripcion } from '../types.ts';

const PALABRAS: Record<EstadoSuscripcion, string[]> = {
  ACTIVA: [
    'activa', 'activo', 'active', 'activada', 'activado', 'vigente', 'en vigor', 'en curso',
    'valida', 'valido', 'valid', 'alta', 'de alta', 'suscrita', 'suscrito', 'subscribed',
  ],
  PAUSADA: [
    'pausada', 'pausado', 'paused', 'en pausa', 'on hold', 'congelada', 'congelado', 'frozen',
    'suspendida', 'suspendido', 'suspended',
  ],
  CANCELADA: [
    'cancelada', 'cancelado', 'canceled', 'cancelled', 'anulada', 'anulado', 'baja', 'de baja', 'terminated',
  ],
  EXPIRADA: [
    'expirada', 'expirado', 'expired', 'caducada', 'caducado', 'vencida', 'vencido',
    'finalizada', 'finalizado', 'terminada', 'terminado', 'finished', 'ended',
    'completada', 'completado', 'completed', 'agotada', 'agotado', 'consumida', 'consumido',
  ],
};

const POR_PALABRA = new Map(
  (Object.entries(PALABRAS) as [EstadoSuscripcion, string[]][]).flatMap(([estado, ps]) => ps.map((p) => [p, estado] as const)),
);

/** Sin tildes ni mayúsculas, y con «_», «-» y espacios de más como un solo espacio: «EN_PAUSA» = «en pausa». */
const limpia = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s_-]+/g, ' ').replace(/\.+$/, '').trim();

const BONO = '(?:bono|abono|membresia|membership|suscripcion|subscription|contrato|contract|plan|pack|cuota|tarifa)';
const PERSONA = '(?:clienta|cliente|socia|socio|alumna|alumno|usuaria|usuario|miembro|client|customer|member|user|account|cuenta)';
const palabra = (p: string) => new RegExp(`(^| )${p}( |$)`);
const RE_BONO = palabra(BONO);
const RE_PERSONA = palabra(PERSONA);
const RE_PAGO = palabra('(?:pagos?|pagad[ao]|cobros?|payments?|paid|billing|facturas?|invoices?)');
const RE_INACTIVA = palabra('inactiv[aeo]');
const RE_SI = /^(si|yes|true|verdadero|1|x)$/;
/** «Activa», «¿Activo?», «Bono activo», «isActive», «Activa (sí/no)»… Lista cerrada: «Sin bono activo» o «Meses activo» no preguntan eso. */
const RE_SI_ESTA_ACTIVA = new RegExp(`^(es |is ?|esta )?((${BONO}|${PERSONA}) )?(es |is |esta )?(activ[ao]|active|vigente)( (si|yes) no)?$`);

/** El nombre de una columna en palabras sueltas: «isActive» = «is active», «Status (updated)» = «status updated». */
const nombreDeColumna = (c: string) =>
  limpia(c.replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/[^a-z0-9]+/g, ' ').trim();

export interface EstadoLeido {
  /** `null` = el archivo no dice nada, o lo que dice no se entiende (y entonces hay `motivo`). */
  estado: EstadoSuscripcion | null;
  /** Por qué no se puede importar la fila. */
  motivo?: string;
}

/**
 * @param cabecera Nombre de la columna. «Sí» bajo «Activa» es un estado; bajo cualquier otra («Cancelada», «Inactivo»)
 *   significaría lo contrario, así que ahí no se da por bueno. Y bajo «Estado de pago», «Completado» es pagado y
 *   «Vencido» es que debe: esa columna no dice nada del bono, y no se interpreta.
 */
export function leerEstadoMembresia(celda: string | null | undefined, cabecera?: string): EstadoLeido {
  const original = String(celda ?? '').trim();
  if (!original) return { estado: null };
  const columna = nombreDeColumna(cabecera ?? '');
  if (RE_PAGO.test(columna)) {
    return { estado: null, motivo: `La columna «${cabecera}» habla del pago, no de si el bono sigue activo. Déjala sin asignar o elige la del estado.` };
  }
  const texto = limpia(original);
  const estado = POR_PALABRA.get(texto) ?? (RE_SI.test(texto) && RE_SI_ESTA_ACTIVA.test(columna) ? 'ACTIVA' : null);
  if (estado) return { estado };
  return {
    estado: null,
    motivo: `No sé qué hacer con el estado «${original.slice(0, 40)}»: no dice si está activa, en pausa, cancelada o caducada. ` +
      'Escríbelo con una de esas palabras. Si esa columna habla de otra cosa, como el pago, déjala sin asignar.',
  };
}

const RE_NO_ES_ESTADO = /^(fecha|date) | (fecha|date|hasta|until|desde|since)$|(^| )(civil|marital|e ?mail|mail|correo)( |$)/;

/**
 * Cuánto se puede fiar uno de que esa columna lleve el estado del BONO (0 = lo dice su nombre), o `null` si es otra cosa:
 * «Fecha de activación», «Estado civil»… Una que solo hable de la persona o del pago se elige si no hay otra: así su
 * «Baja» o su «Impagado» se ven y se explican, en vez de entrar como un bono activo.
 */
function confianzaComoEstado(cabecera: string): number | null {
  const h = nombreDeColumna(cabecera);
  if (RE_NO_ES_ESTADO.test(h)) return null;
  const esEstado = /estado|status|estatus/.test(h) || /^situacion( del? (la )?|$)/.test(h);
  if (!esEstado && !RE_SI_ESTA_ACTIVA.test(h) && !RE_INACTIVA.test(h)) return null;
  if (RE_PAGO.test(h)) return 5;
  if (RE_PERSONA.test(h) && !RE_BONO.test(h)) return 4;
  if (!esEstado) return 3;
  if (RE_BONO.test(h)) return 0;
  return /^(estado|status|estatus|situacion)$/.test(h) ? 1 : 2;
}

/** La columna del estado del bono, o -1. A igual confianza, la primera. */
export function columnaDeEstado(cabeceras: string[], usadas: ReadonlySet<number>): number {
  return cabeceras
    .map((c, i) => ({ i, orden: usadas.has(i) ? null : confianzaComoEstado(c) }))
    .filter((c): c is { i: number; orden: number } => c.orden !== null)
    .sort((a, b) => a.orden - b.orden || a.i - b.i)[0]?.i ?? -1;
}

/**
 * Las demás columnas que también hablan del estado del bono, con tanta confianza como la elegida o más («Status» junto a
 * «Membership Status»). Si alguna dice que no sigue activo y la elegida no, la fila no se importa: no se escoge la que lo
 * dejaría activo. La de la persona o la del pago no cuentan junto a la del bono: pueden decir otra cosa.
 */
export function otrasColumnasDeEstado(cabeceras: string[], elegida: number, usadas: ReadonlySet<number>): number[] {
  const tope = Math.max(1, confianzaComoEstado(cabeceras[elegida] ?? '') ?? 1);
  return cabeceras.flatMap((c, i) => {
    const orden = usadas.has(i) ? null : confianzaComoEstado(c);
    return orden !== null && orden < 5 && (orden <= tope || orden === 3) ? [i] : [];
  });
}

/** Terminado, cancelado, en pausa… o «No» en una columna que pregunta si está activa. Vacío no dice nada. */
export function diceQueNoSigueActivo(celda: string, cabecera: string): boolean {
  const { estado, motivo } = leerEstadoMembresia(celda, cabecera);
  return motivo ? RE_SI_ESTA_ACTIVA.test(nombreDeColumna(cabecera)) : estado !== null && estado !== 'ACTIVA';
}
