// I-062 contra Postgres de verdad (job `calidad-rls`): el aviso previo al cierre de una cuenta vinculada del plan
// gratis. Recorrido real (estadoDelPanel → aviso → Resend → cierre en la base); el correo cae en un SUMIDERO y nunca
// sale. Datos inventados. El interruptor se enciende solo en esta base local y se deja apagado.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import type { FilaEstadoPanel } from '../../lib/billing/estado-panel.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://localhost:54321';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'dummy';
Object.assign(process.env, {
  BILLING_ENFORCED: 'true', STRIPE_SECRET_KEY: 'clave-de-mentira', FOUNDING_GRATIS: '',
  STRIPE_PRICE_BASE: 'precio-base', STRIPE_PRICE_ESTUDIO: 'precio-estudio', STRIPE_PRICE_CADENA: 'precio-cadena',
  RESEND_API_KEY: 're_sumidero', RESEND_FROM: 'Tentare <hola@tentare.app>',
});
const { estadoDelPanel } = await import('../../lib/billing/estado-panel.ts');

// ── Sumidero: nada con destino a Resend sale de aquí ────────────────────────
const red = globalThis.fetch;
let entregas: { id: string; para: string; clave: string | null }[] = [];
let correoFalla = false;
globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
  if (new URL(url instanceof Request ? url.url : String(url)).host !== 'api.resend.com') return red(url, init);
  const responde = (status: number, cuerpo: object) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
  if (correoFalla) return responde(500, { name: 'application_error', message: 'caído' });
  const correo = JSON.parse(String(init?.body)) as { to: string[] };
  const entrega = { id: `sumidero-${entregas.length + 1}`, para: correo.to[0], clave: new Headers(init?.headers).get('idempotency-key') };
  entregas.push(entrega);
  return responde(200, { id: entrega.id });
}) as typeof fetch;

const admin = clienteAdminLocal();
const HORA = 3_600_000;
const hace = (horas: number) => new Date(Date.now() - horas * HORA).toISOString();

const interruptor = async (encendido: boolean) => {
  assert.ifError((await admin.from('interruptor_cierre_vinculo').update({ encendido, cambiado_por: 'prueba' }).eq('id', true)).error);
};
before(async () => {
  const { data } = await admin.from('interruptor_cierre_vinculo').select('encendido').eq('id', true).single();
  assert.equal(data?.encendido, false, 'nace apagado');
  await interruptor(true);
});
after(async () => { await interruptor(false); globalThis.fetch = red; });

/** Un estudio gratis con el margen vencido; con `motivo`, vinculado a otra cuenta ya cerrada. */
async function caso(motivo: 'stripe' | 'alumnas' | null, comprobar: (c: Caso) => Promise<void>) {
  const estudios: StudioFixture[] = [await crearStudioConPropietaria(admin)];
  const [nuevo] = estudios;
  try {
    if (motivo) estudios.push(await crearStudioConPropietaria(admin));
    const excedido = hace(60 * 24).slice(0, 10);
    for (const [i, e] of estudios.entries()) {
      assert.ifError((await admin.from('studios').update({ subscription_status: i ? 'gratis_cerrado' : 'gratis' }).eq('id', e.studioId)).error);
      // Vinculadas: cada una por debajo del límite, juntas por encima. Sola: por encima ella.
      assert.ifError((await admin.from('uso_plan_gratis').insert({
        studio_id: e.studioId, alumnas_activas: 1, reservas_30_dias: motivo ? 100 : 200, excedido_desde: excedido, medido_en: new Date().toISOString(),
      })).error);
    }
    if (motivo) {
      assert.ifError((await admin.from('vinculos_cuentas_gratis')
        .insert({ studio_id: nuevo.studioId, vinculado_id: estudios[1].studioId, motivo, cuenta: true })).error);
    }
    entregas = [];
    correoFalla = false;
    await comprobar({
      nuevo,
      panel: async (dentroDeHoras = 0) => {
        const { data } = await admin.from('studios').select('*').eq('id', nuevo.studioId).single();
        return estadoDelPanel(admin, data as unknown as FilaEstadoPanel, new Date(Date.now() + dentroDeHoras * HORA), { entorno: {}, stripe: null } as never);
      },
      cerrada: async () => (await admin.from('studios').select('subscription_status').eq('id', nuevo.studioId).single()).data?.subscription_status === 'gratis_cerrado',
      avisos: async () => (await admin.from('avisos_cierre_vinculo').select('cierra_el, ciclo, enviado_en').eq('owner_auth_user_id', nuevo.authUserId)).data ?? [],
    });
  } finally {
    await limpiarFixtures(admin, estudios);
  }
}
interface Caso {
  nuevo: StudioFixture;
  panel: (dentroDeHoras?: number) => Promise<unknown>;
  cerrada: () => Promise<boolean>;
  avisos: () => Promise<{ cierra_el: string; ciclo: number; enviado_en: string | null }[]>;
}

