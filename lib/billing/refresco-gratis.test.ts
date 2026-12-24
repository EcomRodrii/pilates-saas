import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INTENTOS_POR_PASADA, MEDICIONES_POR_PASADA, MS_POR_PASADA, refrescarGratisCaducados } from './refresco-gratis.ts';

const AHORA = new Date('2026-12-24T10:00:00Z');
const estudios = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${String(i).padStart(2, '0')}`, owner_auth_user_id: `u${i}` }));
/** `conPlazo`: los estudios con el margen ya abierto (por defecto, todos). */
function admin(filas: { id: string }[], error: { message: string } | null = null, conPlazo = filas.map(f => f.id)) {
  const tabla = (data: unknown[]) => {
    const q = { select: () => q, eq: () => q, not: () => q, is: () => q, order: () => q, limit: async () => ({ data, error }) };
    return q;
  };
  return { from: (t: string) => tabla(t === 'uso_plan_gratis' ? conPlazo.map(studio_id => ({ studio_id })) : filas) } as never;
}
function dobles(frescos = new Set<string>(), falla = new Set<string>()) {
  const medidos: string[] = [];
  return {
    medidos,
    deps: {
      encendido: true,
      reloj: () => 0,
      leer: (async (_a: unknown, id: string) => ({ caducado: !frescos.has(id) })) as never,
      medir: (async (_a: unknown, id: string) => {
        if (falla.has(id)) return false;
        medidos.push(id); frescos.add(id); return true;
      }) as never,
    },
  };
}

test('apagado no lee ni mide', async () => {
  const d = dobles();
  assert.deepEqual(await refrescarGratisCaducados({ from: () => { throw new Error('no'); } } as never, AHORA, { ...d.deps, encendido: false }), { apagado: true });
});

test('solo mide las caducadas, con tope por pasada, y la siguiente sigue con las demás', async () => {
  const d = dobles(new Set(['s00']));
  const filas = estudios(MEDICIONES_POR_PASADA + 3);
  assert.deepEqual(await refrescarGratisCaducados(admin(filas), AHORA, d.deps), { medidos: MEDICIONES_POR_PASADA, fallidos: 0, pendientes: true });
  assert.ok(!d.medidos.includes('s00'));
  assert.deepEqual(await refrescarGratisCaducados(admin(filas), AHORA, d.deps), { medidos: 2, fallidos: 0, pendientes: false });
});

test('sin margen abierto no se mide: a quien no ha entrado no se le abre un plazo ni se le escribe', async () => {
  const d = dobles();
  assert.deepEqual(await refrescarGratisCaducados(admin(estudios(3), null, ['s01']), AHORA, d.deps), { medidos: 1, fallidos: 0, pendientes: false });
  assert.deepEqual(d.medidos, ['s01']);
});

test('las que fallan no ocupan el cupo de las demás', async () => {
  const filas = estudios(MEDICIONES_POR_PASADA + 2);
  const d = dobles(new Set(), new Set(['s00', 's01']));
  assert.deepEqual(await refrescarGratisCaducados(admin(filas), AHORA, d.deps), { medidos: MEDICIONES_POR_PASADA, fallidos: 2, pendientes: false });
});

test('si falla todo, para en el tope de intentos; y si tarda, por tiempo', async () => {
  const filas = estudios(INTENTOS_POR_PASADA + 10);
  const todas = dobles(new Set(), new Set(filas.map(f => f.id)));
  assert.deepEqual(await refrescarGratisCaducados(admin(filas), AHORA, todas.deps), { medidos: 0, fallidos: INTENTOS_POR_PASADA, pendientes: true });
  let t = 0;
  const lenta = dobles();
  assert.deepEqual(await refrescarGratisCaducados(admin(filas), AHORA, { ...lenta.deps, reloj: () => { t += MS_POR_PASADA / 2; return t; } }),
    { medidos: 1, fallidos: 0, pendientes: true });
});

test('si no puede leer los estudios, lo dice', async () => {
  await assert.rejects(() => refrescarGratisCaducados(admin([], { message: 'caída' }), AHORA, dobles().deps), /caída/);
});

test('el cron mide antes de avisar del margen', () => {
  const ruta = readFileSync(new URL('../../app/api/cron/notif-trial/route.ts', import.meta.url), 'utf8');
  assert.ok(ruta.indexOf('await refrescarGratisCaducados') < ruta.indexOf('await avisarMargenGratis'));
});
