// ─────────────────────────────────────────────────────────────────────────────
// ROTACIÓN DE LA CLAVE DE LOS IBAN: recifrado masivo, idempotente, reanudable y verificable.
//
// Cubre las dos columnas con IBAN cifrado: `mandatos_sepa.iban` (alumnas) y `studios.sepa_iban` (cuenta acreedora del
// estudio; las filas antiguas en claro se cifran por primera vez aquí).
//
//  · SIMULACIÓN por defecto: decide y audita lo que haría, no escribe en las tablas de datos.
//  · IDEMPOTENTE: lo que ya está con la clave actual se deja (AL_DIA); repetir no cambia nada.
//  · REANUDABLE: recorre por id en lotes; si se corta, se repite el mismo comando (o `desde` = último id) y sigue.
//  · SEGURO ante carreras: la escritura es compare-and-set sobre el valor anterior; si alguien cambió el IBAN
//    entre la lectura y la escritura, es CONFLICTO y no se pisa nada.
//  · VERIFICADO: tras escribir se RELEE y se descifra con la clave actual SOLA; si no da el mismo IBAN, se restaura el
//    valor anterior y se anota ERROR.
//  · AUDITADO: cada fila deja un registro con los ids (no secretos) de las claves, nunca el IBAN.
//
// `verificarEstado` dice si la clave anterior se puede retirar. Solo si NO queda ninguna fila con otra clave, en claro
// o ilegible Y alguien ha atestiguado expresamente que las COPIAS DE SEGURIDAD se pueden restaurar (referencia de la
// comprobación): una copia anterior al recifrado solo se descifra con la clave anterior.
//
// Puro: la base de datos entra por `AlmacenIban`. Sin `server-only` ni `@/` para poder probarlo con node --test.
// ─────────────────────────────────────────────────────────────────────────────
import type { ClavesCredenciales } from '../integraciones/cifrado-credenciales.ts';
import { idDeClave } from '../integraciones/cifrado-credenciales.ts';
import {
  cifrarIban, cifrarIbanEstudio, descifrarIban, idClaveDeCifrado, leerIbanEstudio, ultimos4,
} from './iban-cifrado.ts';

export type TablaIban = 'mandatos_sepa' | 'studios';
export const TABLAS_IBAN: TablaIban[] = ['mandatos_sepa', 'studios'];

export interface FilaIban { tabla: TablaIban; id: string; studioId: string; valor: string }
export type ResultadoFila = 'RECIFRADO' | 'CIFRADO_LEGADO' | 'AL_DIA' | 'ERROR' | 'CONFLICTO';
export interface RegistroRecifrado {
  ejecucionId: string; modo: 'SIMULACION' | 'EJECUCION'; tabla: TablaIban; registroId: string; studioId: string;
  resultado: ResultadoFila; claveOrigen: string | null; claveDestino: string | null; detalle?: string;
}
export interface AlmacenIban {
  /** Filas con valor, ordenadas por id, con id > `despuesDe`. */
  listar(tabla: TablaIban, despuesDe: string | null, limite: number): Promise<FilaIban[]>;
  /** Compare-and-set: escribe `nuevo` solo si el valor sigue siendo `fila.valor`. */
  actualizar(fila: FilaIban, nuevo: string, ultimos4: string): Promise<'OK' | 'CONFLICTO'>;
  /** Restaura `anterior` si el valor sigue siendo `nuevo` (deshacer tras una verificación fallida). */
  restaurar(fila: FilaIban, nuevo: string): Promise<boolean>;
  releer(tabla: TablaIban, id: string): Promise<string | null>;
  auditar(r: RegistroRecifrado): Promise<void>;
}

type Plan =
  | { accion: 'AL_DIA'; claveOrigen: string | null }
  | { accion: 'RECIFRAR' | 'CIFRAR_LEGADO'; claro: string; nuevo: string; claveOrigen: string | null; claveDestino: string }
  | { accion: 'ERROR'; motivo: string; claveOrigen: string | null };

