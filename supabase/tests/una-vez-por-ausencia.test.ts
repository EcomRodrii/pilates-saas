// Una ausencia, un aviso: contra el Supabase LOCAL del job `calidad-rls` y con las MISMAS funciones que usa el
// análisis diario (lib/inngest/decision.ts, paso «seleccionar-autonomas»), el importador y el barrido de la campana.
// Datos ficticios; nada sale: cualquier petición fuera del Supabase local se corta y hace fallar la prueba.
//
//  · `dbUltimaEjecucionPorClave` encuentra lo que salió o pudo salir, sin cruzar de estudio y en lotes;
//  · con análisis y aprobaciones a la vez solo se aprueba una; tras un envío interrumpido no sale otra;
//  · importar y reimportar un historial no abre envíos ni avisos, ni los repite;
//  · la campana de «Cliente inactivo» es una fila para la propietaria: ni a la clienta ni por otro canal.
import { after, afterEach, before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, sqlLocal, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import type { CandidataPriorizada } from '../../lib/decision/tipos.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
const LOCAL = process.env.SUPABASE_LOCAL_URL!;
process.env.NEXT_PUBLIC_SUPABASE_URL = LOCAL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
// Con secreto, el motor SÍ intentaría entregar por un canal externo si lo hubiera: así se vería.
process.env.CRON_SECRET = 'secreto-ficticio';
process.env.NEXT_PUBLIC_APP_URL = 'http://no-existe.invalid';

const fueraDeLocal: string[] = [];
const fetchReal = globalThis.fetch;
globalThis.fetch = (entrada, init) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  if (url.startsWith(LOCAL)) return fetchReal(entrada, init);
  fueraDeLocal.push(url);
  return Promise.reject(new Error(`petición fuera de local: ${url}`));
};

const admin = clienteAdminLocal();
const sql = sqlLocal();
const DIA = 86_400_000;
const hace = (dias: number) => new Date(Date.now() - dias * DIA).toISOString();

let db: typeof import('../../lib/decision/db.ts');
let autonomia: typeof import('../../lib/decision/autonomia.ts');
let confianza: typeof import('../../lib/decision/confianza.ts');
let snapshot: typeof import('../../lib/decision/snapshot.ts');
let especialista: typeof import('../../lib/decision/especialistas/retencion.ts');
let campana: typeof import('../../lib/notificaciones/bonos-inactivas-cron.ts');
let importador: typeof import('../../app/api/reservas/import/route.ts');

before(async () => {
  db = await import('../../lib/decision/db.ts');
  autonomia = await import('../../lib/decision/autonomia.ts');
  confianza = await import('../../lib/decision/confianza.ts');
  snapshot = await import('../../lib/decision/snapshot.ts');
  especialista = await import('../../lib/decision/especialistas/retencion.ts');
  campana = await import('../../lib/notificaciones/bonos-inactivas-cron.ts');
  importador = await import('../../app/api/reservas/import/route.ts');
});
afterEach(() => { mock.timers.reset(); assert.deepEqual(fueraDeLocal, [], 'nada sale del Supabase local'); });
after(async () => { globalThis.fetch = fetchReal; await sql.end(); });

async function decisionSession(studioId: string): Promise<string> {
  const id = `ds-${crypto.randomUUID()}`;
  await sql`insert into public.decision_sessions (id, studio_id, disparado_por, algorithm_version) values (${id}, ${studioId}, 'CRON', 'test')`;
  return id;
}

async function resuelta(studioId: string, ses: string, clave: string, estado: string, resueltoEn: string | null, resultado: Record<string, boolean | string> | null = null) {
  await sql`insert into public.recomendaciones
      (id, studio_id, decision_session_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo,
       confianza, prioridad, accion, estado, expira_en, resuelto_en, resultado)
    values (${`rec-${crypto.randomUUID()}`}, ${studioId}, ${ses}, 'test', 'RETENCION', 'ENVIAR_REACTIVACION', ${clave}, 't', 'm',
       ${sql.json({ nivel: 'ALTA', evidencia: [], autonomiaMaxima: 2 })}, 'ALTA', ${sql.json({ tipo: 'ENVIAR_EMAIL', plantilla: 'REACTIVACION' })},
       ${estado}, now() + interval '7 days', ${resueltoEn}, ${resultado ? sql.json(resultado) : null})`;
}

