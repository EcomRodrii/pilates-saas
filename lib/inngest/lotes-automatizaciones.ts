// Lógica PURA del procesado por lotes de `procesarEstudioAutomatizaciones`
// (lib/inngest/automatizaciones.ts). Sin imports de servidor: se prueba con el
// runner nativo.
//
// POR QUÉ EXISTE. Inngest (EE. UU.) persiste TODO lo que devuelve un `step.run`
// y también sus errores. Antes el estudio entero (socias con nombre, email,
// teléfono y nacimiento, reservas, recibos, logs con el mensaje a la clienta…)
// viajaba como resultado del paso `fetch-data`, y cada candidato completo se
// reconstruía fuera de los pasos. Ahora los datos y el cálculo viven DENTRO de
// un paso por lotes, y lo único que sale de él son ids (uuid), contadores y
// booleanos: estas claves, los recuentos y los ids de regla/automatización.
//
// Nada de este módulo debe recibir ni devolver nombre, email, teléfono,
// mensaje ni notas: solo ids, enums y contadores.

/** Candidatos que procesa cada paso `procesar-lote-N`. */
export const TAM_LOTE = 25;

/**
 * Tope de lotes por ejecución y estudio: TAM_LOTE × MAX_LOTES = 1.000
 * candidatos por pasada. Cada lote relee el estudio, así que el tope acota el
 * coste y los pasos de Inngest de un estudio patológico. Lo que sobre NO se
 * pierde: el cron es diario y la deduplicación por `automation_logs` hace que
 * mañana los candidatos ya tratados no vuelvan a salir y se retome el resto.
 */
export const MAX_LOTES = 40;

/** Lo que el motor clásico expone del candidato y que basta para identificarlo. */
export interface IdentidadCandidatoClasico {
  rule: { id: string };
  socio?: { id: string } | null;
  reciboId?: string | null;
  accion: string;
  /** Solo se usa, hasheado, para distinguir candidatos sin socia ni recibo. */
  notaInterna?: string | null;
  titulo: string;
}

export interface IdentidadCandidatoMkt {
  automatizacion: { id: string };
  socio: { id: string };
}

