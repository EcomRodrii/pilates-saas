// Quién es la que escribe, con un Supabase falso en memoria y datos ficticios. Lo que se fija: sin confirmar por enlace no se
// reconoce a nadie, y un teléfono sin el identificador estable de Meta no identifica nunca.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolverEnlacePago } from './enlace-pago-servidor.ts';
import { anularPorAvisoDeMeta, identificar, retirarPorBaja } from './reservas-servidor.ts';
import { contactoDeMensaje, esBaja, refsAnuladasPorAviso } from './contacto.ts';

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

process.env.WHATSAPP_VINCULACION_FICHAS = 'ana,berta';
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

test('sin vincular no se reconoce a nadie, ni con lo que el sistema dedujera', async () => {
  const filas: Fila[] = [];
  assert.equal(await quien(falso(filas, [ficha('ana')]), 'ES.x'), 'sin-identificar');
  assert.deepEqual(filas, []);
  for (const origen of ['telefono-unico', 'aprendido']) {
    assert.equal(await quien(falso([fila('bsuid:ES.ana', 'ana', origen)], [ficha('ana')]), 'ES.ana'), 'sin-identificar');
  }
});

test('el teléfono solo no identifica, aunque esté confirmado y sea el de su ficha: un número puede cambiar de manos', async () => {
  const filas = [fila(`tel:${TEL}`, 'ana')];
  assert.equal(await quien(falso(filas, [ficha('ana')]), null), 'sin-identificar');
  assert.equal(await quien(falso(filas, [ficha('ana')]), 'ES.nueva'), 'sin-identificar');
});

test('vinculada por enlace: se reconoce por su BSUID, solo en su estudio y mientras la ficha siga verificada', async () => {
  const filas = [fila('bsuid:ES.ana', 'ana', 'vinculacion', 'e', 400)];
  assert.equal(await quien(falso(filas, [ficha('ana', null)]), 'ES.ana'), 'ana');
  assert.equal(await quien(falso(filas, [ficha('ana')]), 'ES.ana', 'f'), 'sin-identificar');
  const lista = process.env.WHATSAPP_VINCULACION_FICHAS;
  for (const valor of [undefined, '', 'berta']) {
    if (valor === undefined) delete process.env.WHATSAPP_VINCULACION_FICHAS; else process.env.WHATSAPP_VINCULACION_FICHAS = valor;
    assert.equal(await quien(falso(filas, [ficha('ana')]), 'ES.ana'), 'sin-identificar');
  }
  process.env.WHATSAPP_VINCULACION_FICHAS = lista;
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

test('«baja» retira la unión; una frase que la contenga, no', () => {
  for (const t of ['baja', ' Baja. ', 'DESVINCULAR']) assert.ok(esBaja(t), t);
  for (const t of ['baja la clase', 'quiero darme de baja', '', undefined]) assert.ok(!esBaja(t), String(t));
});

test('el BSUID de otro contacto del mismo aviso no se le asigna a quien escribe', () => {
  const otros = [{ wa_id: '34600000001' }, { user_id: 'ES.otra' }];
  assert.equal(contactoDeMensaje({ from: '34600000001' }, otros)?.bsuid, null);
  assert.equal(contactoDeMensaje({ from: '34600000001' }, [{ user_id: 'ES.suya' }])?.bsuid, 'ES.suya');
});

test('baja sin BSUID: se retiran los vínculos de las fichas con ese número, solo de ese estudio', async () => {
  const filas = [fila('bsuid:ES.ana', 'ana'), fila('bsuid:ES.ana', 'ana', 'vinculacion', 'f'), fila('bsuid:ES.berta', 'berta')];
  await retirarPorBaja(falso(filas, [ficha('ana'), ficha('berta', '600000002')]), 'e', contacto(null));
  assert.deepEqual(filas.map((f) => `${f.studio_id} ${f.socio_id}`), ['f ana', 'e berta']);
});

test('el enlace de pago deja de servir tras la baja o si la ficha sale de la lista', async () => {
  const enlace = { id: 'p1', studio_id: 'e', socio_id: 'ana', sesion_id: 's', plan_id: 'pl', importe_centimos: 100, contacto_ref: 'bsuid:ES.ana', expira_en: hace(-1) };
  const abre = async (identidades: Fila[]) => {
    const base = falso(identidades, [ficha('ana')]) as unknown as { from: (t: string) => unknown };
    const q = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: enlace, error: null }) };
    return (await resolverEnlacePago({ from: (t: string) => (t === 'whatsapp_enlaces_pago' ? q : base.from(t)) } as never, 'a'.repeat(43))).ok;
  };
  assert.equal(await abre([fila('bsuid:ES.ana', 'ana')]), true);
  assert.equal(await abre([]), false);
  assert.equal(await abre([fila('bsuid:ES.otra', 'ana')]), false, 'otro vínculo de la misma ficha no reabre un enlace dado de baja');
  const lista = process.env.WHATSAPP_VINCULACION_FICHAS;
  process.env.WHATSAPP_VINCULACION_FICHAS = 'berta';
  assert.equal(await abre([fila('bsuid:ES.ana', 'ana')]), false);
  process.env.WHATSAPP_VINCULACION_FICHAS = lista;
});
