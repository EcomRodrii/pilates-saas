// Clases que se quedan por encima de su aforo tras importar reservas.
//
// El importador no bloquea por aforo a propósito (descartar en silencio la reserva
// de alguien es peor que un aviso), pero el aviso se perdía: contaba CLASES, incluía
// clases que ya venían pasadas de aforo antes del archivo, no distinguía futuras
// (que hay que resolver YA: «Mat Suave lun 12 oct: 16 de 12») de históricas (que
// son solo historia) y la Migración Mágica ni lo enseñaba. Puro y con índice por id.

/**
 * `aforo` es el nominal de la clase; `averias` son las máquinas averiadas que solapan su sala y hora (solo se rellenan
 * en clases FUTURAS: las pasadas son historial y se comparan con el aforo nominal, como siempre).
 */
export interface SesionAforo { aforo: number; inicioMs: number; nombre: string; averias?: number }

/** Plazas utilizables de una clase: aforo nominal menos averías (mismo cálculo que `aforo_efectivo` en la base). */
export function aforoUtil(s: Pick<SesionAforo, 'aforo' | 'averias'>): number {
  return Math.max(0, s.aforo - (s.averias ?? 0));
}

/**
 * Máquinas averiadas que solapan una clase: igual que `aforo_efectivo` (0081): rangos [desde, hasta) con `hasta` nulo = abierta,
 * contra [inicio, fin) de la clase, en la misma sala.
 */
export function averiasQueSolapan(
  clase: { salaId: string | null; inicioMs: number; finMs: number },
  bloqueos: ReadonlyArray<{ salaId: string; desdeMs: number; hastaMs: number | null }>,
): number {
  if (!clase.salaId) return 0;
  let n = 0;
  for (const b of bloqueos) {
    if (b.salaId !== clase.salaId) continue;
    if (b.desdeMs < clase.finMs && clase.inicioMs < (b.hastaMs ?? Infinity)) n++;
  }
  return n;
}

export interface ResumenSobreAforo {
  /** Clases FUTURAS por encima de su aforo (lo que hay que arreglar). */
  futuras: number;
  /** Clases ya pasadas por encima del aforo (historial: informativo). */
  pasadas: number;
  /** Las peores futuras, en frase: «Mat Suave · lun 12 oct 08:00: 16 reservas para 12 plazas». */
  detalle: string[];
}

export function resumirSobreAforo(
  ocupadas: ReadonlyMap<string, number>,
  sesiones: ReadonlyMap<string, SesionAforo>,
  tocadas: ReadonlySet<string>,
  ahoraMs: number,
  formatoFecha: (ms: number) => string,
  maxDetalle = 5,
): ResumenSobreAforo {
  let futuras = 0;
  let pasadas = 0;
  const peores: { exceso: number; frase: string }[] = [];
  for (const id of tocadas) {
    const s = sesiones.get(id);
    const n = ocupadas.get(id) ?? 0;
    if (!s || s.aforo <= 0 || n <= aforoUtil(s)) continue;
    if (s.inicioMs > ahoraMs) {
      futuras++;
      peores.push({ exceso: n - aforoUtil(s), frase: `${s.nombre} · ${formatoFecha(s.inicioMs)}: ${n} reservas para ${aforoUtil(s)} plazas` });
    } else {
      pasadas++;
    }
  }
  peores.sort((a, b) => b.exceso - a.exceso);
  return { futuras, pasadas, detalle: peores.slice(0, maxDetalle).map(p => p.frase) };
}

/**
 * Clases del archivo que no caben en su aforo y a cuánto habría que subirlo
 * (las reservas que ocuparían plaza). Solo las que toca el archivo: una que ya
 * venía pasada de aforo antes de importar no es cosa suya.
 */
export function aforoNecesario(
  ocupadas: ReadonlyMap<string, number>,
  sesiones: ReadonlyMap<string, SesionAforo>,
  tocadas: ReadonlySet<string>,
): { sesionId: string; nuevoAforo: number }[] {
  const out: { sesionId: string; nuevoAforo: number }[] = [];
  for (const id of tocadas) {
    const s = sesiones.get(id);
    const n = ocupadas.get(id) ?? 0;
    if (!s || s.aforo <= 0 || n <= aforoUtil(s)) continue;
    // `nuevoAforo` es el aforo NOMINAL al que habría que subir: lo necesario más las plazas que las averías restan.
    out.push({ sesionId: id, nuevoAforo: n + (s.averias ?? 0) });
  }
  return out;
}
