// «Nueva socia» por la cola interna, de extremo a extremo contra la base local desechable de CI: la tabla,
// funciones y disparadores de la migración, PostgREST de verdad, despachador, ruta del cron, cola-tick y trabajador.
// Dobles solo para Resend (no sale ningún correo) y para el envío de eventos a Inngest, que se apunta.
//
// Fuera de `supabase/tests/` a propósito: necesita que nada más esté usando la cola mientras corre. CI lo
// ejecuta en un paso aparte, cuando aquellas pruebas han terminado.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { textoConsentimientoMarketing } from '../../lib/legal-textos.ts';
import { hoyEnEstudio, masDias } from '../../lib/utils.ts';

// Antes de crear ningún cliente: solo la base desechable de CI, en la propia máquina.
function destinoLocal(nombre: string): URL {
  const url = new URL(process.env[nombre] ?? 'falta:');
  assert.equal(process.env.CI, 'true', 'esta prueba escribe en la cola: solo corre en CI');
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

process.env.COLA_FRANJA_UTC = '0-24'; // la prueba corre a cualquier hora
const hoy = hoyEnEstudio(new Date());
const marca = `rec${process.pid}${Date.now()}`;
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

before(async () => {
  // La cola la trae la migración. Con tareas de otra prueba, los recuentos de abajo no valdrían.
  const [{ n }] = await sql`select count(*)::int as n from public.cola_tareas where estado in ('pendiente','en_curso')`;
  assert.equal(n, 0, 'hay tareas vivas en la cola');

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
      await sql`delete from public.cola_tareas where carga ->> 'studioId' like ${`${studio.studioId}%`}`;
      await admin.from('automation_logs').delete().eq('studio_id', studio.studioId);
      await limpiarFixtures(admin, [studio]);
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
  // El cron ejecuta él la tarea; al despertador que llegue después no le queda nada.
  const enInngest = inngestRecibe.length;
  assert.deepEqual(await cron(), { creadas: 0 }, 'la creó el despachador');
  assert.equal(inngestRecibe.length, enInngest, 'el cron no manda nada a Inngest');
  const resumen = await ejecutar(colaTick) as { completados: number; reintentos: number };
  assert.deepEqual([resumen.completados, resumen.reintentos], [0, 0]);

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

test('borrar o suprimir una ficha la quita de las tareas sin terminar de su estudio', async () => {
  const { studioId } = studio;
  const a = await crearSocia(admin, studioId);
  const b = await crearSocia(admin, studioId);
  const otra = `${a}x`; // empieza igual que `a`: no se puede llevar por delante
  const claves = [`c:regla:${a}:-:ENVIAR_EMAIL`, `m:auto:${b}`, `m:auto:${otra}`];
  const pasos = {
    'procesar-lote-0': { claves, quedan: false },
    // La forma de las lecturas de impagos: `socio_id` en unas listas y `socioId` en otras.
    lecturas: { v: { recibos: [{ socio_id: a }, { socio_id: otra }], sinCaducidad: [{ socioId: a }, { socioId: otra }] } },
  };
  const tipo = `supresion-${marca}`;
  for (const [clave, estado, estudio] of [['pendiente', 'pendiente', studioId], ['en-curso', 'en_curso', studioId],
    ['muerta', 'muerta', studioId], ['ajena', 'pendiente', `${studioId}-otro`]]) {
    const enCurso = estado === 'en_curso';
    await sql`insert into public.cola_tareas (tipo, clave, carga, pasos, estado, intentos, ficha, reclamada_hasta)
      values (${tipo}, ${clave}, ${sql.json({ studioId: estudio })}, ${sql.json(pasos)}, ${estado}, ${enCurso ? 1 : 0},
              ${enCurso ? sql`gen_random_uuid()` : null}, ${enCurso ? sql`now() + interval '10 minutes'` : null})`;
  }
  // Sustituciones no lleva datos de clientas: la supresión no le quita la ficha a mitad.
  await sql`insert into public.cola_tareas (tipo, clave, carga, estado, intentos, ficha, reclamada_hasta)
    values ('sustitucion-escalar', ${marca}, ${sql.json({ studioId })}, 'en_curso', 1, gen_random_uuid(), now() + interval '10 minutes')`;
  const leer = async () => Object.fromEntries((await sql`select clave, estado, ficha, reclamada_hasta, disponible_en,
    minimizada_en, pasos -> 'procesar-lote-0' -> 'claves' as claves, pasos -> 'lecturas' -> 'v' as lecturas from public.cola_tareas where tipo = ${tipo}`)
    .map(f => [f.clave as string, f]));
  const antes = await leer();

  await sql`update public.socios set activo = false, borrado_en = now() where id = ${a}`;
  let filas = await leer();
  for (const clave of ['pendiente', 'en-curso', 'muerta']) {
    assert.deepEqual(filas[clave].claves, claves.slice(1), clave);
    assert.ok(filas[clave].minimizada_en, clave);
    assert.deepEqual(filas[clave].lecturas, { recibos: [{ socio_id: otra }], sinCaducidad: [{ socioId: otra }] }, clave);
  }
  const [sustitucion] = await sql`select estado, ficha is not null as con_ficha from public.cola_tareas where clave = ${marca}`;
  assert.deepEqual([sustitucion.estado, sustitucion.con_ficha], ['en_curso', true]);
  assert.deepEqual([filas.muerta.estado, filas.ajena.claves, filas.ajena.minimizada_en], ['muerta', claves, null]);
  // Quien la tenía en curso pierde la ficha y no puede volver a guardar; se retoma al vencer su plazo.
  const cogida = filas['en-curso'];
  assert.deepEqual([cogida.estado, cogida.ficha, cogida.reclamada_hasta], ['pendiente', null, null]);
  assert.deepEqual(cogida.disponible_en, antes['en-curso'].reclamada_hasta);
  const [{ guardado }] = await sql`select public.cola_guardar_paso(
    (select id from public.cola_tareas where tipo = ${tipo} and clave = 'en-curso'), ${antes['en-curso'].ficha},
    'procesar-lote-0', ${sql.json({ claves })}, 60) as guardado`;
  assert.equal(guardado, false);

  await sql`delete from public.socios where id = ${b}`;
  filas = await leer();
  for (const clave of ['pendiente', 'en-curso', 'muerta']) assert.deepEqual(filas[clave].claves, claves.slice(2), clave);
  assert.deepEqual(filas.ajena.claves, claves);
});
