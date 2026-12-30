// La respuesta cuando no se puede llamar al modelo: sin proveedor, sin gastar
// consulta y sin guardar la pregunta. Puro: se prueba con `node --test`.

import type { EventoAsistente } from './protocolo.ts';
import type { BloqueAsistente } from './tipos.ts';
import { CONSULTAS_LOCALES, type Privacidad } from './privacidad.ts';

export function textoSinIA(p: Privacidad, reconocida: boolean): string {
  const motivo = p.conClientes
    ? 'Alguien se ha opuesto a que sus datos se usen en recomendaciones automáticas, así que el asistente no usa la IA.'
    : 'Tienes «Redactar con IA» apagado, así que tu pregunta no se envía fuera.';
  if (reconocida) return `${motivo} Esto está calculado aquí.`;
  return [`${motivo} Te dejo las cifras de tu estudio. Puedes preguntarme esto tal cual:`, ...CONSULTAS_LOCALES.map(c => `- ${c.texto}`)].join('\n');
}

export function eventosSinIA(
  bloques: readonly BloqueAsistente[], refs: Record<string, { nombre: string; href: string | null }>, disponibles: number, texto: string,
): EventoAsistente[] {
  return [
    // Sin conversación: la siguiente pregunta empieza de cero.
    { t: 'inicio', conversacionId: '', disponibles },
    ...(Object.keys(refs).length ? [{ t: 'referencias' as const, refs }] : []),
    { t: 'texto', delta: texto },
    ...bloques.map((bloque, i) => ({ t: 'bloque' as const, id: `local_${i}`, bloque })),
    { t: 'fin', unidades: 0, disponibles, motivo: 'OK' },
  ];
}
