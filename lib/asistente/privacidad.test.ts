// Con un proveedor FALSO y datos inventados: lo que se comprueba es el cuerpo que
// habría salido hacia Anthropic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type Anthropic from '@anthropic-ai/sdk';
import { ejecutarTurno, type MessageStreamLike } from './bucle.ts';
import { marcarPersonasEnPregunta, tablaReferencias, type PersonaDelEstudio } from './referencias.ts';
import {
  avisoPrivacidad, filtrarParaModelo, historialPermitido, leerPrivacidad, preguntaVetada, vetador, type Privacidad,
} from './privacidad.ts';

const PERSONAS: PersonaDelEstudio[] = [
  { tipo: 'socia', id: 's-opuesta', nombre: 'Lucía', apellidos: 'Ferrándiz' },
  { tipo: 'socia', id: 's-otra', nombre: 'Begoña', apellidos: 'Arrieta' },
  { tipo: 'instructora', id: 'i-1', nombre: 'Marta' },
];

const ESTUDIOS: Record<string, { ia: boolean; opuestas: string[] }> = {
  'est-off': { ia: false, opuestas: [] },
  'est-oposicion': { ia: true, opuestas: ['s-opuesta'] },
  'est-on': { ia: true, opuestas: [] },
};
const lectores = {
  iaActiva: async (id: string) => ESTUDIOS[id].ia,
  opuestas: async (id: string) => ESTUDIOS[id].opuestas,
};

/** Un turno entero con una herramienta de filas: devuelve todo lo que recibiría el proveedor. */
async function loQueSale(studioId: string): Promise<string> {
  const p = (await leerPrivacidad(studioId, lectores)) as Privacidad;
  const refs = tablaReferencias({ ALUMNA_1: { tipo: 'socia', id: 's-opuesta' }, ALUMNA_2: { tipo: 'socia', id: 's-otra' } });
  const vetado = vetador(p, refs);
  const historial: Anthropic.MessageParam[] = [
    { role: 'user', content: '¿Qué debe [ALUMNA_1]?' }, { role: 'assistant', content: '[ALUMNA_1] debe 40 €.' },
    { role: 'user', content: '¿Y [ALUMNA_2]?' }, { role: 'assistant', content: '[ALUMNA_2] está al día.' },
    { role: 'user', content: '¿Cuántas clases hay?' }, { role: 'assistant', content: 'Hay 6.' },
  ];
  const paraModelo = {
    total: 2,
    alumnas: [{ alumna: '[ALUMNA_1]', dias: 41 }, { alumna: '[ALUMNA_2]', dias: 52 }],
    mensajeDelDia: { titulo: 'Escribe a [ALUMNA_1]' },
  };
  const peticiones: unknown[] = [];
  let n = 0;
  const stream = (params: unknown): MessageStreamLike => {
    peticiones.push(structuredClone(params));
    const content = n++ === 0
      ? [{ type: 'tool_use', id: 'tu_1', name: 'alumnas_sin_venir', input: {} }]
      : [{ type: 'text', text: 'Son 2.' }];
    return {
      async *[Symbol.asyncIterator]() {},
      finalMessage: async () => ({
        content, stop_reason: n === 1 ? 'tool_use' : 'end_turn', model: 'm',
        usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      }) as unknown as Anthropic.Message,
    };
  };
  await ejecutarTurno({
    stream,
    ejecutar: async () => ({ contenido: JSON.stringify(filtrarParaModelo(paraModelo, vetado)), esError: false, bloques: [] }),
    etiqueta: () => '…', emitir: () => {}, avisar: () => {},
  }, {
    historial: historialPermitido(historial, refs, PERSONAS, p),
    pregunta: '¿Quién lleva tiempo sin venir?',
    herramientas: [{ name: 'alumnas_sin_venir', description: 'x', input_schema: { type: 'object', properties: {} } }],
    sistema: [{ type: 'text', text: 'PROMPT' }, { type: 'text', text: `Hoy.${avisoPrivacidad(p)}` }],
    signal: new AbortController().signal,
  });
  assert.equal(peticiones.length, 2);
  return JSON.stringify(peticiones);
}

test('IA apagada: no sale ninguna referencia de cliente; las cifras sí', async () => {
  const sale = await loQueSale('est-off');
  assert.doesNotMatch(sale, /ALUMNA_\d/);
  assert.doesNotMatch(sale, /Cuántas clases hay/);
  assert.match(sale, /\\"total\\":2/);
  assert.match(sale, /notaDePrivacidad/);
});

test('oposición: se excluye solo a quien se opuso (historial, filas y textos)', async () => {
  const sale = await loQueSale('est-oposicion');
  assert.doesNotMatch(sale, /ALUMNA_1\b/);
  assert.match(sale, /ALUMNA_2/);
  assert.match(sale, /\\"total\\":2/);
});

test('IA activa y sin oposición: no se quita nada', async () => {
  const sale = await loQueSale('est-on');
  assert.match(sale, /ALUMNA_1/);
  assert.match(sale, /ALUMNA_2/);
  assert.doesNotMatch(sale, /notaDePrivacidad/);
});

