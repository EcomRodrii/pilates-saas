// La ficha de una clase ya empezada de una serie ofrece las siguientes (que sí se cambian). Datos inventados.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { arrancarArnes, baseEnMemoria, reiniciar, usarBase } from '../billing/stripe-mock-arnes.ts';

before(async () => { await arrancarArnes(); });

const HORA = 3_600_000;
const en = (h: number) => new Date(Date.now() + h * HORA).toISOString();

test('solo las futuras de la misma serie y estudio, sin canceladas; una futura no las trae', async () => {
  reiniciar();
  const s = (id: string, horas: number, extra: Record<string, unknown> = {}) => ({
    id, studio_id: 'st', serie_id: 'serie-1', inicio: en(horas), fin: en(horas + 1), cancelada: false, tipo_clase_id: 't', instructor_id: null, aforo_maximo: 8, ...extra,
  });
  usarBase(baseEnMemoria({
    studios: [{ id: 'st' }],
    sesiones: [s('pasada', -10), s('siguiente', 24), s('cancelada', 48, { cancelada: true }), s('otra-serie', 24, { serie_id: 'serie-2' }), s('otro-estudio', 24, { studio_id: 'st-2' }), s('anterior', -200)],
    reservas: [], tipos_clase: [], instructores: [], sustituciones: [], lista_espera: [],
  }));
  const { listaDeClase } = await import('./lista-servidor.ts');
  const leer = (sesionId: string) => listaDeClase({ tipo: 'equipo', studioId: 'st', rol: 'PROPIETARIO', userId: 'u', sesionId } as never);
  assert.deepEqual((await leer('pasada'))?.proximas?.map((c) => c.id), ['siguiente']);
  assert.equal((await leer('siguiente'))?.proximas, undefined);
});
