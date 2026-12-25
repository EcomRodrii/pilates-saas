// Quién es la que escribe, con un Supabase falso en memoria y datos ficticios. Lo que se fija: un número que cambia de manos no
// enseña nada de la ficha anterior.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identificar } from './reservas-servidor.ts';
import { vinculosFiables } from './contacto.ts';

type Fila = Record<string, unknown>;
function falso(identidades: Fila[], socios: Fila[]) {
  const tablas: Record<string, Fila[]> = { whatsapp_identidades: identidades, socios };
  return {
    from(tabla: string) {
      let filas = tablas[tabla];
      let una = false;
      const q: Record<string, unknown> = {
        select: () => q, is: () => q, not: () => q, limit: () => q,
        eq: (k: string, v: unknown) => { filas = filas.filter((f) => f[k] === v); return q; },
        in: (k: string, v: unknown[]) => { filas = filas.filter((f) => v.includes(f[k])); return q; },
        like: (k: string, v: string) => { filas = filas.filter((f) => String(f[k]).startsWith(v.replace('%', ''))); return q; },
        maybeSingle: () => { una = true; return q; },
        upsert: (f: Fila) => {
          if (!tablas[tabla].some((x) => x.studio_id === f.studio_id && x.contacto_ref === f.contacto_ref)) tablas[tabla].push(f);
          return Promise.resolve({ error: null });
        },
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: una ? filas[0] ?? null : filas, error: null }).then(ok),
      };
      return q;
    },
  } as never;
}

const TEL = '+34600000001';
const ficha = (id: string, telefono: string | null = '600000001') => ({ id, studio_id: 'e', nombre: id, telefono, auth_user_id: null });
const fila = (contacto_ref: string, socio_id: string, origen: string) => ({ studio_id: 'e', contacto_ref, socio_id, origen });
const contacto = (bsuid: string | null) => ({ ref: `tel:${TEL}`, telefono: TEL, bsuid, destino: TEL });
const quien = async (admin: never, bsuid: string | null) => {
  const r = await identificar(admin, 'e', contacto(bsuid));
  return r === 'sin-identificar' ? r : r.id;
};

test('solo «vinculacion» vale por sí sola', () => {
  const filas = [{ origen: 'telefono-unico' }, { origen: 'aprendido' }, { origen: 'vinculacion' }];
  assert.deepEqual(vinculosFiables(filas), [{ origen: 'vinculacion' }]);
});

test('el número cambia de manos: con otro BSUID no se ve nada de la anterior, ni aunque la ficha siga con ese número', async () => {
  const filas = [fila('bsuid:ES.anterior', 'ana', 'vinculacion'), fila(`tel:${TEL}`, 'ana', 'aprendido')];
  assert.equal(await quien(falso(filas, [ficha('ana')]), 'ES.nueva'), 'sin-identificar');
  // y con el teléfono confirmado antes de que Meta diera BSUID, en cuanto se conoce uno, otro distinto no entra
  const porTel = [fila(`tel:${TEL}`, 'ana', 'vinculacion')];
  const admin = falso(porTel, [ficha('ana', null)]);
  assert.equal(await quien(admin, 'ES.anterior'), 'ana');
  assert.equal(await quien(admin, 'ES.nueva'), 'sin-identificar');
});

test('lo aprendido no es una confirmación: corregido el número en la ficha, ya no identifica', async () => {
  const filas = [fila('bsuid:ES.anterior', 'ana', 'vinculacion'), fila(`tel:${TEL}`, 'ana', 'aprendido')];
  assert.equal(await quien(falso(filas, [ficha('ana', null)]), null), 'sin-identificar');
});

test('quien confirma su BSUID entra, aunque el teléfono siga confirmado por la anterior; y sin BSUID, la ficha única de siempre', async () => {
  const filas = [fila(`tel:${TEL}`, 'ana', 'vinculacion'), fila('bsuid:ES.nueva', 'berta', 'vinculacion')];
  assert.equal(await quien(falso(filas, [ficha('ana', null), ficha('berta', null)]), 'ES.nueva'), 'berta');
  assert.equal(await quien(falso([], [ficha('ana')]), 'ES.primera'), 'ana');
});
