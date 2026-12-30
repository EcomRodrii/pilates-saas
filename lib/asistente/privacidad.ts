// Qué puede recibir Anthropic desde «Pregúntale a Tentare».
//
// Dos límites, leídos en el servidor en cada pregunta:
//   · «Redactar con IA» apagado (o la política del estudio sin IA): a Anthropic
//     no se le llama. Ningún filtro garantiza que un texto libre no lleve un DNI,
//     un apodo o una lesión, así que se responde aquí con las tarjetas del
//     estudio (lib/asistente/sin-ia.ts).
//   · Oposición al perfilado (art. 21 RGPD, `socios.excluir_de_perfilado`): cada
//     herramienta deja a esa persona fuera POR SU ID antes de formar lo que lee
//     el modelo y no viaja historial ni texto libre, ni el guardado ni el que
//     se escribe ahora: ningún filtro reconoce un apodo, un DNI o «la de la
//     rodilla». Solo salen las consultas cerradas de abajo, con su texto de
//     catálogo; lo demás se responde aquí. Las cifras agregadas y las tarjetas
//     del panel (van al navegador) no cambian.
//
// Puro: se prueba con `node --test`.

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

/** Las consultas que valen con alguien opuesto: texto fijo, sin datos de nadie. */
export const CONSULTAS_CERRADAS = [
  '¿Cuántos clientes activos tengo?',
  '¿Qué clases hay hoy?',
  '¿Qué clases hay mañana?',
  '¿Qué debería revisar hoy?',
  'Hazme un resumen del estudio',
  '¿Cuánto he facturado este mes?',
  '¿Qué pagos tengo pendientes?',
  '¿Quién lleva más de un mes sin venir?',
  '¿Qué bonos caducan pronto?',
] as const;

// Coincidencia ENTERA, sin mirar mayúsculas, tildes, signos ni espacios: una
// palabra de más ya es texto libre.
const clave = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * La pregunta que puede salir hacia Anthropic, o `null` si no sale ninguna. Con
 * alguien opuesto se devuelve el texto del CATÁLOGO, nunca lo que se ha tecleado.
 */
export function preguntaParaElModelo(pregunta: string, p: Privacidad): string | null {
  if (!p.conClientes) return null;
  if (p.opuestas.size === 0) return pregunta;
  return CONSULTAS_CERRADAS.find(c => clave(c) === clave(pregunta)) ?? null;
}

/** Para el modelo, cuando hay quien se opuso. */
export const avisoPrivacidad = (p: Privacidad): string =>
  p.opuestas.size === 0 ? '' : ' Hay clientes que no salen en las listas que recibes, por privacidad. Los totales sí los cuentan y las tarjetas del panel los enseñan: no digas que la lista está completa.';