const claroDe = (f: FilaIban, claves: ClavesCredenciales): string | null =>
  f.tabla === 'mandatos_sepa' ? descifrarIban(f.valor, f.studioId, f.id, claves) : (leerIbanEstudio(f.valor, f.studioId, claves)?.iban ?? null);

/** Qué hay que hacer con una fila. No escribe nada. */
export function planificarFila(f: FilaIban, claves: ClavesCredenciales): Plan {
  const claveOrigen = idClaveDeCifrado(f.valor);
  if (!claves.actual || claves.malformada) return { accion: 'ERROR', motivo: 'sin clave actual válida', claveOrigen };
  const actual = idDeClave(claves.actual);
  if (claveOrigen === actual) {
    return claroDe(f, claves) ? { accion: 'AL_DIA', claveOrigen } : { accion: 'ERROR', motivo: 'no se descifra con la clave actual', claveOrigen };
  }
  const claro = claroDe(f, claves);
  if (!claro) {
    return { accion: 'ERROR', motivo: claveOrigen === null && f.tabla === 'mandatos_sepa' ? 'IBAN de mandato en claro (no debería existir)' : 'no se descifra (clave desconocida o dato alterado)', claveOrigen };
  }
  const nuevo = f.tabla === 'mandatos_sepa' ? cifrarIban(claro, f.studioId, f.id, claves) : cifrarIbanEstudio(claro, f.studioId, claves);
  if (!nuevo) return { accion: 'ERROR', motivo: 'no se pudo cifrar', claveOrigen };
  return { accion: claveOrigen === null ? 'CIFRAR_LEGADO' : 'RECIFRAR', claro, nuevo, claveOrigen, claveDestino: actual };
}

export interface ResumenRecifrado {
  ejecucionId: string; modo: 'SIMULACION' | 'EJECUCION';
  total: number; recifradas: number; cifradasLegado: number; alDia: number; errores: number; conflictos: number;
  /** Último id procesado por tabla: para reanudar. */
  cursor: Record<TablaIban, string | null>; completo: boolean;
}

export async function ejecutarRecifrado(p: {
  almacen: AlmacenIban; claves: ClavesCredenciales; modo: 'SIMULACION' | 'EJECUCION'; ejecucionId: string;
  lote?: number; desde?: Partial<Record<TablaIban, string | null>>; maxFilas?: number;
}): Promise<ResumenRecifrado> {
  const lote = p.lote ?? 200;
  const r: ResumenRecifrado = {
    ejecucionId: p.ejecucionId, modo: p.modo, total: 0, recifradas: 0, cifradasLegado: 0, alDia: 0, errores: 0, conflictos: 0,
    cursor: { mandatos_sepa: p.desde?.mandatos_sepa ?? null, studios: p.desde?.studios ?? null }, completo: false,
  };
  const registrar = (f: FilaIban, resultado: ResultadoFila, extra: Partial<RegistroRecifrado> = {}) =>
    p.almacen.auditar({ ejecucionId: p.ejecucionId, modo: p.modo, tabla: f.tabla, registroId: f.id, studioId: f.studioId, resultado, claveOrigen: null, claveDestino: null, ...extra });

  for (const tabla of TABLAS_IBAN) {
    for (;;) {
      const filas = await p.almacen.listar(tabla, r.cursor[tabla], lote);
      if (filas.length === 0) break;
      for (const f of filas) {
        if (p.maxFilas !== undefined && r.total >= p.maxFilas) return r; // parada limpia; `completo` sigue false
        r.total++;
        r.cursor[tabla] = f.id;
        const plan = planificarFila(f, p.claves);
        if (plan.accion === 'AL_DIA') { r.alDia++; await registrar(f, 'AL_DIA', { claveOrigen: plan.claveOrigen }); continue; }
        if (plan.accion === 'ERROR') { r.errores++; await registrar(f, 'ERROR', { claveOrigen: plan.claveOrigen, detalle: plan.motivo }); continue; }
        if (p.modo === 'SIMULACION') {
          if (plan.accion === 'RECIFRAR') r.recifradas++; else r.cifradasLegado++;
          await registrar(f, plan.accion === 'RECIFRAR' ? 'RECIFRADO' : 'CIFRADO_LEGADO', { claveOrigen: plan.claveOrigen, claveDestino: plan.claveDestino });
          continue;
        }
        const est = await p.almacen.actualizar(f, plan.nuevo, ultimos4(plan.claro));
        if (est === 'CONFLICTO') { r.conflictos++; await registrar(f, 'CONFLICTO', { claveOrigen: plan.claveOrigen, claveDestino: plan.claveDestino, detalle: 'el valor cambió durante el recifrado; no se pisa' }); continue; }
        // Verificación: lo escrito, releído, se descifra SOLO con la clave actual y da el mismo IBAN.
        const releido = await p.almacen.releer(tabla, f.id);
        const solaActual: ClavesCredenciales = { actual: p.claves.actual, anterior: null, malformada: false };
        const ok = releido !== null && claroDe({ ...f, valor: releido }, solaActual) === plan.claro;
        if (!ok) {
          const restaurada = await p.almacen.restaurar(f, plan.nuevo);
          r.errores++;
          await registrar(f, 'ERROR', { claveOrigen: plan.claveOrigen, claveDestino: plan.claveDestino, detalle: `verificación fallida tras escribir; valor anterior ${restaurada ? 'restaurado' : 'NO restaurado (revisar a mano)'}` });
          continue;
        }
        if (plan.accion === 'RECIFRAR') r.recifradas++; else r.cifradasLegado++;
        await registrar(f, plan.accion === 'RECIFRAR' ? 'RECIFRADO' : 'CIFRADO_LEGADO', { claveOrigen: plan.claveOrigen, claveDestino: plan.claveDestino });
      }
      if (filas.length < lote) break;
    }
  }
  r.completo = true;
  return r;
}

