// `codigos_pago_clase` (migr 20261229160000): el código por correo con el que alguien sin sesión demuestra que es suyo un pago de
// clase ya empezado. Contra Postgres de verdad (job `calidad-rls`), con el módulo real (`lib/billing/codigo-pago-clase.ts`):
//   · nadie del cliente la lee ni la escribe, ni la propietaria de su estudio;
//   · el mismo código muchas veces a la vez da UN billete, y a la vez no se comparan más de cinco;
//   · no vale para otro correo, otra clase u otro estudio, ni caducado;
//   · se va con su intención, y al día siguiente.
// El correo es una función de este proceso: ninguno sale de la máquina.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { clienteAdminLocal, clienteAnonLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { billeteDeCorreoValido, comprobarCodigoDePago, enviarCodigoDePago } from '../../lib/billing/codigo-pago-clase.ts';
import { quienPaga } from '../../lib/billing/clave-checkout-embebido.ts';
import { borrarIntencionesViejas } from '../../lib/billing/barrido-pagos-clase.ts';

const admin = clienteAdminLocal();
const TABLA = 'codigos_pago_clase';
const SECRETO = 'secreto-de-prueba';
const CORREO = 'persona@codigo-test.invalid';

async function conEstudios(n: number, prueba: (...estudios: StudioFixture[]) => Promise<void>) {
  const estudios: StudioFixture[] = [];
  try {
    for (let i = 0; i < n; i++) estudios.push(await crearStudioConPropietaria(admin));
    await prueba(...estudios);
  } finally {
    // Los códigos se van con su intención.
    for (const e of estudios) await admin.from('intenciones_pago_clase').delete().eq('studio_id', e.studioId);
    await limpiarFixtures(admin, estudios);
  }
}
/** Alguien empezó a pagar esa clase con ese correo. */
async function pagoEmpezado(studioId: string, sesionId = 'ses-1', correo = CORREO) {
  const { error } = await admin.from('intenciones_pago_clase').insert({ id: crypto.randomUUID(), studio_id: studioId, sesion_id: sesionId, identidad: quienPaga(null, correo) });
  assert.equal(error, null);
}
/** Lo pide y lee el código en su buzón. */
async function pedir(studioId: string, o: { sesionId?: string; correo?: string; ok?: boolean } = {}) {
  const pago = { studioId, sesionId: o.sesionId ?? 'ses-1', correo: o.correo ?? CORREO };
  const reto = crypto.randomUUID();
  const buzon: string[] = [];
  await enviarCodigoDePago(admin, { ...pago, reto, secreto: SECRETO, enviar: async (c) => { buzon.push(c.codigo); return { ok: o.ok ?? true }; } });
  return { ...pago, reto, codigo: buzon[0], secreto: SECRETO };
}
const otro = (codigo: string) => String((Number(codigo) + 1) % 1_000_000).padStart(6, '0');
const fila = async (reto: string) => {
  const { data, error } = await admin.from(TABLA).select('*').eq('id', reto).maybeSingle();
  assert.equal(error, null);
  return data as { intentos: number; usado_en: string | null; caduca_en: string } | null;
};

test('nadie del cliente lee ni escribe los códigos: ni sin sesión, ni la propietaria de su estudio, ni la de otro', async () => {
  await conEstudios(2, async (a, b) => {
    await pagoEmpezado(a.studioId);
    const { reto } = await pedir(a.studioId);
    for (const [quien, cliente] of [['sin sesión', clienteAnonLocal()], ['su propietaria', a.comoPropietaria], ['la de otro estudio', b.comoPropietaria]] as const) {
      const pasos = {
        lee: await cliente.from(TABLA).select('id'),
        mete: await cliente.from(TABLA).insert({ id: crypto.randomUUID(), studio_id: a.studioId, intencion_id: 'x', codigo_hash: '0'.repeat(64), caduca_en: new Date().toISOString() }),
        cambia: await cliente.from(TABLA).update({ intentos: 0 }).eq('id', reto).select('id'),
        borra: await cliente.from(TABLA).delete().eq('id', reto).select('id'),
      };
      for (const [paso, r] of Object.entries(pasos)) assert.equal(r.error?.code, '42501', `${quien}: ${paso}`);
    }
    assert.equal((await fila(reto))?.intentos, 0, 'el servidor la sigue viendo igual (control)');
  });
});

