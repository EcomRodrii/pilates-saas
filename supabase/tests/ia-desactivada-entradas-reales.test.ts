// ROOM 58 · «No usar IA con datos de clientes»: TODAS las entradas de IA del servidor, llamadas en proceso con sesión de verdad
// contra el Supabase local del job `calidad-rls`. Con el control activo cada una responde 403 IA_DESACTIVADA antes de hablar con
// ningún proveedor de IA (no hay clave ni red de IA en este test: si alguna llegase a llamar, fallaría de otra forma).
// Con el control apagado (por defecto) NO responde IA_DESACTIVADA. Datos ficticios. No valida el panel real.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
// El asistente solo existe si está encendido y hay clave: se enciende con una clave FALSA (nunca real) para llegar a SU guardia.
// Cada petición lleva cuerpo vacío: aun sin el control, ninguna llega a hablar con un proveedor de IA.
process.env.ASISTENTE_IA = 'on';
process.env.ANTHROPIC_API_KEY = 'sk-ant-ensayo-no-es-real';
process.env.STRIPE_SECRET_KEY = 'sk_test_ensayo_no_es_real';

const admin = clienteAdminLocal();
const fixtures: StudioFixture[] = [];
const RUTAS = [
  'app/api/ai/campana-asistente/route.ts', 'app/api/ai/ficha-clinica-clase/route.ts', 'app/api/ai/ficha-clinica-socio/route.ts',
  'app/api/ai/recomendacion/route.ts', 'app/api/ai/instructor-note/route.ts', 'app/api/asistente/route.ts',
  'app/api/asistente/packs/route.ts', 'app/api/asistente/acciones/confirmar/route.ts',
  'app/api/migracion/analizar/route.ts',
] as const;
let on: StudioFixture, off: StudioFixture, tOn: string, tOff: string;
let n = 0;

before(async () => {
  on = await crearStudioConPropietaria(admin); off = await crearStudioConPropietaria(admin); fixtures.push(on, off);
  await admin.from('studios').update({ politica_ia_desactivada: true }).eq('id', on.studioId);
  tOn = (await on.comoPropietaria.auth.getSession()).data.session!.access_token;
  tOff = (await off.comoPropietaria.auth.getSession()).data.session!.access_token;
});
after(async () => { await limpiarFixtures(admin, fixtures); });

async function llamar(ruta: string, token: string) {
  const mod = await import(`../../${ruta}`) as { POST: (r: NextRequest) => Promise<Response> };
  const req = new NextRequest(`http://localhost/${ruta}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-forwarded-for': `10.1.${Math.floor(++n / 250)}.${n % 250}` }, body: '{}',
  });
  const r = await mod.POST(req);
  return { status: r.status, codigo: ((await r.json().catch(() => ({}))) as { codigo?: string }).codigo };
}

for (const ruta of RUTAS) {
  test(`${ruta}: IA desactivada → 403 IA_DESACTIVADA; por defecto no`, async () => {
    const a = await llamar(ruta, tOn);
    assert.deepEqual([a.status, a.codigo], [403, 'IA_DESACTIVADA']);
    const b = await llamar(ruta, tOff).catch((e: unknown) => ({ status: 0, codigo: `lanzó: ${String(e).slice(0, 60)}` }));
    assert.notEqual(b.codigo, 'IA_DESACTIVADA', 'el control apagado no corta nada');
  });
}