const candidata = (socioId: string, diasSinVenir: number): CandidataPriorizada => ({
  especialista: 'RETENCION', tipo: 'ENVIAR_REACTIVACION', dedupeKey: `RETENCION:ENVIAR_REACTIVACION:${socioId}`,
  tituloMotor: 't', motivoMotor: 'm', datosUsados: { nombre: 'RLS', diasSinVenir }, riesgo: 'PERDIDA',
  confianza: { nivel: 'ALTA', evidencia: [], autonomiaMaxima: 2 }, accion: { tipo: 'ENVIAR_EMAIL', plantilla: 'REACTIVACION' },
  socioId, tiempoEstimadoMin: 1, expiraEnDias: 7, urgencia: 1, esfuerzo: 0.1, score: 1, prioridad: 'ALTA',
} as unknown as CandidataPriorizada);

/** Lo que hace el análisis al guardar: una recomendación nueva o el refresco de la viva. */
const proponer = (studioId: string, ses: string, c: CandidataPriorizada) => db.dbUpsertRecomendacion(db.construirRecomendacion(c, {
  id: `rec-${crypto.randomUUID()}`, studioId, decisionSessionId: ses, algorithmVersion: 'test',
  nivelAutonomia: confianza.resolverNivelAutonomiaPorTipo(c.tipo, c.confianza),
  expiraEn: new Date(Date.now() + 7 * DIA).toISOString(), creadoEn: new Date().toISOString(),
}));

/** Lo que Autopilot mandaría solo ahora mismo, con todo en AUTO. Mismo orden que «seleccionar-autonomas». */
async function seleccionar(studioId: string) {
  const config = { ...autonomia.AUTONOMIA_CONFIG_DEFAULT, activa: true, maxDiario: 50, modos: { ...autonomia.MODOS_DEFAULT, RIESGO: 'AUTO' as const, OFERTAS: 'AUTO' as const } };
  const pendientes = await db.dbListPendientes(studioId);
  const salidas = await db.dbUltimaEjecucionPorClave(studioId, pendientes.filter(r => 'diasSinVenir' in r.datosUsados).map(r => r.dedupeKey));
  return autonomia.seleccionarAutonomas(pendientes.filter(r => !autonomia.yaEscritaEnEstaAusencia(r, salidas, new Date())), config, 0);
}

async function conEstudios(n: number, f: (...e: StudioFixture[]) => Promise<void>) {
  const estudios: StudioFixture[] = [];
  try {
    for (let i = 0; i < n; i++) estudios.push(await crearStudioConPropietaria(admin));
    await f(...estudios);
  } finally { await limpiarFixtures(admin, estudios); }
}