/** El cierre pedido directamente a la base, sin pasar por el panel. */
async function cierreDirecto({ nuevo, avisos }: Caso): Promise<unknown> {
  const [a] = await avisos();
  const { data, error } = await admin.rpc('cerrar_gratis_vinculada', {
    p_studio: nuevo.studioId, p_owner: nuevo.authUserId, p_cierra_el: a.cierra_el, p_ciclo: a.ciclo,
  });
  assert.ifError(error);
  return data;
}
const mueveEnvio = async ({ nuevo }: Caso, horas: number) => {
  assert.ifError((await admin.from('avisos_cierre_vinculo').update({ enviado_en: hace(horas) }).eq('owner_auth_user_id', nuevo.authUserId)).error);
};

test('vínculo firme: un solo aviso, y no se cierra hasta 48 h después de enviarlo', () => caso('stripe', async (c) => {
  await Promise.all([c.panel(), c.panel()]);
  await c.panel(1);
  assert.equal(entregas.length, 1);
  assert.match(entregas[0].para, /@rls-test\.invalid$/, 'al correo de la cuenta');
  assert.ok(entregas[0].clave?.startsWith(`cierre-vinculo/${c.nuevo.authUserId}/`));
  assert.equal((await c.avisos()).length, 1);
  console.log(`entrega en el sumidero: ${entregas[0].id}`);

  await mueveEnvio(c, 47);
  await c.panel();
  assert.equal(await cierreDirecto(c), false, 'la base tampoco');
  assert.equal(await c.cerrada(), false);

  await mueveEnvio(c, 49);
  await c.panel();
  assert.equal(await c.cerrada(), true);
  assert.equal(entregas.length, 1);
}));

test('si el envío falla no se cierra, ni pasadas 48 h; al recuperarse sale uno y empieza el plazo', () => caso('stripe', async (c) => {
  correoFalla = true;
  await c.panel();
  await c.panel(49);
  assert.deepEqual((await c.avisos()).map((a) => a.enviado_en), [null]);
  assert.equal(await cierreDirecto(c), false);
  assert.equal(await c.cerrada(), false);

  correoFalla = false;
  await c.panel(50);
  assert.equal(entregas.length, 1);
  assert.equal(await c.cerrada(), false);
}));

test('vínculo dudoso: a revisión, sin aviso y sin cerrar', () => caso('alumnas', async (c) => {
  await c.panel();
  await c.panel(30 * 24);
  assert.equal(entregas.length, 0);
  assert.deepEqual(await c.avisos(), []);
  assert.equal(await c.cerrada(), false);
}));

test('cuenta no vinculada: se cierra como siempre y no recibe este aviso', () => caso(null, async (c) => {
  await c.panel();
  assert.equal(entregas.length, 0);
  assert.deepEqual(await c.avisos(), []);
  assert.equal(await c.cerrada(), true);
}));
