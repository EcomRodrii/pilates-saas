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
 * Tope de lotes por ejecución y estudio: TAM_LOTE × MAX_LOTES = 2.500
 * candidatos por pasada. Cada lote relee el estudio, así que el tope acota el
 * coste y los pasos de Inngest de un estudio patológico. Lo que sobre NO se
 * pierde: el cron es diario y la deduplicación por `automation_logs` hace que
 * mañana los candidatos ya tratados no vuelvan a salir y se retome el resto.
 *
 * Inanición: un FALLIDO no deduplica, así que los fallidos de cada día vuelven a
 * ocupar los primeros puestos. Por eso los dos motores se INTERCALAN
 * (`intercalar`) y el tope es holgado: ni los de marketing quedan siempre detrás
 * de los clásicos ni un montón de fallidos agota el tope. Si aun así se agota, la
 * función lo avisa (Sentry + `topeAlcanzado` en su resultado).
 */
export const MAX_LOTES = 100;

/** Round-robin estable de dos listas: a0, b0, a1, b1… y lo que sobre de la más larga al final. */
export function intercalar<T>(a: readonly T[], b: readonly T[]): T[] {
  const out: T[] = [];
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}

/** Error de la guarda de integridad de logs: mensaje fijo, sin datos (lo guarda Inngest). */
export class LecturaParcialLogsError extends Error {
  constructor() {
    super('lectura parcial de automation_logs');
    this.name = 'LecturaParcialLogsError';
  }
}

/**
 * Guarda de integridad. `fetchAllRows` puede devolver una página de menos (avisa
 * a Sentry pero no lanza) y entonces `automationLogs` llega incompleto: el motor
 * reemitiría candidatos ya enviados (WhatsApp/aviso en la app no llevan
 * Idempotency-Key). Dentro de una ejecución los logs solo crecen, así que si un
 * lote lee MENOS que lo ya visto, la lectura fue parcial: se lanza para que
 * Inngest reintente el paso. Solo números: `logsVistos` = filas de logs de la
 * ventana + del histórico que leyó el lote; `minLogs` = el mayor valor anterior.
 */
export function verificarLecturaLogs(logsVistos: number, minLogs: number): void {
  if (logsVistos < minLogs) throw new LecturaParcialLogsError();
}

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
  /** Nº de filas de logs que leyó el lote (ventana + histórico). Alimenta `verificarLecturaLogs`. */
  logsVistos: number;
}

export function resultadoLoteVacio(): ResultadoLote {
  return {
    claves: [], ejecutados: 0, fallidos: 0, cobrosPropuestos: 0, mktEnviados: 0, mktFallidos: 0,
    firedPorRegla: {}, firedPorAuto: {}, quedan: false, logsVistos: 0,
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
  total.logsVistos = Math.max(total.logsVistos, lote.logsVistos);
}

/**
 * Contador por id = el mayor entre lo contado en los logs de BD y lo que sumaron
 * los lotes. Los logs mandan (recogen también los envíos de un lote que se
 * reintentó); lo de los lotes es el suelo. Solo ids → número.
 */
export function combinarContadores(enBD: Record<string, number>, deLotes: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of new Set([...Object.keys(enBD), ...Object.keys(deLotes)])) {
    const n = Math.max(enBD[id] ?? 0, deLotes[id] ?? 0);
    if (n > 0) out[id] = n;
  }
  return out;
}