test('la consulta: cuenta lo que salió o pudo salir, la última vez, sin otro estudio y en más de un lote', () => conEstudios(2, async (a, b) => {
  const [sa, sb] = [await decisionSession(a.studioId), await decisionSession(b.studioId)];
  const k = (s: string) => `RETENCION:ENVIAR_REACTIVACION:${s}`;
  const [h3, h5, h40] = [hace(3), hace(5), hace(40)];
  await resuelta(a.studioId, sa, k('dos-veces'), 'EJECUTADA', h40);
  await resuelta(a.studioId, sa, k('dos-veces'), 'EJECUTADA', h5);
  await resuelta(a.studioId, sa, k('interrumpida'), 'FALLIDA', h5, { detalle: 'x', interrumpida: true });
  await resuelta(a.studioId, sa, k('incierta'), 'FALLIDA', h5, { detalle: 'x', incierto: true });
  await resuelta(a.studioId, sa, k('salio-y-luego-incierta'), 'EJECUTADA', h40);
  await resuelta(a.studioId, sa, k('salio-y-luego-incierta'), 'FALLIDA', h3, { detalle: 'x', incierto: true });
  // Estas NO salieron.
  await resuelta(a.studioId, sa, k('sin-email'), 'FALLIDA', h5, { detalle: 'sin email' });
  await resuelta(a.studioId, sa, k('fallida-sin-detalle'), 'FALLIDA', h5);
  await resuelta(a.studioId, sa, k('incierto-falso'), 'FALLIDA', h5, { detalle: 'x', incierto: false });
  await resuelta(a.studioId, sa, k('rechazada'), 'RECHAZADA', h5);
  await resuelta(a.studioId, sa, k('caducada'), 'EXPIRADA', h5);
  await resuelta(a.studioId, sa, k('sin-fecha'), 'EJECUTADA', null);
  await resuelta(b.studioId, sb, k('de-otro-estudio'), 'EJECUTADA', h5);

  const esperado = new Map([['dos-veces', h5], ['interrumpida', h5], ['incierta', h5], ['salio-y-luego-incierta', h3]].map(([c, t]) => [k(c), Date.parse(t)]));
  const pedidas = ['dos-veces', 'interrumpida', 'incierta', 'salio-y-luego-incierta', 'sin-email', 'fallida-sin-detalle', 'incierto-falso', 'rechazada', 'caducada', 'sin-fecha', 'de-otro-estudio', 'nunca'].map(k);
  const enMs = (m: Map<string, string>) => new Map([...m].map(([c, t]) => [c, Date.parse(t)]));
  assert.deepEqual(enMs(await db.dbUltimaEjecucionPorClave(a.studioId, pedidas)), esperado);
  assert.deepEqual([...(await db.dbUltimaEjecucionPorClave(b.studioId, pedidas)).keys()], [k('de-otro-estudio')]);
  assert.equal((await db.dbUltimaEjecucionPorClave(a.studioId, [])).size, 0);

  // 250 claves reales de clienta: cinco lotes, y la URL cabe.
  const muchas = Array.from({ length: 250 }, () => k(`socio-${crypto.randomUUID()}`));
  for (const c of [muchas[0], muchas[49], muchas[50], muchas[249]]) await resuelta(a.studioId, sa, c, 'EJECUTADA', h5);
  assert.deepEqual([...(await db.dbUltimaEjecucionPorClave(a.studioId, muchas)).keys()].sort(), [muchas[0], muchas[49], muchas[50], muchas[249]].sort());
}));

test('a la vez y con reintento: se aprueba una sola, y tras una interrupción no sale otra por la misma ausencia', () => conEstudios(1, async a => {
  const ses = await decisionSession(a.studioId);
  const ana = await crearSocia(admin, a.studioId);
  const vivas = () => sql<{ id: string; estado: string }[]>`select id, estado from public.recomendaciones where studio_id = ${a.studioId} and estado in ('PENDIENTE','APROBADA')`;
  const ocho = <T>(f: () => Promise<T>) => Promise.all(Array.from({ length: 8 }, f));

  // Ocho análisis guardan lo mismo a la vez: queda una.
  await ocho(() => proponer(a.studioId, ses, candidata(ana, 40)));
  assert.equal((await vivas()).length, 1);
  const [{ id }] = await vivas();

  // Los ocho la eligen; la base de datos aprueba una vez, y volver a analizar en medio no abre otra.
  assert.deepEqual((await ocho(() => seleccionar(a.studioId))).map(s => s.map(r => r.id)), Array(8).fill([id]));
  const [aprobaciones] = await Promise.all([
    ocho(() => db.dbAprobarAutonoma(id, a.studioId, 50, 7)),
    ocho(() => proponer(a.studioId, ses, candidata(ana, 40))),
  ]);
  assert.equal(aprobaciones.filter(r => r.ok).length, 1);
  assert.deepEqual((await vivas()).map(v => ({ ...v })), [{ id, estado: 'APROBADA' }]);
  assert.deepEqual(await seleccionar(a.studioId), []);

  // Se interrumpe sin saber si el correo salió; hace 8 días. Hoy vuelve a proponerse.
  const cierre = await db.dbTransicionarRecomendacion(id, a.studioId, 'APROBADA', 'FALLIDA', { resueltoEn: hace(8), resultado: { detalle: 'x', interrumpida: true } });
  assert.ok(cierre.ok);
  const otra = await proponer(a.studioId, ses, candidata(ana, 48));
  assert.ok(otra && otra !== id);
  // El límite de 7 días entre mensajes ya no la para: solo lo hace saber que ya se le escribió.
  let rpc = '';
  await sql.begin(async t => {
    [{ r: rpc }] = await t<{ r: string }[]>`select public.aprobar_recomendacion_autonoma(${otra}, ${a.studioId}, 50, 7) as r`;
    throw new Error('deshacer');
  }).catch(e => { if ((e as Error).message !== 'deshacer') throw e; });
  assert.equal(rpc, 'APROBADA');
  assert.deepEqual(await seleccionar(a.studioId), [], 'misma ausencia: no se le escribe otra vez');
  assert.equal((await db.dbListPendientes(a.studioId)).length, 1, 'la propietaria la sigue viendo');

  // Volvió y se ha vuelto a ausentar hace 5 días (la refresca el análisis): esa sí.
  await proponer(a.studioId, ses, candidata(ana, 5));
  assert.deepEqual((await seleccionar(a.studioId)).map(r => r.id), [otra]);
}));

