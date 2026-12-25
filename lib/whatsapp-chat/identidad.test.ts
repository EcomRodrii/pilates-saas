// Quién es la que escribe, con un Supabase falso en memoria y datos ficticios. Lo que se fija: sin confirmar por enlace no se
// reconoce a nadie, y un número que cambia de manos no enseña la ficha anterior.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anularPorAvisoDeMeta, DIAS_SIN_ESCRIBIR_CADUCA, identificar } from './reservas-servidor.ts';
import { refsAnuladasPorAviso } from './contacto.ts';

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
        delete: () => { const d = { eq: (k: string, v: unknown) => { filas = filas.filter((f) => f[k] === v); return d; }, in: (k: string, v: unknown[]) => { tablas[tabla].splice(0, tablas[tabla].length, ...tablas[tabla].filter((f) => !(filas.includes(f) && v.includes(f[k])))); return Promise.resolve({ error: null }); } }; return d; },
        ilike: (k: string, v: string) => { const re = new RegExp(`^${v.split('%').join('.*')}$`); filas = filas.filter((f) => re.test(String(f[k]))); return q; },
        update: (cambio: Fila) => { const u = { eq: (k: string, v: unknown) => { filas = filas.filter((f) => f[k] === v); return u; }, then: (ok: (v: unknown) => unknown) => { for (const f of filas) Object.assign(f, cambio); return Promise.resolve({ error: null }).then(ok); } }; return u; },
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
const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
const fila = (contacto_ref: string, socio_id: string, origen = 'vinculacion', studio_id = 'e', dias = 0) =>
  ({ studio_id, contacto_ref, socio_id, origen, vista_en: hace(dias) });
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

test('el número cambia de dueña: si sale de su ficha o aparece en otra, se vuelve a pedir el enlace', async () => {
  for (const despues of [[ficha('ana', '600000002'), ficha('berta')], [ficha('ana', null)], [ficha('ana'), ficha('berta')]]) {
    const filas = [fila(`tel:${TEL}`, 'ana')];
    assert.equal(await quien(falso(filas, [ficha('ana')]), null), 'ana');
    assert.equal(await quien(falso(filas, despues), null), 'sin-identificar');
  }
  const conBsuid = [fila('bsuid:ES.ana', 'ana'), fila(`tel:${TEL}`, 'ana')];
  assert.equal(await quien(falso(conBsuid, [ficha('ana')]), 'ES.nueva'), 'sin-identificar');
});

test('confirmada una vez, el mensaje siguiente entra: número de un familiar y estudio con miles de fichas', async () => {
  const familiar = [ficha('ana', null), ficha('madre', '+34 600 000 001')];
  const muchas = [ficha('ana', null), ...Array.from({ length: 1500 }, (_, i) => ficha(`s${i}`, `7${String(i).padStart(8, '0')}`))];
  for (const socios of [familiar, muchas]) {
    const filas = [fila(`tel:${TEL}`, 'ana')];
    const admin = falso(filas, socios);
    assert.equal(await quien(admin, null), 'ana');
    assert.equal(await quien(admin, null), 'ana');
  }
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

test('confirmado solo por teléfono: caduca tras 60 días sin escribir; cada mensaje renueva el plazo; el BSUID no caduca', async () => {
  assert.equal(DIAS_SIN_ESCRIBIR_CADUCA, 60);
  const vigente = [fila(`tel:${TEL}`, 'ana', 'vinculacion', 'e', 59)];
  assert.equal(await quien(falso(vigente, [ficha('ana')]), null), 'ana');
  assert.ok(Date.now() - Date.parse(String((vigente[0] as Fila).vista_en)) < 60_000, 'el plazo vuelve a contar');
  const caducada = [fila(`tel:${TEL}`, 'ana', 'vinculacion', 'e', 61)];
  assert.equal(await quien(falso(caducada, [ficha('ana')]), null), 'sin-identificar');
  assert.equal(await quien(falso(caducada, [ficha('ana')]), null), 'sin-identificar', 'preguntar no la revive');
  assert.equal(await quien(falso([fila('bsuid:ES.ana', 'ana', 'vinculacion', 'e', 400)], [ficha('ana', null)]), 'ES.ana'), 'ana');
});

test('aviso de Meta de cambio de número o de usuario: se borra la confirmación, solo en ese estudio', async () => {
  const numero = { type: 'system', from: '34600000009', system: { type: 'user_changed_number', wa_id: '34600000001', previous_user_id: 'ES.ana', user_id: 'ES.nuevo' } };
  assert.deepEqual(refsAnuladasPorAviso(numero).sort(), ['bsuid:ES.ana', 'bsuid:ES.nuevo', `tel:${TEL}`, 'tel:+34600000009'].sort());
  assert.deepEqual(refsAnuladasPorAviso({ type: 'system', system: { type: 'user_changed_user_id', previous_user_id: 'ES.ana' } }), ['bsuid:ES.ana']);
  assert.deepEqual(refsAnuladasPorAviso({ type: 'text', from: '34600000001' }), []);
  const filas = [fila('bsuid:ES.ana', 'ana'), fila('bsuid:ES.ana', 'ana', 'vinculacion', 'f'), fila('bsuid:ES.berta', 'berta')];
  await anularPorAvisoDeMeta(falso(filas, []), 'e', refsAnuladasPorAviso(numero));
  assert.deepEqual(filas.map((f) => `${f.studio_id} ${f.socio_id}`), ['f ana', 'e berta']);
});

test('un número de menos de 9 cifras no busca fichas: su patrón casaría con cualquiera', async () => {
  for (const telefono of ['+1234567', '+']) {
    const filas = [fila(`tel:${telefono}`, 'ana')];
    const real = falso(filas, [ficha('ana'), ficha('berta', '600000002')]);
    let patrones = 0;
    const admin = { from: (t: string) => { const q = (real.from as (t: string) => Record<string, unknown>)(t); if (t === 'socios') q.ilike = () => { patrones++; return q; }; return q; } } as unknown as typeof real;
    await identificar(admin, 'e', { ref: `tel:${telefono}`, telefono, bsuid: null, destino: telefono });
    assert.equal(patrones, 0);
    assert.deepEqual((filas[0] as Fila).fichas_numero, []);
  }
});
