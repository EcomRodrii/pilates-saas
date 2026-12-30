// Qué puede recibir Anthropic desde «Pregúntale a Tentare».
//
// Dos límites, leídos en el servidor en cada pregunta:
//   · «Redactar con IA» apagado (o la política del estudio sin IA): a Anthropic
//     no se le llama. Ningún filtro garantiza que un texto libre no lleve un DNI,
//     un apodo o una lesión, así que se responde aquí con las tarjetas del
//     estudio (lib/asistente/sin-ia.ts).
//   · Oposición al perfilado (art. 21 RGPD, `socios.excluir_de_perfilado`): cada
//     herramienta deja a esa persona fuera POR SU ID antes de formar lo que lee
//     el modelo, no viaja el historial ni texto libre guardado, y una pregunta
//     que la nombra no se envía. Las cifras agregadas y las tarjetas del panel
//     (van al navegador) no cambian.
//
// Puro: se prueba con `node --test`.

import { NUNCA_SON_NOMBRE, seudonimizar } from '../ai/seudonimizar.ts';
import type { PersonaDelEstudio } from './referencias.ts';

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

/**
 * ¿La pregunta nombra a quien se opuso, o lleva un correo o un teléfono? Quitar
 * solo el nombre dejaría salir lo que se cuenta de esa persona: no se envía.
 */
export function preguntaVetada(pregunta: string, personas: readonly PersonaDelEstudio[], p: Privacidad): boolean {
  if (p.opuestas.size === 0) return false;
  const lista = personas.filter(x => x.tipo === 'socia' && p.opuestas.has(x.id))
    .map((x, i) => ({ marca: `P${i}`, nombre: x.nombre, apellidos: x.apellidos }));
  return /\[(P\d+|EMAIL|TELEFONO)_\d+\]/.test(seudonimizar(pregunta, lista, NUNCA_SON_NOMBRE).texto);
}

/** Para el modelo, cuando hay quien se opuso. */
export const avisoPrivacidad = (p: Privacidad): string =>
  p.opuestas.size === 0 ? '' : ' Hay clientes que no salen en las listas que recibes, por privacidad. Los totales sí los cuentan y las tarjetas del panel los enseñan: no digas que la lista está completa.';
