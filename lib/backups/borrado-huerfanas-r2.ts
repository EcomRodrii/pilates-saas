// Garantías previas al borrado de carpetas huérfanas de R2. Funciones puras.
// La confirmación del operador NO es un número: es la huella (sha256) del
// inventario exacto que revisó (claves por bucket), del entorno (buckets) y de
// la lista de estudios usada. Al ejecutar se recalcula y, si no coincide
// (mismo total con otros ids, otro entorno, lista distinta), no se borra nada.
import { createHash } from 'node:crypto';
import { DIAS_PURGA } from '../retencion/ciclo-estudios-vencidos.ts';
import type { PlanLimpieza } from './carpetas-huerfanas-r2.ts';
import { PROYECTO_PRODUCCION } from './fuente-estudios.ts';

export interface InventarioBucket { etiqueta: string; claves: string[] }
/** `proyecto`/`total`: solo presentes si la lista se leyó en directo (`leerEstudiosEnLectura`). */
export interface FuenteEstudios { ids: readonly string[]; generadoEn: string; proyecto?: string; total?: number }

/** Claves a borrar por bucket: solo las que caen en una carpeta huérfana del plan. */
export function inventarioABorrar(plan: PlanLimpieza, buckets: readonly InventarioBucket[]): InventarioBucket[] {
  const prefijos = plan.huerfanas.map(h => h.prefijo);
  return [...buckets]
    .map(b => ({ etiqueta: b.etiqueta, claves: b.claves.filter(k => prefijos.some(p => k.startsWith(p))).sort() }))
    .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta));
}

/** Huella completa (64 hex) de entorno + fuente + inventario a borrar. */
export function huellaBorrado(inventario: readonly InventarioBucket[], fuente: FuenteEstudios): string {
  const ids = [...new Set(fuente.ids)].sort();
  const canon = JSON.stringify({
    v: 1,
    entorno: inventario.map(b => b.etiqueta),
    fuente: { ids, proyecto: fuente.proyecto ?? null, total: fuente.total ?? null },
    inventario: inventario.map(b => b.claves),
  });
  return createHash('sha256').update(canon).digest('hex');
}

/** Lo que el operador teclea: los 16 primeros caracteres. */
export const LONGITUD_CONFIRMACION = 16;
export const confirmacionDe = (huella: string): string => huella.slice(0, LONGITUD_CONFIRMACION);

export const HORAS_MAX_FUENTE = 12;

export interface EntradaEvaluacion {
  plan: PlanLimpieza;
  fuente: FuenteEstudios;
  ahora: Date;
  /** Lo que el operador pasó en --confirmo. */
  confirmoOperador: string | undefined;
  /** Huella calculada AHORA sobre el inventario real. */
  huellaActual: string;
}

/** Motivos por los que NO se debe borrar. Vacío = se puede. */
export function motivosParaAbortar(e: EntradaEvaluacion): string[] {
  const m: string[] = [];
  if (e.fuente.proyecto !== PROYECTO_PRODUCCION) m.push('La lista de estudios no se leyó en directo del proyecto de producción esperado: un fichero local no sirve para borrar.');
  if (e.fuente.total === undefined || e.fuente.total !== new Set(e.fuente.ids).size) m.push('La lista de estudios no está verificada como completa (total declarado distinto de los id recibidos).');
  const t = Date.parse(e.fuente.generadoEn);
  if (!Number.isFinite(t)) m.push('La lista de estudios no trae una fecha de generación válida (generadoEn).');
  else {
    const horas = (e.ahora.getTime() - t) / 3_600_000;
    if (horas < 0) m.push('La lista de estudios tiene fecha futura.');
    else if (horas > HORAS_MAX_FUENTE) m.push(`La lista de estudios está desactualizada (${Math.floor(horas)} h; máximo ${HORAS_MAX_FUENTE} h). Vuelve a exportarla y revisa el listado.`);
  }
  if (e.plan.huerfanas.length === 0) m.push('No hay carpetas huérfanas que borrar.');
  if (e.plan.conservadas === 0) m.push('Ninguna carpeta de R2 corresponde a un estudio de la lista: parece de otro entorno.');
  const limite = e.ahora.getTime() - DIAS_PURGA * 86_400_000;
  for (const h of e.plan.huerfanas) {
    if (!h.masReciente) m.push(`${h.prefijo}: no se puede datar su última copia; no se borra.`);
    else if (Date.parse(h.masReciente) > limite) m.push(`${h.prefijo}: su última copia (${h.masReciente.slice(0, 10)}) está dentro de la retención de ${DIAS_PURGA} días (o el estudio es posterior a la lista). Exclúyela con --excluir o espera.`);
  }
  if (!e.confirmoOperador) m.push(`Falta --confirmo=${confirmacionDe(e.huellaActual)} (huella del inventario que se borraría ahora).`);
  else if (e.confirmoOperador !== confirmacionDe(e.huellaActual)) m.push('La confirmación no coincide con el inventario, entorno y lista de estudios actuales: el listado cambió o es otro entorno. Revisa de nuevo el listado.');
  return m;
}
