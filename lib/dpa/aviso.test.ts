import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { avisoAcuerdoPendiente, type LecturasAviso } from './aviso.ts';

// Datos FICTICIOS. Lo que se prueba es quién ve el aviso; no se publica ni se acepta ningún acuerdo.
function lecturas(o: { estado?: string | null; subId?: string | null; vigente?: string | null; aceptadas?: string[] }) {
  const llamadas: string[] = [];
  const l: LecturasAviso = {
    estudio: async () => { llamadas.push('estudio'); return { subscription_status: o.estado ?? null, subscription_id: o.subId ?? null }; },
    versionVigente: async () => { llamadas.push('version'); return o.vigente ? { hash: o.vigente } : null; },
    aceptadas: async () => { llamadas.push('aceptadas'); return (o.aceptadas ?? []).map(version_hash => ({ version_hash })); },
  };
  return { l, llamadas };
}

test('titular de un estudio que paga y no ha aceptado la versión vigente: ve el aviso', async () => {
  for (const [estado, subId] of [['active', 'sub_ficticia'], ['past_due', 'sub_ficticia'], ['trialing', 'sub_ficticia'], ['active', null]] as const) {
    const { l } = lecturas({ estado, subId, vigente: 'v2', aceptadas: ['v1'] });
    assert.equal(await avisoAcuerdoPendiente('PROPIETARIO', l), true, `${estado}/${subId}`);
  }
});

test('titular de un estudio gratis o sin plan de pago: no ve el aviso (aunque haya versión sin aceptar)', async () => {
  for (const [estado, subId] of [['gratis', null], ['gratis_cerrado', null], ['trialing', null], ['canceled', null], [null, null], ['incomplete', 'sub_ficticia']] as const) {
    const { l } = lecturas({ estado, subId, vigente: 'v2' });
    assert.equal(await avisoAcuerdoPendiente('PROPIETARIO', l), false, `${estado}/${subId}`);
  }
});

test('personal que no es la titular: nunca ve el aviso y no se lee nada de la base', async () => {
  for (const rol of ['GERENTE', 'RECEPCION', 'INSTRUCTORA', 'ADMIN', '']) {
    const { l, llamadas } = lecturas({ estado: 'active', subId: 'sub_ficticia', vigente: 'v2' });
    assert.equal(await avisoAcuerdoPendiente(rol, l), false, rol);
    assert.deepEqual(llamadas, [], rol);
  }
});

test('sin versión publicada, o ya aceptada la vigente: no hay aviso', async () => {
  assert.equal(await avisoAcuerdoPendiente('PROPIETARIO', lecturas({ estado: 'active', subId: 's', vigente: null }).l), false);
  assert.equal(await avisoAcuerdoPendiente('PROPIETARIO', lecturas({ estado: 'active', subId: 's', vigente: 'v2', aceptadas: ['v2'] }).l), false);
});

test('el filtro de estudio de pago limita solo el aviso: el acuerdo sigue abierto a cualquier titular', () => {
  for (const f of ['app/api/estudio/dpa/route.ts', 'app/api/estudio/dpa/descarga/route.ts']) {
    const src = readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /pagaPlan|plan-gratis|dpa\/aviso/, `${f} no puede depender del plan de pago`);
  }
});
