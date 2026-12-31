// Cuándo «Pregúntale a Tentare» puede llamar a Anthropic.
//
// Dos límites, leídos en el servidor en cada pregunta:
//   · «Redactar con IA» apagado (o la política del estudio sin IA).
//   · Alguien se ha opuesto al perfilado o ha limitado el uso de sus datos
//     (arts. 21 y 18 RGPD, lib/privacidad/sin-marketing.ts).
// En los dos casos NO se llama: ningún filtro garantiza que un texto escrito a
// mano, o un nombre que el estudio configura (clase, sala, plan, estudio), no
// señale a una persona. Se responde aquí con las tarjetas del panel, que sí
// llevan los nombres reales porque solo van al navegador (lib/asistente/sin-ia.ts).
//
// Puro: se prueba con `node --test`.

import type { NombreHerramienta } from './tipos.ts';

export interface Privacidad {
  conClientes: boolean;
  opuestas: ReadonlySet<string>;
}

/** `null` si no se puede leer la oposición: entonces NO se llama a Anthropic. */
export async function leerPrivacidad(studioId: string, lee: {
  iaActiva: (studioId: string) => Promise<boolean>;
  opuestas: (studioId: string) => Promise<string[]>;
}): Promise<Privacidad | null> {
  try {
    const [conClientes, ids] = await Promise.all([lee.iaActiva(studioId), lee.opuestas(studioId)]);
    return { conClientes, opuestas: new Set(ids) };
  } catch {
    return null;
  }
}

export const puedeLlamarAlModelo = (p: Privacidad): boolean => p.conClientes && p.opuestas.size === 0;

/**
 * ¿Se puede enseñar una recomendación automática? Con alguien opuesto, solo si se
 * sabe POR SU ID de quién es y no se opuso: las que van sin persona pueden
 * nombrar a cualquiera en su texto.
 */
export const puedeSugerirse = (socioId: string | null | undefined, opuestas: ReadonlySet<string> | undefined): boolean =>
  !opuestas?.size || (!!socioId && !opuestas.has(socioId));

/** Las preguntas que se saben contestar aquí, con la consulta que responde cada una. */
export const CONSULTAS_LOCALES: readonly { texto: string; herramienta: NombreHerramienta; entrada: Record<string, string | number> }[] = [
  { texto: '¿Cuántos clientes activos tengo?', herramienta: 'contar_alumnas', entrada: {} },
  { texto: '¿Qué clases hay hoy?', herramienta: 'agenda_del_dia', entrada: { dia: 'hoy', fecha: '' } },
  { texto: '¿Qué clases hay mañana?', herramienta: 'agenda_del_dia', entrada: { dia: 'manana', fecha: '' } },
  { texto: '¿Qué debería revisar hoy?', herramienta: 'que_revisar_hoy', entrada: {} },
  { texto: 'Hazme un resumen del estudio', herramienta: 'resumen_del_estudio', entrada: {} },
  { texto: '¿Cuánto he facturado este mes?', herramienta: 'facturacion_del_periodo', entrada: { periodo: 'mes', cual: 'actual' } },
  { texto: '¿Qué pagos tengo pendientes?', herramienta: 'pagos_pendientes', entrada: { orden: 'mas_antiguos' } },
  { texto: '¿Quién lleva más de un mes sin venir?', herramienta: 'alumnas_sin_venir', entrada: { orden: 'mas_recientes' } },
  { texto: '¿Qué bonos caducan pronto?', herramienta: 'bonos_por_caducar', entrada: { dias: 14 } },
];

// Coincidencia ENTERA, sin mirar mayúsculas, tildes, signos ni espacios.
const clave = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const consultaLocal = (pregunta: string) => CONSULTAS_LOCALES.find(c => clave(c.texto) === clave(pregunta)) ?? null;
