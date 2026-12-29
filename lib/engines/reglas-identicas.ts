import { mensajesPersonalizados } from './mensajes-automatizacion.ts';
import type { AutomationRule } from '../types.ts';

/** Lo que decide qué envía una regla. Nombre, descripción, icono y contadores no. */
export function identidadRegla(r: AutomationRule): string {
  return JSON.stringify(
    [r.studioId, r.trigger, { ...r.condicion, mensajes: mensajesPersonalizados(r) }, r.pasos],
    (_clave, v) => v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

/** Los ids de `regla` y de sus copias idénticas. */
export function idsDeCopiasIdenticas(reglas: readonly AutomationRule[], regla: AutomationRule): string[] {
  const identidad = identidadRegla(regla);
  return reglas.filter(r => identidadRegla(r) === identidad).map(r => r.id);
}
