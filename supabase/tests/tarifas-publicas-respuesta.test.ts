// Lo que viaja en la respuesta pública del estudio: solo tarifas publicadas; la clienta, además, las suyas.
// Datos ficticios, base local.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { fetchPublicStudioData } from '../../lib/db/supabase-data-admin.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

// El cliente del servidor guarda `fetch` al crearse (primera lectura), así que el interceptor se pone antes.
let fallar = false;
const fetchReal = globalThis.fetch;
globalThis.fetch = (async (entrada: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
  const url = decodeURIComponent(entrada instanceof Request ? entrada.url : String(entrada));
  if (fallar && url.includes('/rest/v1/planes_tarifa') && url.includes('id=in.')) {
    return new Response(JSON.stringify({ message: 'fallo simulado' }), { status: 400, headers: { 'content-type': 'application/json' } });
  }
  return fetchReal(entrada, init);
}) as typeof fetch;

const admin = clienteAdminLocal();
let n = 0;
const id = (p: string) => `${p}-tpr-${process.pid}-${Date.now()}-${n++}`;

test('respuesta pública: sin publicar y archivadas no viajan; la clienta sí recibe la suya', async () => {
  const s = await crearStudioConPropietaria(admin);
  try {
    const plan = async (extra: Record<string, unknown>) => {
      const nuevo = id('plan');
      const { error } = await admin.from('planes_tarifa').insert({ id: nuevo, studio_id: s.studioId, nombre: 'Cuota ficticia', precio: 69, tipo: 'MENSUAL', activo: true, ...extra });
      assert.ok(!error, error?.message);
      return nuevo;
    };
    const publicada = await plan({});
    const suya = await plan({ activo: false, venta_interna: true });
    const ajena = await plan({ activo: false });
    const archivada = await plan({ activo: false, archivado_en: new Date().toISOString() });

    const slug = id('estudio').toLowerCase();
    const { error: esl } = await admin.from('studios').update({ slug }).eq('id', s.studioId);
    assert.ok(!esl, esl?.message);
    const socio = await crearSocia(admin, s.studioId);
    const { data: ficha } = await admin.from('socios').update({ auth_user_id: s.authUserId }).eq('id', socio).select('email').single();
    const { error: es } = await admin.from('suscripciones').insert({ id: id('sus'), studio_id: s.studioId, socio_id: socio, plan_id: suya, estado: 'ACTIVA', fecha_inicio: new Date().toISOString().slice(0, 10) });
    assert.ok(!es, es?.message);

    const ids = (d: unknown) => (d as { planesTarifa: { id: string }[] }).planesTarifa.map(p => p.id).sort();
    for (const liviano of [false, true]) {
      // Primero ella y después sin sesión: lo suyo no puede quedarse en la caché común.
      const conSesion = await fetchPublicStudioData(slug, { authUserId: s.authUserId, email: ficha!.email as string }, { liviano });
      assert.deepEqual(ids(conSesion), [publicada, suya].sort(), `clienta, liviano=${liviano}`);
      assert.equal((conSesion as unknown as { socia: { incompleta: boolean } }).socia.incompleta, false);
      const anonima = await fetchPublicStudioData(slug, undefined, { liviano });
      assert.deepEqual(ids(anonima), [publicada], `sin sesión, liviano=${liviano}`);
    }
    assert.ok(ajena && archivada);

    // Si falla SOLO la lectura de su tarifa sin publicar, la respuesta lo dice: no se afirma que su cuota no cubra.
    fallar = true;
    try {
      const rota = await fetchPublicStudioData(slug, { authUserId: s.authUserId, email: ficha!.email as string }, { liviano: false });
      const r = rota as unknown as { socia: { incompleta: boolean; suscripciones: unknown[] } };
      assert.deepEqual(ids(rota), [publicada]);
      assert.equal(r.socia.suscripciones.length, 1);
      assert.equal(r.socia.incompleta, true);
    } finally {
      fallar = false;
    }
  } finally {
    await limpiarFixtures(admin, [s]);
  }
});