test('⚠️ el mismo código veinte veces a la vez da un billete, y después ninguno', async () => {
  await conEstudios(1, async (a) => {
    await pagoEmpezado(a.studioId);
    const p = await pedir(a.studioId);
    const billetes = (await Promise.all(Array.from({ length: 20 }, () => comprobarCodigoDePago(admin, p)))).filter(Boolean);
    assert.equal(billetes.length, 1);
    assert.equal(billeteDeCorreoValido(billetes[0], p, SECRETO), true);
    assert.equal(await comprobarCodigoDePago(admin, p), null);
    assert.ok((await fila(p.reto))?.usado_en);
  });
});

test('⚠️ cinco intentos, aunque lleguen treinta a la vez; después, ni el bueno', async () => {
  await conEstudios(1, async (a) => {
    await pagoEmpezado(a.studioId);
    const p = await pedir(a.studioId);
    // Las escrituras que cuentan un intento, que son las que dejan comparar: el contador final no las distingue.
    let comparaciones = 0;
    const contando = createClient(process.env.SUPABASE_LOCAL_URL!, process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY!, { auth: { persistSession: false }, global: { fetch: async (url, init) => {
      const res = await fetch(url, init);
      if (init?.method === 'PATCH' && String(init.body).includes('"intentos"')) comparaciones += (await res.clone().json() as unknown[]).length;
      return res;
    } } });
    for (let tanda = 0; tanda < 6; tanda++) await Promise.all(Array.from({ length: 30 }, () => comprobarCodigoDePago(contando, { ...p, codigo: otro(p.codigo) })));
    assert.deepEqual([comparaciones, (await fila(p.reto))?.intentos], [5, 5]);
    assert.equal(await comprobarCodigoDePago(admin, p), null);
  });
});

test('⚠️ un código no vale para otro correo, otra clase, otro estudio u otra petición, ni caducado; y sin pago empezado no hay ninguno', async () => {
  await conEstudios(2, async (a, b) => {
    for (const e of [a, b]) { await pagoEmpezado(e.studioId); await pagoEmpezado(e.studioId, 'ses-2'); }
    await pagoEmpezado(a.studioId, 'ses-1', 'otra@codigo-test.invalid');
    const p = await pedir(a.studioId);
    const deOtra = await pedir(a.studioId, { correo: 'otra@codigo-test.invalid' });
    for (const ajeno of [{ correo: 'otra@codigo-test.invalid' }, { sesionId: 'ses-2' }, { studioId: b.studioId }]) {
      assert.equal(await comprobarCodigoDePago(admin, { ...p, ...ajeno }), null, JSON.stringify(ajeno));
    }
    assert.equal(await comprobarCodigoDePago(admin, { ...p, reto: deOtra.reto }), null, 'otra petición');
    const billete = await comprobarCodigoDePago(admin, p);
    assert.ok(billete, 'el suyo, sí (control)');
    for (const ajeno of [{ correo: 'otra@codigo-test.invalid' }, { sesionId: 'ses-2' }, { studioId: b.studioId }]) {
      assert.equal(billeteDeCorreoValido(billete, { ...p, ...ajeno }, SECRETO), false, `billete: ${JSON.stringify(ajeno)}`);
    }
    const viejo = await pedir(a.studioId);
    await admin.from(TABLA).update({ caduca_en: new Date(Date.now() - 1000).toISOString() }).eq('id', viejo.reto);
    assert.equal(await comprobarCodigoDePago(admin, viejo), null, 'caducado');
    const nada = await pedir(a.studioId, { correo: 'nadie@codigo-test.invalid' });
    assert.equal(nada.codigo, undefined);
    assert.equal(await fila(nada.reto), null);
  });
});

test('si el correo no sale, el código no queda; los demás se van con su intención o al día siguiente', async () => {
  await conEstudios(1, async (a) => {
    await pagoEmpezado(a.studioId);
    await pagoEmpezado(a.studioId, 'ses-2');
    const fallido = await pedir(a.studioId, { ok: false });
    assert.equal(await fila(fallido.reto), null);
    const [deAyer, deHoy, sinIntencion] = [await pedir(a.studioId), await pedir(a.studioId), await pedir(a.studioId, { sesionId: 'ses-2' })];
    await admin.from(TABLA).update({ creado_en: new Date(Date.now() - 25 * 3_600_000).toISOString() }).eq('id', deAyer.reto);
    await borrarIntencionesViejas(admin);
    await admin.from('intenciones_pago_clase').delete().eq('studio_id', a.studioId).eq('sesion_id', 'ses-2');
    assert.deepEqual([await fila(deAyer.reto), (await fila(deHoy.reto)) !== null, await fila(sinIntencion.reto)], [null, true, null]);
  });
});
