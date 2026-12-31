// «Nueva socia» por la cola interna, de extremo a extremo contra la base local desechable de CI: el SQL
// propuesto instalado en `public`, PostgREST de verdad, despachador, ruta del cron, cola-tick y trabajador.
// Dobles solo para Resend (no sale ningún correo) y para el envío de eventos a Inngest, que se apunta.
//
// Fuera de `supabase/tests/` a propósito: PostgREST solo ve `public`, y lo que aquí se instala ahí lo verían
// las pruebas que revisan el esquema entero. CI lo ejecuta en un paso aparte, cuando aquellas han terminado.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { textoConsentimientoMarketing } from '../../lib/legal-textos.ts';
import { hoyEnEstudio, masDias } from '../../lib/utils.ts';

// Antes de crear ningún cliente: solo la base desechable de CI, en la propia máquina.
function destinoLocal(nombre: string): URL {
  const url = new URL(process.env[nombre] ?? 'falta:');
  assert.equal(process.env.CI, 'true', 'esta prueba instala y borra tablas: solo corre en CI');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), `${nombre} no es local`);
  // `?host=` cambiaría el destino sin cambiar el de la dirección.
  assert.equal(url.search, '', `${nombre} no admite parámetros`);
  return url;
}
const LOCAL = destinoLocal('SUPABASE_LOCAL_URL');
destinoLocal('SUPABASE_LOCAL_DB_URL');

const admin = clienteAdminLocal();
const sql = sqlLocal();
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: process.env.SUPABASE_LOCAL_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.SUPABASE_LOCAL_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY, SUPABASE_CRON_SECRET: 'secreto-ficticio',
  RESEND_API_KEY: 're_ficticia', OAUTH_STATE_SECRET: 'secreto-de-test', SUSTITUCION_TOKEN_SECRET: 'secreto-de-test',
});

const hoy = hoyEnEstudio(new Date());
const marca = `rec${process.pid}${Date.now()}`;
const FUNCIONES = ['cola_encolar', 'cola_encolar_dia', 'cola_reclamar', 'cola_guardar_paso', 'cola_completar', 'cola_soltar',
  'cola_proximo_en_s', 'cola_hay_lista', 'cola_olvidar_socias', 'cola_caducar', 'cola_recuento', 'cola_sin'];
/** Solo lo que instaló esta prueba: es lo único que borra al salir. */
let propias: string[] | null = null;
let studio: StudioFixture;
/** Los dos avisos de «Nueva socia»: alta de ayer (bienvenida) y de hace tres días (seguimiento). Nunca de hoy: entre
 * las 00:00 y la 01:00 de Madrid, «hoy» aún es mañana en UTC y el alta saldría en el futuro. */
const socias: { id: string; email: string }[] = [];
const envios: { para: string; clave: string }[] = [];
const inngestRecibe: unknown[] = [];

