// ROOM 58 · Lectura de los ficheros que el banco devuelve al estudio tras una remesa SEPA (puro, sin Supabase).
//   · pain.002.001.03 (ISO 20022, «informe de estado»): el banco acepta, procesa o RECHAZA el fichero pain.008 o
//     adeudos sueltos (OrgnlEndToEndId + TxSts + motivo).
//   · camt.054.001.0x (ISO 20022, «notificación de adeudos/abonos»): entre otros, las DEVOLUCIONES de adeudos ya
//     cargados (apunte con RvslInd=true, información de devolución RtrInf o subfamilia PRDD/UPDD).
// ⚠️ NO verificado contra ficheros reales de ninguna entidad: se prueba con ficheros FICTICIOS escritos según el
// estándar. Cada banco puede variar etiquetas opcionales; lo que no se reconoce se cuenta como «no reconocido» y NO
// se aplica en silencio. No lee CSV propietarios ni Norma 43 (cuaderno 43): no se ha contrastado ninguno.

export type TipoFicheroBanco = 'pain.002' | 'camt.054';
export type EstadoBancoRemesa = 'ACEPTADA' | 'PROCESADA' | 'RECHAZADA';
export type ResultadoBanco = EstadoBancoRemesa | 'DEVUELTA';

export interface LineaBanco {
  tipo: TipoFicheroBanco;
  endToEndId: string | null;
  resultado: ResultadoBanco;
  motivo: string | null;       // código ISO (p. ej. AC01, AM04, MS03)
  importeCentimos: number | null;
  fecha: string | null;        // yyyy-mm-dd
}
export interface FicheroBanco {
  tipo: TipoFicheroBanco;
  mensajeOriginal: string | null;           // pain.002: MsgId de la remesa a la que contesta
  estadoGrupo: EstadoBancoRemesa | null;       // pain.002: estado de todo el fichero, si lo da
  motivoGrupo: string | null;
  lineas: LineaBanco[];
  noReconocidas: number;
}