export interface EstadoClaves {
  total: number; conClaveActual: number; conOtraClave: number; enClaro: number; ilegibles: number;
  porClave: Record<string, number>;
  /** `true` solo si todo está con la clave actual Y las copias de seguridad están atestiguadas. */
  claveAnteriorRetirable: boolean; motivos: string[];
}

/** Recorre TODO y cuenta. No escribe. `copiasVerificadas`: referencia de la comprobación de restauración de copias (texto no vacío). */
export async function verificarEstado(p: { almacen: AlmacenIban; claves: ClavesCredenciales; copiasVerificadas?: string | null; lote?: number }): Promise<EstadoClaves> {
  const lote = p.lote ?? 500;
  const e: EstadoClaves = { total: 0, conClaveActual: 0, conOtraClave: 0, enClaro: 0, ilegibles: 0, porClave: {}, claveAnteriorRetirable: false, motivos: [] };
  const actual = p.claves.actual ? idDeClave(p.claves.actual) : null;
  for (const tabla of TABLAS_IBAN) {
    let cursor: string | null = null;
    for (;;) {
      const filas = await p.almacen.listar(tabla, cursor, lote);
      for (const f of filas) {
        e.total++; cursor = f.id;
        const kid = idClaveDeCifrado(f.valor);
        if (kid === null) { e.enClaro++; continue; }
        e.porClave[kid] = (e.porClave[kid] ?? 0) + 1;
        if (!claroDe(f, p.claves)) { e.ilegibles++; continue; }
        if (kid === actual) e.conClaveActual++; else e.conOtraClave++;
      }
      if (filas.length < lote) break;
    }
  }
  if (!actual) e.motivos.push('no hay clave actual válida');
  if (e.conOtraClave > 0) e.motivos.push(`${e.conOtraClave} fila(s) siguen con otra clave`);
  if (e.enClaro > 0) e.motivos.push(`${e.enClaro} fila(s) siguen en claro`);
  if (e.ilegibles > 0) e.motivos.push(`${e.ilegibles} fila(s) no se descifran`);
  if (!p.copiasVerificadas || p.copiasVerificadas.trim().length < 5) e.motivos.push('falta atestiguar la restauración de copias de seguridad (referencia de la comprobación)');
  e.claveAnteriorRetirable = e.motivos.length === 0;
  return e;
}