const fetchReal = globalThis.fetch;
globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  if (url.host === LOCAL.host) return fetchReal(entrada, init);
  assert.equal(url.host, 'api.resend.com', 'fuera de la base local solo existe el doble de Resend');
  const req = new Request(entrada as never, init);
  const clave = req.headers.get('idempotency-key') ?? '';
  assert.ok(clave);
  envios.push({ para: [(await req.json() as { to: string | string[] }).to].flat().join(), clave });
  return new Response(JSON.stringify({ id: clave }), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

async function ok<T>(consulta: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await consulta;
  assert.ok(!error, error?.message);
  return data;
}

const funcionesCola = (c: typeof sql) => c<{ firma: string }[]>`select p.oid::regprocedure::text as firma from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ${c(FUNCIONES)}`;

before(async () => {
  // Si ya hay una cola (una migración, u otra prueba), no es nuestra: se para sin tocar nada.
  const [{ existe }] = await sql`select to_regclass('public.cola_tareas') is not null as existe`;
  assert.ok(!existe && !(await funcionesCola(sql)).length, 'ya hay una cola en public: no se instala ni se borra');
  // En una transacción: o queda entera y es nuestra, o no queda nada.
  propias = await sql.begin(async t => {
    await t.unsafe(readFileSync(new URL('../../docs/sql-propuesto/cola-tareas.sql', import.meta.url), 'utf8'));
    return (await funcionesCola(t as unknown as typeof sql)).map(f => f.firma);
  }) as string[];
  await sql`notify pgrst, 'reload schema'`;
  const limite = Date.now() + 30_000;
  for (;;) {
    const { error } = await admin.rpc('cola_proximo_en_s' as never);
    if (!error) break;
    assert.ok(Date.now() < limite, `PostgREST no ve la cola: ${error.message}`);
    await new Promise(r => setTimeout(r, 250));
  }

  studio = await crearStudioConPropietaria(admin);
  const { studioId } = studio;
  await ok(admin.from('automation_rules').delete().eq('studio_id', studioId));
  await ok(admin.from('automatizaciones').delete().eq('studio_id', studioId));
  const [{ nombre }] = await sql<{ nombre: string }[]>`select nombre from public.studios where id = ${studioId}`;
  for (const [i, dias] of [-1, -3].entries()) {
    const id = await crearSocia(admin, studioId);
    const email = `${marca}-${i}@tentare.app`;
    await ok(admin.from('socios').update({
      email, fecha_alta: masDias(hoy, dias), consentimiento_marketing_texto: textoConsentimientoMarketing({ nombre }),
    }).eq('id', id));
    socias.push({ id, email });
  }
  // Bienvenida (marketing, días 0 y 1) y seguimiento (regla, desde el día 2).
  await ok(admin.from('automatizaciones').insert({
    id: `${marca}-alta`, studio_id: studioId, nombre: 'Bienvenida', trigger: 'NUEVA_ALTA', accion: 'EMAIL',
    asunto: 'Te damos la bienvenida', mensaje: 'Hola', activa: true,
  }));
  await ok(admin.from('automation_rules').insert({
    id: `${marca}-seguimiento`, studio_id: studioId, nombre: 'Seguimiento', descripcion: '', icono: '',
    trigger: 'NUEVA_SOCIA', condicion: {}, pasos: [], activa: true,
  }));
});

after(async () => {
  try {
    if (studio) {
      await admin.from('automation_logs').delete().eq('studio_id', studio.studioId);
      await limpiarFixtures(admin, [studio]);
    }
    if (propias) {
      // Sin `cascade`: si algo ajeno colgara de ello, que falle en vez de llevárselo.
      await sql.unsafe(`drop function ${propias.join(', ')}`);
      await sql.unsafe('drop table public.cola_tareas');
      await sql`notify pgrst, 'reload schema'`;
    }
  } finally {
    globalThis.fetch = fetchReal;
    await sql.end({ timeout: 5 });
  }
});

test('Nueva socia por la cola: un aviso a cada una, nada suyo en Inngest y sin repetir', async () => {
  const { studioId } = studio;
  process.env.COLA_AUTOMATIZACIONES = 'on';
  process.env.COLA_ESTUDIOS = `${studioId}@${hoy}`;

  const { inngest } = await import('../../lib/inngest/client.ts');
  (inngest as unknown as { send: (e: unknown) => Promise<unknown> }).send = async e => { inngestRecibe.push(e); return { ids: [] }; };
  const { automatizacionesDispatcher } = await import('../../lib/inngest/automatizaciones.ts');
  const { colaTick } = await import('../../lib/inngest/cola-tick.ts');
  const { POST } = await import('../../app/api/cron/cola-automatizaciones/route.ts');
  const { NextRequest } = await import('next/server');

  const ejecutar = async (f: unknown) => {
    const step = {
      async run(paso: string, fn: () => Promise<unknown>) {
        const resultado = await fn();
        inngestRecibe.push({ paso, resultado });
        return resultado;
      },
      async sendEvent(paso: string, eventos: unknown) { inngestRecibe.push({ paso, eventos }); },
      async sleep() {},
    };
    const salida = await (f as { fn: (c: { step: unknown }) => Promise<unknown> }).fn({ step });
    inngestRecibe.push({ salida });
    return salida;
  };
  const cron = async () => (await POST(new NextRequest('http://app.falsa/api/cron/cola-automatizaciones', {
    method: 'POST', headers: { authorization: 'Bearer secreto-ficticio' },
  }))).json() as Promise<{ creadas: number }>;

  await ejecutar(automatizacionesDispatcher);
  assert.deepEqual(await cron(), { creadas: 0 }, 'la creó el despachador');
  const resumen = await ejecutar(colaTick) as { completados: number; reintentos: number };
  assert.deepEqual([resumen.completados, resumen.reintentos], [1, 0]);

  // Repetir cron y cola no vuelve a enviar.
  assert.deepEqual(await cron(), { creadas: 0 });
  await ejecutar(colaTick);

  assert.deepEqual(envios.map(e => e.para).sort(), socias.map(s => s.email).sort());
  assert.equal(new Set(envios.map(e => e.clave)).size, 2);
  const logs = await ok(admin.from('automation_logs').select('socio_id, resultado').eq('studio_id', studioId));
  assert.deepEqual((logs ?? []).map(l => `${l.socio_id} ${l.resultado}`).sort(), socias.map(s => `${s.id} EJECUTADO`).sort());
  const filas = await sql`select estado, carga from public.cola_tareas where clave = ${`${studioId}@${hoy}`}`;
  assert.deepEqual(filas.map(f => [f.estado, f.carga]), [['hecha', {}]]);
  const visto = JSON.stringify(inngestRecibe);
  assert.ok(visto.includes('"paso":"drenar"'), 'lo apuntado incluye la pasada de la cola');
  for (const dato of [studioId, marca, ...socias.flatMap(s => [s.id, s.email])]) assert.ok(!visto.includes(dato), `Inngest vería ${dato}`);
});
