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

const RE_SI = /^(si|yes|true|verdadero|1|x)$/;
/** Columnas de sí o no que preguntan si está activa: «Activa», «¿Activo?», «Bono activo», «isActive». Nunca «Inactivo». */
const preguntaSiEstaActiva = (cabecera: string) => {
  const c = limpia(cabecera.replace(/([a-z])([A-Z])/g, '$1 $2'));
  return /(^|[^a-z])(activa|activo|active|vigente)([^a-z]|$)/.test(c) && !/(^|[^a-z])(no|not|in)([^a-z]|$)/.test(c);
};

export interface EstadoLeido {
  /** `null` = el archivo no dice nada, o lo que dice no se entiende (y entonces hay `motivo`). */
  estado: EstadoSuscripcion | null;
  /** Por qué no se puede importar la fila. */
  motivo?: string;
}

/**
 * @param cabecera Nombre de la columna. Solo hace falta para «Sí»: bajo «Activa» es un estado; bajo cualquier otra
 *   («Cancelada», «Inactivo») significaría lo contrario, así que ahí no se da por buena.
 */
export function leerEstadoMembresia(celda: string | null | undefined, cabecera?: string): EstadoLeido {
  const original = String(celda ?? '').trim();
  if (!original) return { estado: null };
  const texto = limpia(original);
  const estado = POR_PALABRA.get(texto) ?? (cabecera && RE_SI.test(texto) && preguntaSiEstaActiva(cabecera) ? 'ACTIVA' : null);
  if (estado) return { estado };
  return {
    estado: null,
    motivo: `No sé qué hacer con el estado «${original.slice(0, 40)}»: no dice si está activa, en pausa, cancelada o caducada. ` +
      'Escríbelo con una de esas palabras. Si esa columna habla de otra cosa, como el pago, déjala sin asignar.',
  };
}

const RE_NO_ES_ESTADO = /fecha|date|hasta|until|desde|since|activacion|activation|civil|mail|correo/;
const RE_DE_PAGO = /pago|cobro|payment|billing|factura|invoice/;
const RE_DE_LA_MEMBRESIA = /bono|abono|membresia|membership|suscripcion|subscription|contrato|contract|plan|pack|cuota|tarifa/;

/**
 * La columna del estado del bono entre las que llevan «estado», «status» o «activa» en el nombre y no son de otro campo.
 * «Fecha de activación» o «Estado civil» no lo son. Con varias, manda la que habla del bono («Membership Status»)
 * antes que la de la persona («Status»), y la del pago queda la última.
 */
export function columnaDeEstado(cabeceras: string[], usadas: ReadonlySet<number>): number {
  const orden = (h: string) => (RE_DE_PAGO.test(h) ? 2 : RE_DE_LA_MEMBRESIA.test(h) ? 0 : 1);
  return cabeceras
    .map((h, i) => ({ i, h: limpia(h) }))
    .filter(({ i, h }) => !usadas.has(i) && /estado|status|activ[ao]/.test(h) && !RE_NO_ES_ESTADO.test(h))
    .sort((a, b) => orden(a.h) - orden(b.h) || a.i - b.i)[0]?.i ?? -1;
}
