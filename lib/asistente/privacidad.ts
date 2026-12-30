// Qué datos de clientes puede recibir Anthropic desde «Pregúntale a Tentare».
//
// Dos límites, leídos en el servidor en cada pregunta:
//   · «Redactar con IA» apagado (o la política del estudio sin IA): ningún dato
//     de ningún cliente.
//   · Oposición al perfilado (art. 21 RGPD, `socios.excluir_de_perfilado`):
//     ningún dato de ESE cliente.
// En los dos casos siguen las cifras agregadas y las tarjetas del panel (van al
// navegador, no a la IA), que es donde se hace el trabajo de cobro y de agenda.
//
// Puro: se prueba con `node --test`.

import type Anthropic from '@anthropic-ai/sdk';
import { NUNCA_SON_NOMBRE, seudonimizar } from '../ai/seudonimizar.ts';
import type { PersonaDelEstudio, TablaReferencias } from './referencias.ts';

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
 * ¿Este texto habla de un cliente cuyos datos no pueden salir? Lo nombra, o lleva
 * un correo o un teléfono. Quitar solo el nombre dejaría salir lo que se cuenta
 * de él, así que el texto no se envía.
 */
export function preguntaVetada(pregunta: string, personas: readonly PersonaDelEstudio[], p: Privacidad): boolean {
  if (p.conClientes && p.opuestas.size === 0) return false;
  const afectadas = personas.filter(x => x.tipo === 'socia' && (!p.conClientes || p.opuestas.has(x.id)));
  const lista = afectadas.map((x, i) => ({ marca: `P${i}`, nombre: x.nombre, apellidos: x.apellidos }));
  return /\[(P\d+|EMAIL|TELEFONO)_\d+\]/.test(seudonimizar(pregunta, lista, NUNCA_SON_NOMBRE).texto);
}

export type Vetado = (texto: string) => boolean;

/** ¿Este texto señala a un cliente que no puede salir? */
export function vetador(p: Privacidad, refs: Pick<TablaReferencias, 'get'>): Vetado {
  const restringido = !p.conClientes || p.opuestas.size > 0;
  return texto => restringido && [...texto.matchAll(/\b(ALUMNA|PERSONA)_\d+\b/g)].some(([ref, tipo]) => {
    // `PERSONA_n` es alguien sin identificar: puede ser quien se opuso.
    if (tipo === 'PERSONA' || !p.conClientes) return true;
    const e = refs.get(ref);
    return !e || p.opuestas.has(e.id);
  });
}

const NOTA = 'Hay clientes que no se muestran aquí por privacidad. Los totales sí los incluyen y la lista completa está en la tarjeta del panel: no digas que no hay.';

/** El resultado de una herramienta sin las filas ni los textos de quien está vetado. */
export function filtrarParaModelo(valor: unknown, vetado: Vetado): unknown {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return valor;
  const fuera = (v: unknown) => vetado(JSON.stringify(v) ?? '');
  let quitado = false;
  const limpio: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(valor)) {
    if (Array.isArray(v)) {
      const quedan = v.filter(x => !fuera(x));
      quitado ||= quedan.length !== v.length;
      limpio[k] = quedan;
    } else if (fuera(v)) {
      quitado = true;
    } else {
      limpio[k] = v;
    }
  }
  return quitado ? { ...limpio, notaDePrivacidad: NOTA } : limpio;
}

// El texto tal cual: serializado, un salto de línea se pegaría a la palabra siguiente.
const textoDe = (m: Anthropic.MessageParam): string =>
  typeof m.content === 'string' ? m.content : m.content.map(b => (b.type === 'text' ? b.text : '')).join('\n');

/**
 * Los turnos pasados (pares pregunta / respuesta) que pueden volver a salir. Un
 * seguimiento sin nombre («¿y cuánto debe?») sigue hablando de la misma persona:
 * con la IA apagada, o si en la conversación ha salido quien se opuso, no viaja
 * nada; y si un turno señala a alguien vetado, se corta desde ahí.
 */
export function historialPermitido(
  historial: readonly Anthropic.MessageParam[], refs: Pick<TablaReferencias, 'get' | 'aJson'>,
  personas: readonly PersonaDelEstudio[], p: Privacidad,
): Anthropic.MessageParam[] {
  if (!p.conClientes) return [];
  if (Object.values(refs.aJson()).some(e => e.tipo === 'socia' && p.opuestas.has(e.id))) return [];
  const vetado = vetador(p, refs);
  for (let i = 0; i < historial.length; i += 2) {
    const turno = JSON.stringify(historial.slice(i, i + 2));
    if (vetado(turno) || preguntaVetada(textoDe(historial[i]), personas, p)) return historial.slice(0, i);
  }
  return [...historial];
}

/** Para el modelo, cuando no puede ver a ningún cliente. */
export const avisoPrivacidad = (p: Privacidad): string =>
  p.conClientes ? '' : ' El estudio no envía datos de clientes a la IA: tienes cifras, no personas. Las listas salen en las tarjetas del panel.';