test('importar y reimportar un historial: ni envíos ni avisos por lo importado, y lo de Tentare una sola vez', () => conEstudios(1, async a => {
  const q = a.studioId;
  const [tipo, plan] = [`tc-${crypto.randomUUID()}`, `pl-${crypto.randomUUID()}`];
  await sql`insert into public.tipos_clase (id, studio_id, nombre) values (${tipo}, ${q}, 'Mat ficticio')`;
  await sql`insert into public.planes_tarifa (id, studio_id, nombre, tipo, precio, activo) values (${plan}, ${q}, 'Cuota ficticia', 'MENSUAL', 50, true)`;
  const [nativa, importada] = [await crearSocia(admin, q), await crearSocia(admin, q)];
  for (const s of [nativa, importada]) {
    // Con antigüedad: el motor no propone nada a quien lleva menos de 30 días de alta.
    await sql`update public.socios set fecha_alta = now() - interval '1 year' where id = ${s}`;
    await sql`insert into public.suscripciones (id, studio_id, socio_id, plan_id, estado, fecha_inicio, fecha_fin)
      values (${`sus-${crypto.randomUUID()}`}, ${q}, ${s}, ${plan}, 'ACTIVA', public.hoy_estudio() - 150, public.hoy_estudio() + 10)`;
  }
  /** Clase a mediodía de Madrid hace `dias` (negativo = futura); si `socioId`, apuntada desde Tentare la víspera. */
  const clase = async (dias: number, socioId?: string) => {
    const id = `ses-${crypto.randomUUID()}`;
    const [{ fecha }] = await sql<{ fecha: string }[]>`insert into public.sesiones (id, studio_id, tipo_clase_id, inicio, fin, aforo_maximo, cancelada)
      select ${id}, ${q}, ${tipo}, i, i + interval '50 minutes', 10, false
        from (select ((now() at time zone 'Europe/Madrid')::date - ${dias}::int + time '12:00') at time zone 'Europe/Madrid' as i) x
      returning to_char(inicio at time zone 'Europe/Madrid', 'YYYY-MM-DD') as fecha`;
    if (socioId) {
      await sql`insert into public.reservas (id, studio_id, sesion_id, socio_id, estado, creado_en)
        select ${`res-${crypto.randomUUID()}`}, ${q}, ${id}, ${socioId}, 'ASISTIDA', inicio - interval '1 day' from public.sesiones where id = ${id}`;
    }
    return fecha;
  };
  const fechas: string[] = [];
  for (const d of [50, 53, 57, 60, 64, 67, 71, 74]) fechas.push(await clase(d, nativa));

  const token = (await a.comoPropietaria.auth.getSession()).data.session!.access_token;
  // El mismo archivo trae a las dos: las visitas de la nativa ya están en Tentare.
  const filas = [nativa, importada].flatMap(s => fechas.map(fecha => ({ email: `${s}@rls-test.invalid`, clase: 'Mat ficticio', fecha, horaInicio: '12:00', estado: 'ASISTIDA' })));
  const importar = async (rows: typeof filas) => {
    const r = await importador.POST(new NextRequest('http://localhost/api/reservas/import', {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ rows }),
    }));
    return { status: r.status, cuerpo: await r.json() as { importadas?: number; duplicadas?: number } };
  };
  const reservas = () => sql<{ id: string; creado_en: Date }[]>`select id, creado_en from public.reservas where studio_id = ${q} order by id`;
  const analizar = async () => {
    const ses = await decisionSession(q);
    const now = new Date();
    for (const c of especialista.retencion.detectar(await snapshot.construirSnapshot(q, now), new Map(), now)) {
      await proponer(q, ses, { ...c, score: 1, prioridad: 'ALTA' } as CandidataPriorizada);
    }
  };
  const avisos = () => sql<{ rol: string; usuario: string; socio: string | null; recurso: string }[]>`
    select recipient_role as rol, recipient_user_id as usuario, recipient_socio_id as socio, resource_id as recurso from public.notification where studio_id = ${q} order by created_at`;

  // La propietaria tiene TODOS los canales encendidos: aun así, solo la campana.
  await sql`insert into public.notification_preference (id, studio_id, user_id, category, inapp, push, email, whatsapp, sms)
    values (${`pref-${crypto.randomUUID()}`}, ${q}, ${a.authUserId}, 'clases', true, true, true, true, true)`;

  const primera = await importar(filas);
  assert.deepEqual([primera.status, primera.cuerpo.importadas, primera.cuerpo.duplicadas], [200, 8, 8]);

  // Se recomiendan las dos; sola saldría únicamente la de quien se ausentó estando en Tentare.
  await analizar();
  assert.deepEqual((await db.dbListPendientes(q)).map(r => r.socioId).sort(), [nativa, importada].sort());
  const elegidas = await seleccionar(q);
  assert.deepEqual(elegidas.map(r => r.socioId), [nativa]);
  assert.ok((await db.dbAprobarAutonoma(elegidas[0].id, q, 50, 7)).ok);
  assert.ok((await db.dbTransicionarRecomendacion(elegidas[0].id, q, 'APROBADA', 'EJECUTADA', { resueltoEn: hace(35), resultado: { detalle: 'x' } })).ok);

  const deLaNativa = { rol: 'PROPIETARIO', usuario: a.authUserId, socio: null, recurso: nativa };
  const barrer = async () => { await campana.inactivas(admin, q); return (await avisos()).map(x => ({ ...x })); };
  assert.deepEqual(await barrer(), [deLaNativa]);

  // Reimportar el mismo archivo no toca nada, y con una clase antigua más tampoco se abre nada.
  const antes = await reservas();
  assert.deepEqual(await importar(filas).then(r => [r.status, r.cuerpo.duplicadas]), [400, 16]);
  assert.deepEqual([...await reservas()], [...antes]);
  const vieja = await clase(80);
  const segunda = await importar([...filas, ...[nativa, importada].map(s => ({ email: `${s}@rls-test.invalid`, clase: 'Mat ficticio', fecha: vieja, horaInicio: '12:00', estado: 'ASISTIDA' }))]);
  assert.deepEqual([segunda.status, segunda.cuerpo.importadas, segunda.cuerpo.duplicadas], [200, 2, 16]);
  await analizar();
  assert.equal((await db.dbListPendientes(q)).length, 2, 'vuelve a proponerse a la propietaria');
  assert.deepEqual(await seleccionar(q), [], 'ya se le escribió por esta ausencia');
  await Promise.all([barrer(), barrer(), barrer()]);
  assert.deepEqual(await barrer(), [deLaNativa]);

  // Otro mes, misma ausencia: no se repite. Vuelve, y 35 días después de esa visita hay uno nuevo.
  const ahora = Date.now();
  mock.timers.enable({ apis: ['Date'], now: ahora + 35 * DIA });
  assert.deepEqual(await barrer(), [deLaNativa]);
  mock.timers.reset();
  await clase(-10, nativa);
  await sql`update public.reservas set creado_en = now() where studio_id = ${q} and creado_en > now()`;
  mock.timers.enable({ apis: ['Date'], now: ahora + 45 * DIA });
  assert.deepEqual(await barrer(), [deLaNativa, deLaNativa]);
  mock.timers.reset();

  const canales = await sql<{ channel: string }[]>`select distinct channel from public.notification_delivery where studio_id = ${q}`;
  assert.deepEqual(canales.map(c => c.channel), ['INAPP']);
}));
