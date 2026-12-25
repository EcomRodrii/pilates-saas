import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepararCuentaParaCodigo, type DepsPrepararAcceso } from './preparar-acceso.ts';

function deps(p: { id?: string | null; confirmada?: boolean; alCrear?: 'creada' | 'ya-existe' } = {}) {
  const hecho: string[] = [];
  let id = p.id ?? null;
  const d: DepsPrepararAcceso = {
    async buscarCuenta() { return id; },
    async crearCuenta() {
      hecho.push('crear');
      // «Ya existe»: la creó otra petición entre la búsqueda y el alta.
      if (p.alCrear === 'ya-existe') id = 'u-otra';
      return p.alCrear ?? 'creada';
    },
    async estaConfirmada() { return p.confirmada === true; },
    async ponerContrasena(userId) { hecho.push(`contrasena:${userId}`); },
  };
  return { d, hecho };
}

test('sin cuenta: se crea y no se toca nada más', async () => {
  const { d, hecho } = deps();
  await prepararCuentaParaCodigo(d, 'a@example.com');
  assert.deepEqual(hecho, ['crear']);
});

test('cuenta sin confirmar: se le pone una contraseña al azar', async () => {
  const { d, hecho } = deps({ id: 'u1' });
  await prepararCuentaParaCodigo(d, 'a@example.com');
  assert.deepEqual(hecho, ['contrasena:u1']);
});

test('cuenta confirmada: no se toca', async () => {
  const { d, hecho } = deps({ id: 'u1', confirmada: true });
  await prepararCuentaParaCodigo(d, 'a@example.com');
  assert.deepEqual(hecho, []);
});

test('creada por otra petición entre medias: también se le pone', async () => {
  const { d, hecho } = deps({ alCrear: 'ya-existe' });
  await prepararCuentaParaCodigo(d, 'a@example.com');
  assert.deepEqual(hecho, ['crear', 'contrasena:u-otra']);
});

test('existe pero no se encuentra: falla, para que no se mande el código', async () => {
  const { d } = deps();
  d.crearCuenta = async () => 'ya-existe';
  await assert.rejects(prepararCuentaParaCodigo(d, 'a@example.com'));
});
