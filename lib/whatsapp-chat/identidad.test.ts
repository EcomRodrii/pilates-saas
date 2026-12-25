// Quién es la que escribe, con un Supabase falso en memoria y datos ficticios. Lo que se fija: un número que cambia de manos no
// enseña nada de la ficha anterior.
import { after, test } from 'node:test';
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
const fila = (contacto_ref: string, socio_id: string, origen: string, dias = 0) =>
  ({ studio_id: 'e', contacto_ref, socio_id, origen, creada_en: new Date(Date.now() - dias * 86_400_000).toISOString() });
const contacto = (bsuid: string | null) => ({ ref: `tel:${TEL}`, telefono: TEL, bsuid, destino: TEL });
const quien = async (admin: never, bsuid: string | null) => {
  const r = await identificar(admin, 'e', contacto(bsuid));
  return r === 'sin-identificar' ? r : r.id;
};

process.env.WHATSAPP_IDENTIFICAR_POR_TELEFONO = '1';
after(() => { delete process.env.WHATSAPP_IDENTIFICAR_POR_TELEFONO; });

test('solo «vinculacion» vale por sí sola', () => {
  const filas = [{ origen: 'telefono-unico' }, { origen: 'aprendido' }, { origen: 'vinculacion' }];
  assert.deepEqual(vinculosFiables(filas), [{ origen: 'vinculacion' }]);
});

test('el número cambia de manos: con otro BSUID no se ve nada de la anterior, ni aunque la ficha siga con ese número', async () => {
  const filas = [fila('bsuid:ES.anterior', 'ana', 'vinculacion'), fila(`tel:${TEL}`, 'ana', 'aprendido')];
  assert.equal(await quien(falso(filas, [ficha('ana')]), 'ES.nueva'), 'sin-identificar');
});

test('si la desconocida escribió antes y quedó aprendida, al confirmar la titular deja de verse su ficha', async () => {
  const filas: Fila[] = [];
  const admin = falso(filas, [ficha('ana')]);
  assert.equal(await quien(admin, 'ES.nueva'), 'ana'); // ficha única: todavía no se sabe de ningún BSUID
  filas.push(fila('bsuid:ES.anterior', 'ana', 'vinculacion'));
  assert.equal(await quien(admin, 'ES.anterior'), 'ana');
  assert.equal(await quien(admin, 'ES.nueva'), 'sin-identificar');
});

test('con la ficha corregida, el teléfono confirmado por la anterior no enseña su ficha a la nueva titular', async () => {
  const filas = [fila(`tel:${TEL}`, 'ana', 'vinculacion')];
  const socios = [ficha('ana', '600000002'), ficha('berta')];
  assert.equal(await quien(falso(filas, socios), 'ES.berta'), 'berta');
  assert.equal(await quien(falso([...filas], socios), null), 'berta');
  // y sin ficha que tenga el número, un BSUID desconocido no hereda la confirmación del teléfono
  assert.equal(await quien(falso([...filas], [ficha('ana', null)]), 'ES.otra'), 'sin-identificar');
  assert.equal(await quien(falso([...filas], [ficha('ana', null)]), null), 'ana');
  assert.equal(await quien(falso([...filas], [ficha('ana'), ficha('hija')]), null), 'ana'); // número compartido: decide lo confirmado
});

test('un BSUID que consta en una ficha no entra en otra por el teléfono', async () => {
  const filas = [fila('bsuid:ES.x', 'ana', 'aprendido')];
  assert.equal(await quien(falso(filas, [ficha('ana', null), ficha('berta')]), 'ES.x'), 'sin-identificar');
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

test('por defecto: el número solo no basta, hace falta el enlace; y la confirmación por teléfono caduca', async () => {
  delete process.env.WHATSAPP_IDENTIFICAR_POR_TELEFONO;
  try {
    const sin: Fila[] = [];
    assert.equal(await quien(falso(sin, [ficha('ana')]), null), 'sin-identificar');
    assert.equal(await quien(falso(sin, [ficha('ana')]), 'ES.x'), 'sin-identificar');
    assert.deepEqual(sin, [], 'no anota nada de quien no se ha confirmado');
    assert.equal(await quien(falso([fila(`tel:${TEL}`, 'ana', 'vinculacion', 29)], [ficha('ana')]), null), 'ana');
    assert.equal(await quien(falso([fila(`tel:${TEL}`, 'ana', 'vinculacion', 31)], [ficha('ana')]), null), 'sin-identificar');
    assert.equal(await quien(falso([fila(`tel:${TEL}`, 'ana', 'telefono-unico')], [ficha('ana')]), null), 'sin-identificar');
    assert.equal(await quien(falso([fila('bsuid:ES.a', 'ana', 'vinculacion', 400)], [ficha('ana', null)]), 'ES.a'), 'ana');
  } finally { process.env.WHATSAPP_IDENTIFICAR_POR_TELEFONO = '1'; }
});
