import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { confirmacionRiesgoCorteDispatcher } from './confirmacion-riesgo.ts';

// Inngest memoiza el valor de cada `step.run` por id y, al reanudar una ejecución a medias, lo
// devuelve sin volver a ejecutar el paso. Una ejecución que empezó ANTES de este cambio tiene
// guardado el resultado antiguo (`liberar-*` con `datos`: nombre y email de la socia). El código
// nuevo tiene que reanudarla sin romperse ni volver a depender de esos datos.
//
// Fixture con un `step` falso que reproduce la memoización de Inngest, sin Inngest de producción
// ni base de datos: los pasos sembrados NO se ejecutan; los demás solo se anotan.
type Paso = { id: string; ejecutado: boolean };

function stepConMemoria(sembrados: Record<string, unknown>) {
  const pasos: Paso[] = [];
  const step = {
    run: async (id: string, _fn: () => unknown) => {
      if (id in sembrados) { pasos.push({ id, ejecutado: false }); return sembrados[id]; }
      pasos.push({ id, ejecutado: true });
      return undefined; // los pasos no sembrados (el aviso) no tocan nada: aquí solo importa el flujo
    },
  };
  return { step, pasos };
}

const fn = (confirmacionRiesgoCorteDispatcher as unknown as { fn: (ctx: { step: unknown }) => Promise<Record<string, number>> }).fn;
const fila = (id: string) => ({ id, studio_id: 'st-1', socio_id: `so-${id}`, sesion_id: `se-${id}` });

test('reanuda una ejecución con el resultado ANTIGUO de liberar-* (con datos de la socia) y avisa sin leerlos', async () => {
  assert.equal(typeof fn, 'function', 'no se pudo sacar el manejador de la función de Inngest');
  const { step, pasos } = stepConMemoria({
    lecturas: { nowISO: '2026-12-19T10:00:00.000Z', studioIds: ['st-1'], paraRecordar: [], pendientes: [fila('r1'), fila('r2')] },
    // Forma ANTIGUA: traía los datos de la socia dentro del resultado del paso.
    'liberar-r1': { liberada: true, datos: { socioEmail: 'ana.ficticia@example.test', socioNombre: 'Ana Ficticia', claseNombre: 'Reformer', cuando: 'lunes 10:00' } },
    'liberar-r2': { liberada: false, datos: null },
  });
  const salida = await fn({ step });

  assert.equal(salida.revisadas, 2);
  assert.equal(salida.liberadas, 1, 'cuenta la liberada del resultado antiguo');
  // Los pasos memoizados no se vuelven a ejecutar; el aviso de la liberada sí corre y el de la no liberada no existe.
  assert.deepEqual(pasos.filter((p) => p.id.startsWith('liberar-')), [{ id: 'liberar-r1', ejecutado: false }, { id: 'liberar-r2', ejecutado: false }]);
  assert.deepEqual(pasos.filter((p) => p.id.startsWith('avisar-')), [{ id: 'avisar-liberada-r1', ejecutado: true }]);
});

test('reanuda con el resultado NUEVO de liberar-* (solo liberada): mismo comportamiento', async () => {
  const { step, pasos } = stepConMemoria({
    lecturas: { nowISO: '2026-12-19T10:00:00.000Z', studioIds: ['st-1'], paraRecordar: [], pendientes: [fila('r1')] },
    'liberar-r1': { liberada: true },
  });
  const salida = await fn({ step });
  assert.equal(salida.liberadas, 1);
  assert.deepEqual(pasos.filter((p) => p.id.startsWith('avisar-')), [{ id: 'avisar-liberada-r1', ejecutado: true }]);
});

test('lo de #3169 sigue en decision.ts junto a la minimización de #3152', () => {
  const s = readFileSync(new URL('./decision.ts', import.meta.url), 'utf8');
  // #3169: tratamiento de los avisos de cobro por caso.
  assert.match(s, /import \{ mensajeParaSocia, motivoDeCobro \} from '@\/lib\/decision\/mensajes-socia'/);
  assert.match(s, /import \{ deudasVigentesDeSocias \} from '@\/lib\/decision\/deuda-vigente'/);
  assert.match(s, /r\.tipo === 'COBRAR_PENDIENTE' && motivoDeCobro\(datos\) === 'DEUDA'/);
  assert.match(s, /literalesObligatorios: r\.tipo === 'COBRAR_PENDIENTE'/);
  // #3152: el detalle que sale hacia Inngest no lleva email ni teléfono; ahora ni siquiera es texto: es un código.
  assert.doesNotMatch(s, /`Email enviado a \$\{socio\.email\}`/);
  assert.doesNotMatch(s, /detalle: limpiarTexto\(error\.message\)/);
  assert.match(s, /return \{ ok: false, codigo: 'EMAIL_RECHAZADO' \}/);
});