// Hash corto NO criptográfico (FNV-1a de 32 bits) — solo para desambiguar
// dentro de un id determinista, no necesita resistir colisiones adversarias,
// solo dar el mismo valor para el mismo texto. (Movido tal cual desde
// automatizaciones.ts: lo comparten `logIdCandidato` y las claves de lote.)
export function hashCorto(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Clave estable del candidato clásico: SOLO ids y enums. Misma identidad que el
 * id determinista de su log (`logIdCandidato`), salvo el día (la ejecución es de
 * un solo día). Sin socia ni recibo (CLASE_LLENA_RECURRENTE puede dar varias
 * franjas el mismo día) se desambigua con un hash de la nota interna, que ahí
 * lleva la franja y no datos de ninguna persona; es un hash, no el texto.
 */
export function claveCandidatoClasico(c: IdentidadCandidatoClasico): string {
  const socioId = c.socio?.id ?? '-';
  const reciboId = c.reciboId ?? '-';
  const sufijo = socioId === '-' && reciboId === '-' ? `:${hashCorto(c.notaInterna ?? c.titulo)}` : '';
  return `c:${c.rule.id}:${socioId}:${reciboId}:${c.accion}${sufijo}`;
}

/** Clave estable del candidato de marketing: (automatización, socia). */
export function claveCandidatoMkt(c: IdentidadCandidatoMkt): string {
  return `m:${c.automatizacion.id}:${c.socio.id}`;
}

/**
 * Elige el siguiente lote: descarta lo ya tratado en ESTA ejecución (las claves
 * recibidas), colapsa claves repetidas (mismo log determinista: procesarlas dos
 * veces sería reenviar) y toma los `tam` primeros respetando el orden de
 * entrada. `quedan` dice si hay más pendientes tras este lote.
 *
 * Por qué hace falta excluir por clave y no basta la dedup por `automation_logs`:
 * un FALLIDO no deduplica (se reintenta mañana a propósito) y en `dry` no se
 * escribe ningún log; sin la exclusión, el siguiente lote recalcularía el mismo
 * candidato y no terminaría nunca.
 */
export function seleccionarLote<T extends { clave: string }>(
  candidatos: readonly T[],
  yaTratadas: Iterable<string>,
  tam: number = TAM_LOTE,
): { lote: T[]; quedan: boolean } {
  const excluidas = new Set(yaTratadas);
  const vistas = new Set<string>();
  const pendientes: T[] = [];
  for (const c of candidatos) {
    if (excluidas.has(c.clave) || vistas.has(c.clave)) continue;
    vistas.add(c.clave);
    pendientes.push(c);
  }
  const n = Math.max(0, Math.floor(tam));
  return { lote: pendientes.slice(0, n), quedan: pendientes.length > n };
}

/**
 * Lo único que devuelve un paso `procesar-lote-N` (y por tanto lo único que
 * guarda Inngest): ids, contadores y un booleano. Nunca un log, un candidato ni
 * un mensaje.
 */
export interface ResultadoLote {
  claves: string[];
  ejecutados: number;
  fallidos: number;
  cobrosPropuestos: number;
  mktEnviados: number;
  mktFallidos: number;
  firedPorRegla: Record<string, number>;
  firedPorAuto: Record<string, number>;
  quedan: boolean;
}

export function resultadoLoteVacio(): ResultadoLote {
  return {
    claves: [], ejecutados: 0, fallidos: 0, cobrosPropuestos: 0, mktEnviados: 0, mktFallidos: 0,
    firedPorRegla: {}, firedPorAuto: {}, quedan: false,
  };
}

function sumar(m: Record<string, number>, id: string) {
  m[id] = (m[id] ?? 0) + 1;
}

/**
 * Anota el resultado de un candidato clásico. COBRAR_RECIBO solo se propone (se
 * cuenta aparte y nunca suma como ejecutado: requiere aprobación). AU-12
 * (auditoría 2026-09-22): el contador «Ejecutada N veces» suma solo lo
 * EJECUTADO, no los candidatos ni los fallidos.
 */
export function anotarClasico(acc: ResultadoLote, c: { ruleId: string; accion: string }, resultado: string): void {
  if (c.accion === 'COBRAR_RECIBO') acc.cobrosPropuestos++;
  else if (resultado === 'EJECUTADO') acc.ejecutados++;
  else if (resultado === 'FALLIDO') acc.fallidos++;
  if (resultado === 'EJECUTADO') sumar(acc.firedPorRegla, c.ruleId);
}

/** Igual para marketing (AU-12: solo lo realmente EJECUTADO cuenta para la automatización). */
export function anotarMkt(acc: ResultadoLote, automatizacionId: string, resultado: string): void {
  if (resultado === 'EJECUTADO') {
    acc.mktEnviados++;
    sumar(acc.firedPorAuto, automatizacionId);
  } else if (resultado === 'FALLIDO') {
    acc.mktFallidos++;
  }
}

/** Acumula el resultado de un lote en el total de la ejecución (muta `total`). */
export function acumularLote(total: ResultadoLote, lote: ResultadoLote): void {
  total.claves.push(...lote.claves);
  total.ejecutados += lote.ejecutados;
  total.fallidos += lote.fallidos;
  total.cobrosPropuestos += lote.cobrosPropuestos;
  total.mktEnviados += lote.mktEnviados;
  total.mktFallidos += lote.mktFallidos;
  for (const [id, n] of Object.entries(lote.firedPorRegla)) total.firedPorRegla[id] = (total.firedPorRegla[id] ?? 0) + n;
  for (const [id, n] of Object.entries(lote.firedPorAuto)) total.firedPorAuto[id] = (total.firedPorAuto[id] ?? 0) + n;
  total.quedan = lote.quedan;
}