test('un seguimiento sin nombre no sobrevive al turno que sí lo llevaba', () => {
  const historial: Anthropic.MessageParam[] = [
    { role: 'user', content: '¿Cuántas clases hay?' }, { role: 'assistant', content: 'Hay 6.' },
    { role: 'user', content: '¿Cuánto lleva [ALUMNA_1] sin venir?' }, { role: 'assistant', content: '41 días.' },
    { role: 'user', content: '¿Y cuánto debe?' }, { role: 'assistant', content: 'Debe 40 €.' },
  ];
  const refs = tablaReferencias({ ALUMNA_1: { tipo: 'socia', id: 's-opuesta' } });
  const de = (conClientes: boolean, opuestas: string[]) => historialPermitido(historial, refs, PERSONAS, { conClientes, opuestas: new Set(opuestas) });
  assert.deepEqual(de(false, []), []);
  assert.deepEqual(de(true, ['s-opuesta']), []);
  assert.equal(de(true, []).length, 6);
  // Sin referencia guardada, se corta desde el turno que señala a alguien.
  const sinRefs = historialPermitido(historial, tablaReferencias({}), PERSONAS, { conClientes: true, opuestas: new Set(['x']) });
  assert.equal(sinRefs.length, 2);
  // Un nombre al principio de una línea también cuenta.
  const multilinea = historialPermitido(
    [{ role: 'user', content: [{ type: 'text', text: 'hola\nLucía' }] }, { role: 'assistant', content: 'Dime.' }],
    tablaReferencias({}), PERSONAS, { conClientes: true, opuestas: new Set(['s-opuesta']) },
  );
  assert.deepEqual(multilinea, []);
});

test('nombres que son palabras comunes, correos y teléfonos también vetan', () => {
  const personas: PersonaDelEstudio[] = [{ tipo: 'socia', id: 's-p', nombre: 'Pilar' }];
  const off: Privacidad = { conClientes: false, opuestas: new Set() };
  assert.equal(preguntaVetada('¿Qué lesión tiene Pilar?', personas, off), true);
  assert.equal(preguntaVetada('¿Qué debe ana@example.com?', personas, off), true);
  assert.equal(preguntaVetada('¿Quién tiene el 600 000 000?', personas, off), true);
  assert.equal(preguntaVetada('¿Cuántas clases hay hoy?', personas, off), false);
});

test('cada estudio se lee por separado, y sin poder leer la oposición no hay llamada', async () => {
  assert.deepEqual([...(await leerPrivacidad('est-on', lectores))!.opuestas], []);
  assert.deepEqual([...(await leerPrivacidad('est-oposicion', lectores))!.opuestas], ['s-opuesta']);
  assert.equal(await leerPrivacidad('est-on', { ...lectores, opuestas: async () => { throw new Error('caída'); } }), null);
});

test('una pregunta sobre un cliente vetado no se envía', async () => {
  const de = async (id: string) => (await leerPrivacidad(id, lectores))!;
  const [off, opo, on] = [await de('est-off'), await de('est-oposicion'), await de('est-on')];
  assert.equal(preguntaVetada('¿Qué le pasa a Lucía?', PERSONAS, off), true);
  assert.equal(preguntaVetada('¿Qué le pasa a Lucía?', PERSONAS, opo), true);
  assert.equal(preguntaVetada('¿Qué le pasa a Begoña?', PERSONAS, opo), false);
  assert.equal(preguntaVetada('¿Qué le pasa a Lucía?', PERSONAS, on), false);
  assert.equal(preguntaVetada('¿Cuántas clases da Marta?', PERSONAS, off), false);
});

test('alguien sin identificar o una referencia desconocida cuentan como vetados si hay alguna restricción', () => {
  const refs = tablaReferencias({});
  assert.equal(vetador({ conClientes: true, opuestas: new Set(['x']) }, refs)('[PERSONA_1]'), true);
  assert.equal(vetador({ conClientes: true, opuestas: new Set(['x']) }, refs)('[ALUMNA_9]'), true);
  assert.equal(vetador({ conClientes: true, opuestas: new Set() }, refs)('[PERSONA_1]'), false);
  assert.equal(vetador({ conClientes: false, opuestas: new Set() }, refs)('[EQUIPO_1]'), false);
  assert.equal(marcarPersonasEnPregunta('Lucía', PERSONAS, refs).texto, '[ALUMNA_1]');
});

test('la ruta y el registro de herramientas pasan por las guardas', () => {
  const ruta = readFileSync('app/api/asistente/route.ts', 'utf8');
  assert.ok(ruta.indexOf('preguntaVetada(') < ruta.indexOf('reservarConsulta(admin'));
  assert.match(ruta, /historialPermitido\(historial\.historial, refs, personas, privacidad\)/);
  assert.match(ruta, /!privacidad\) return/);
  assert.match(readFileSync('lib/asistente/herramientas/estudio.ts', 'utf8'), /veredicto && mensajeParaModelo/);
  assert.match(readFileSync('lib/asistente/herramientas/index.ts', 'utf8'), /recortarResultado\(filtrarParaModelo\(r\.paraModelo, ctx\.vetado\)\)/);
});
