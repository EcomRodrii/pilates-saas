import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { heredarDeLaCuenta } from './heredar-cuenta-servidor.ts';

type Fila = { id: string; auth_user_id: string; nombre: string | null; usuario: string | null; foto_url: string | null };

function montar(filas: Fila[], meta: Record<string, unknown> = {}, falloCopia = false) {
  const escrito: Record<string, unknown>[] = [];
  const copias: string[] = [];
  const admin = {
    from: () => {
      const eq: Record<string, unknown> = {};
      let cambios: Record<string, unknown> | null = null;
      const q = {
        select: () => q, is: () => q, or: () => q,
        eq: (c: string, v: unknown) => { eq[c] = v; return q; },
        update: (x: Record<string, unknown>) => { cambios = x; return q; },
        then: (ok: (r: unknown) => unknown) => {
          if (cambios) { escrito.push({ ...cambios, _id: eq.id, _cuenta: eq.auth_user_id }); return ok({ error: null }); }
          return ok({ data: filas.filter((f) => f.auth_user_id === eq.auth_user_id), error: null });
        },
      };
      return q;
    },
    storage: { from: () => ({ copy: async (de: string, a: string) => { copias.push(`${de}>${a}`); return { error: falloCopia ? { message: 'x' } : null }; } }) },
    auth: { admin: { getUserById: async () => ({ data: { user: { user_metadata: meta } } }) } },
  };
  return { admin, escrito, copias };
}
const f = (id: string, resto: Partial<Fila> = {}): Fila => ({ id, auth_user_id: 'ana', nombre: 'Ana', usuario: null, foto_url: null, ...resto });

test('ficha recién unida: recibe usuario y foto de su cuenta', async () => {
  const m = montar([f('nueva'), f('vieja', { usuario: 'anita', foto_url: 'vieja' })]);
  assert.deepEqual(await heredarDeLaCuenta(m.admin, 'ana', 'nueva'), { fotoUrl: 'nueva' });
  assert.deepEqual(m.copias, ['vieja>nueva']);
  assert.deepEqual(m.escrito, [
    { usuario: 'anita', _id: 'nueva', _cuenta: 'ana' },
    { foto_url: 'nueva', _id: 'nueva', _cuenta: 'ana' },
  ]);
});

test('sin nombre en la ficha, el de la cuenta', async () => {
  const m = montar([f('nueva', { nombre: '' })], { nombre: ' Ana Gil ' });
  await heredarDeLaCuenta(m.admin, 'ana', 'nueva');
  assert.deepEqual(m.escrito, [{ nombre: 'Ana Gil', _id: 'nueva', _cuenta: 'ana' }]);
});

test('no pisa lo que la ficha ya tiene', async () => {
  const m = montar([f('nueva', { nombre: 'Ana María', usuario: 'ana_m', foto_url: 'nueva' }), f('vieja', { usuario: 'anita', foto_url: 'vieja' })], { nombre: 'Otra' });
  await heredarDeLaCuenta(m.admin, 'ana', 'nueva');
  assert.deepEqual(m.escrito, []);
  assert.deepEqual(m.copias, []);
});

test('no lee ni escribe nada de otra cuenta', async () => {
  const ajena = f('ajena', { auth_user_id: 'berta', usuario: 'berta', foto_url: 'ajena' });
  const m = montar([f('nueva'), ajena]);
  await heredarDeLaCuenta(m.admin, 'ana', 'nueva');
  assert.deepEqual(m.escrito, []);
  // Y una ficha que no es de la cuenta del token no se toca.
  const n = montar([ajena, f('vieja', { usuario: 'anita', foto_url: 'vieja' })]);
  await heredarDeLaCuenta(n.admin, 'ana', 'ajena');
  assert.deepEqual(n.escrito, []);
  assert.deepEqual(n.copias, []);
});

test('si la copia falla, no se apunta a una foto que no existe', async () => {
  const m = montar([f('nueva'), f('vieja', { foto_url: 'vieja' })], {}, true);
  assert.deepEqual(await heredarDeLaCuenta(m.admin, 'ana', 'nueva'), { fotoUrl: null });
  assert.deepEqual(m.escrito, []);
});

test('se llama al unirse por email, al adoptar la ficha y en el alta nueva', () => {
  const fuente = readFileSync(new URL('../db/supabase-data-admin.ts', import.meta.url), 'utf8');
  assert.equal(fuente.match(/await heredarDeLaCuenta\(/g)?.length, 3);
  // La adopción ya no escribe nombre ni apellidos a ciegas.
  assert.doesNotMatch(fuente, /nombre: params\.nombre,\n\s+apellidos: '',\n\s+\/\//);
});