const NO_ETIQUETA = '(?:[A-Za-z0-9_-]+:)?';
function bloques(xml: string, tag: string): string[] {
  const re = new RegExp(`<${NO_ETIQUETA}${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${NO_ETIQUETA}${tag}>`, 'g');
  return [...xml.matchAll(re)].map(m => m[1] ?? '');
}
function primero(xml: string, tag: string): string | null {
  const b = bloques(xml, tag)[0];
  return b === undefined ? null : b.replace(/<[^>]*>/g, '').trim() || null;
}
function destaparEntidades(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function centimos(s: string | null): number | null {
  if (!s || !/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
function fechaIso(s: string | null): string | null {
  const m = s?.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1]! : null;
}
function e2e(s: string | null): string | null {
  const v = s ? destaparEntidades(s) : null;
  return v && v !== 'NOTPROVIDED' ? v : null;
}

export function detectarTipo(xml: string): TipoFicheroBanco | null {
  if (new RegExp(`<${NO_ETIQUETA}CstmrPmtStsRpt[\\s>]`).test(xml)) return 'pain.002';
  if (new RegExp(`<${NO_ETIQUETA}BkToCstmrDbtCdtNtfctn[\\s>]`).test(xml)) return 'camt.054';
  return null;
}

function estadoPain002(s: string | null): EstadoBancoRemesa | null {
  switch (s) {
    case 'ACCP': case 'ACTC': case 'ACSP': case 'ACWC': return 'ACEPTADA';
    case 'ACSC': return 'PROCESADA';
    case 'RJCT': return 'RECHAZADA';
    default: return null; // PDNG, PART y otros: sin resultado firme, no se aplica nada
  }
}

export function leerFicheroBanco(xml: string): FicheroBanco | null {
  const tipo = detectarTipo(xml);
  if (!tipo) return null;
  if (tipo === 'pain.002') {
    const grupo = bloques(xml, 'OrgnlGrpInfAndSts')[0] ?? '';
    const lineas: LineaBanco[] = [];
    let noReconocidas = 0;
    for (const tx of bloques(xml, 'TxInfAndSts')) {
      const res = estadoPain002(primero(tx, 'TxSts'));
      const id = e2e(primero(tx, 'OrgnlEndToEndId'));
      if (!res || !id) { noReconocidas++; continue; }
      lineas.push({
        tipo, endToEndId: id, resultado: res, motivo: primero(bloques(tx, 'Rsn')[0] ?? '', 'Cd'),
        importeCentimos: centimos(primero(tx, 'InstdAmt')), fecha: fechaIso(primero(tx, 'AccptncDtTm')),
      });
    }
    return {
      tipo, mensajeOriginal: primero(grupo, 'OrgnlMsgId'), estadoGrupo: estadoPain002(primero(grupo, 'GrpSts')),
      motivoGrupo: primero(bloques(grupo, 'Rsn')[0] ?? '', 'Cd'), lineas, noReconocidas,
    };
  }
  const lineas: LineaBanco[] = [];
  let noReconocidas = 0;
  for (const ntry of bloques(xml, 'Ntry')) {
    const esDevolucion = /^true$/i.test(primero(ntry, 'RvslInd') ?? '')
      || bloques(ntry, 'RtrInf').length > 0 || ['PRDD', 'UPDD'].includes(primero(ntry, 'SubFmlyCd') ?? '');
    if (!esDevolucion) continue;                       // un abono normal no es asunto de esta lectura
    const detalles = bloques(ntry, 'TxDtls');
    const trozos = detalles.length > 0 ? detalles : [ntry];
    for (const tx of trozos) {
      const id = e2e(primero(tx, 'EndToEndId'));
      if (!id) { noReconocidas++; continue; }
      lineas.push({
        tipo, endToEndId: id, resultado: 'DEVUELTA', motivo: primero(bloques(tx, 'RtrInf')[0] ?? bloques(tx, 'Rsn')[0] ?? '', 'Cd'),
        importeCentimos: centimos(primero(tx, 'Amt') ?? primero(ntry, 'Amt')), fecha: fechaIso(primero(ntry, 'BookgDt') ?? primero(ntry, 'ValDt')),
      });
    }
  }
  return { tipo, mensajeOriginal: null, estadoGrupo: null, motivoGrupo: null, lineas, noReconocidas };
}

/** Clave estable de un hecho del banco: el mismo hecho en dos ficheros solapados se aplica una sola vez. */
export function claveLineaBanco(l: LineaBanco, sha256: (s: string) => string): string {
  return sha256([l.tipo, l.endToEndId ?? '', l.resultado, l.fecha ?? '', l.importeCentimos ?? ''].join('|'));
}

export interface Candidato { remesa_id: string; recibo_id: string; importe_centimos: number; mensaje_id: string | null }
export type Destino =
  | { tipo: 'OK'; remesaId: string; reciboId: string }
  | { tipo: 'SIN_RECIBO' | 'AMBIGUA' | 'IMPORTE_INCOMPATIBLE' | 'SIN_IMPORTE' };

/**
 * A qué recibo se atribuye un hecho del banco. Ante la duda NO se toca nada:
 *  · el EndToEndId es el id del recibo recortado a 35: dos recibos distintos pueden compartirlo → AMBIGUA;
 *  · un mismo recibo en varias remesas (reintento) solo se resuelve si el informe nombra la remesa (pain.002);
 *  · el importe del banco debe coincidir con el de la remesa; una devolución sin importe no se aplica.
 */
export function resolverDestino(cands: readonly Candidato[], l: Pick<LineaBanco, 'tipo' | 'importeCentimos' | 'resultado'>, mensajeOriginal: string | null): Destino {
  if (cands.length === 0) return { tipo: 'SIN_RECIBO' };
  if (new Set(cands.map(c => c.recibo_id)).size > 1) return { tipo: 'AMBIGUA' };
  let c: Candidato | undefined = cands[0];
  if (cands.length > 1) {
    const por = mensajeOriginal ? cands.filter(x => x.mensaje_id === mensajeOriginal) : [];
    if (l.tipo !== 'pain.002' || por.length !== 1) return { tipo: 'AMBIGUA' };
    c = por[0];
  }
  if (!c) return { tipo: 'AMBIGUA' };
  if (l.importeCentimos === null) return l.resultado === 'DEVUELTA' ? { tipo: 'SIN_IMPORTE' } : { tipo: 'OK', remesaId: c.remesa_id, reciboId: c.recibo_id };
  if (l.importeCentimos !== Number(c.importe_centimos)) return { tipo: 'IMPORTE_INCOMPATIBLE' };
  return { tipo: 'OK', remesaId: c.remesa_id, reciboId: c.recibo_id };
}
