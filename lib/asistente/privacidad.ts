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
import { marcarPersonasEnPregunta, tablaReferencias, type PersonaDelEstudio, type TablaReferencias } from './referencias.ts';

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
 * ¿La pregunta nombra a un cliente cuyos datos no pueden salir? Quitar solo el
 * nombre dejaría salir lo que se cuenta de él, así que la pregunta no se envía.
 */
export function preguntaVetada(pregunta: string, personas: readonly PersonaDelEstudio[], p: Privacidad): boolean {
  const afectadas = personas.filter(x => x.tipo === 'socia' && (!p.conClientes || p.opuestas.has(x.id)));
  if (afectadas.length === 0) return false;
  return /\[(ALUMNA|PERSONA)_\d+\]/.test(marcarPersonasEnPregunta(pregunta, afectadas, tablaReferencias()).texto);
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

/** Los turnos pasados (pares pregunta / respuesta) sin los que señalan a alguien vetado. */
export function historialSinVetados(historial: readonly Anthropic.MessageParam[], vetado: Vetado): Anthropic.MessageParam[] {
  const limpio: Anthropic.MessageParam[] = [];
  for (let i = 0; i < historial.length; i += 2) {
    const turno = historial.slice(i, i + 2);
    if (!vetado(JSON.stringify(turno))) limpio.push(...turno);
  }
  return limpio;
}

/** Para el modelo, cuando no puede ver a ningún cliente. */
export const avisoPrivacidad = (p: Privacidad): string =>
  p.conClientes ? '' : ' El estudio no envía datos de clientes a la IA: tienes cifras, no personas. Las listas salen en las tarjetas del panel.';
