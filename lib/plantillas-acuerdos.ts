// ───────────────────────────────────────────────────────────
// Gestión de plantillas de acuerdos desde el panel (fase 2). Reglas PURAS y compartidas por la ruta y la
// pantalla: se prueban con `node --test`. La ruta escribe con service_role; aquí solo se decide qué entra.
// ───────────────────────────────────────────────────────────

import { esModoFirma, TEXTO_FIRMA_MAX, type ModoFirma } from './firma-acuerdos.ts';

export const NOMBRE_PLANTILLA_MAX = 80;
/** Tope por estudio, contando también las archivadas (archivar NO libera hueco): evita listas inmanejables y consultas largas en cada reserva. */
export const PLANTILLAS_MAX = 20;
export const TIPOS_AMBITO_MAX = 200;

export interface EntradaPlantilla {
  nombre: string;
  texto: string;
  modo: ModoFirma;
  obligatoria: boolean;
  /** null = todas las clases. */
  tiposClaseIds: string[] | null;
}

export type ResultadoEntrada = { ok: true; valor: EntradaPlantilla } | { ok: false; error: string };

/**
 * Valida lo que manda el navegador. `tiposDelEstudio` son los `tipos_clase.id` que existen en el estudio: un id
 * ajeno o inventado se rechaza (si no, una plantilla «con ámbito» podría no aplicarse nunca sin que nadie lo vea).
 */
export function validarEntradaPlantilla(entrada: unknown, tiposDelEstudio: ReadonlySet<string>): ResultadoEntrada {
  const malo = (error: string): ResultadoEntrada => ({ ok: false, error });
  if (typeof entrada !== 'object' || entrada === null) return malo('Petición no válida.');
  const e = entrada as Record<string, unknown>;

  const nombre = typeof e.nombre === 'string' ? e.nombre.trim() : '';
  if (!nombre) return malo('Ponle un nombre al documento.');
  if (nombre.length > NOMBRE_PLANTILLA_MAX) return malo(`El nombre admite hasta ${NOMBRE_PLANTILLA_MAX} caracteres.`);

  const texto = typeof e.texto === 'string' ? e.texto.trim() : '';
  if (!texto) return malo('Escribe el texto que tus clientes van a firmar.');
  if (texto.length > TEXTO_FIRMA_MAX) return malo(`El texto admite hasta ${TEXTO_FIRMA_MAX} caracteres.`);

  if (!esModoFirma(e.modo)) return malo('Elige cuándo firma.');
  if (typeof e.obligatoria !== 'boolean') return malo('Indica si es obligatorio.');

  let tiposClaseIds: string[] | null = null;
  if (e.tiposClaseIds !== null && e.tiposClaseIds !== undefined) {
    if (!Array.isArray(e.tiposClaseIds) || e.tiposClaseIds.some((t) => typeof t !== 'string')) return malo('Los tipos de clase no son válidos.');
    const ids = [...new Set(e.tiposClaseIds as string[])];
    if (ids.length === 0) return malo('Elige al menos un tipo de clase o déjalo en «todas las clases».');
    if (ids.length > TIPOS_AMBITO_MAX) return malo('Hay demasiados tipos de clase.');
    if (ids.some((t) => !tiposDelEstudio.has(t))) return malo('Algún tipo de clase no existe en tu estudio.');
    tiposClaseIds = ids;
  }
  return { ok: true, valor: { nombre, texto, modo: e.modo, obligatoria: e.obligatoria, tiposClaseIds } };
}
