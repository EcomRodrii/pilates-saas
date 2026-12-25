// Quién es la que escribe, con un Supabase falso en memoria y datos ficticios. Lo que se fija: sin confirmar por enlace no se
// reconoce a nadie, y un número que cambia de manos no enseña la ficha anterior.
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
const fila = (contacto_ref: string, socio_id: string, origen = 'vinculacion', studio_id = 'e') => ({ studio_id, contacto_ref, socio_id, origen });
const contacto = (bsuid: string | null) => ({ ref: `tel:${TEL}`, telefono: TEL, bsuid, destino: TEL });
const quien = async (admin: never, bsuid: string | null, estudio = 'e') => {
  const r = await identificar(admin, estudio, contacto(bsuid));
  return r === 'sin-identificar' ? r : r.id;
};

test('ficha única sin vincular: no se reconoce ni se anota nada', async () => {
  const filas: Fila[] = [];
  assert.equal(await quien(falso(filas, [ficha('ana')]), null), 'sin-identificar');
  assert.equal(await quien(falso(filas, [ficha('ana')]), 'ES.x'), 'sin-identificar');
  assert.deepEqual(filas, []);
  // lo que el sistema dedujera tampoco vale
  for (const origen of ['telefono-unico', 'aprendido']) {
    assert.equal(await quien(falso([fila(`tel:${TEL}`, 'ana', origen)], [ficha('ana')]), null), 'sin-identificar');
  }
});

test('vinculada por enlace: se reconoce sin volver a pedirlo, por BSUID o por teléfono', async () => {
  assert.equal(await quien(falso([fila('bsuid:ES.ana', 'ana')], [ficha('ana', null)]), 'ES.ana'), 'ana');
  assert.equal(await quien(falso([fila(`tel:${TEL}`, 'ana')], [ficha('ana')]), null), 'ana');
  assert.equal(await quien(falso([fila(`tel:${TEL}`, 'ana')], [ficha('ana', null)]), null), 'ana'); // vinculó un número que no está en su ficha
  assert.equal(await quien(falso([fila(`tel:${TEL}`, 'ana')], [ficha('ana'), ficha('hija')]), null), 'ana'); // número compartido
});

test('el número cambia de dueña: ficha corregida u otro BSUID vuelven a pedir el enlace', async () => {
  const filas = [fila(`tel:${TEL}`, 'ana'), fila('bsuid:ES.ana', 'ana')];
  assert.equal(await quien(falso(filas, [ficha('ana', '600000002'), ficha('berta')]), null), 'sin-identificar');
  assert.equal(await quien(falso(filas, [ficha('ana', null), ficha('berta')]), null), 'sin-identificar');
  assert.equal(await quien(falso(filas, [ficha('ana')]), 'ES.nueva'), 'sin-identificar');
  assert.equal(await quien(falso(filas, [ficha('ana', null), ficha('berta')]), 'ES.nueva'), 'sin-identificar');
});

test('mismo teléfono en dos estudios: lo confirmado en uno no vale en el otro', async () => {
  const socios = [ficha('ana'), { ...ficha('berta'), studio_id: 'f' }];
  const filas = [fila(`tel:${TEL}`, 'ana')];
  assert.equal(await quien(falso(filas, socios), null, 'e'), 'ana');
  assert.equal(await quien(falso(filas, socios), null, 'f'), 'sin-identificar');
  filas.push(fila(`tel:${TEL}`, 'berta', 'vinculacion', 'f'));
  assert.equal(await quien(falso(filas, socios), null, 'f'), 'berta');
  assert.equal(await quien(falso(filas, socios), null, 'e'), 'ana');
});
