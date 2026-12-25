// Control de acceso con QR (F2b de Tentare Manager): permisos por sede y doble lectura, desde sus ENTRADAS REALES
// (los manejadores de app/api/** llamados en proceso con una petición HTTP y una sesión de verdad), contra el
// Supabase LOCAL del job `calidad-rls`. Datos ficticios: dos estudios inventados, sin red hacia Kisi, PostHog ni
// ningún proveedor (ninguno está configurado en local).
//
// Las tres superficies que escanean y por dónde entran:
//   · Panel (Pase de clase) y Manager de propietaria/gerencia/recepción → /api/acceso/{escanear,decidir,puerta}.
//   · App de la instructora y Manager de instructora                    → /api/portal/instructora/escanear.
//   · Manager, además: /api/gestion/sesion (enseña «Escanear» o no) y /api/gestion/lista («Deshacer asistencia»).
//
// Lo que se demuestra:
//   1. Ninguna de las tres entradas lee, marca, decide ni abre nada de otra sede (y quien no es del equipo, nada).
//      La instructora, además, solo ve el nombre corto: ni foto, ni el motivo de dinero, ni aprobar, ni la puerta.
//   2. Dos lecturas del mismo QR —seguidas, a la vez, o desde dos superficies a la vez— dejan UNA asistencia,
//      un único check-in (la hora no se reescribe), los créditos de asistencia una sola vez, una sola marca en
//      el historial y ningún falso «no se ha podido registrar». Deshacer y volver a escanear, igual.
// No sustituye la prueba con cámara real en el iPad/iPhone del estudio.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import {
  clienteAdminLocal, crearInstructora, crearSesion, crearSocia, crearStudioConPropietaria, limpiarFixtures,
  type InstructoraFixture, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

// La app lee estas variables; apuntan al Supabase LOCAL (nunca a producción).
process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
const CREDITOS_POR_ASISTIR = 5;

let escanear: typeof import('../../app/api/acceso/escanear/route.ts');
let decidir: typeof import('../../app/api/acceso/decidir/route.ts');
let puerta: typeof import('../../app/api/acceso/puerta/route.ts');
let instructoraEscanear: typeof import('../../app/api/portal/instructora/escanear/route.ts');
let gestionSesion: typeof import('../../app/api/gestion/sesion/route.ts');
let gestionLista: typeof import('../../app/api/gestion/lista/route.ts');
let marcadoresDelPanel: typeof import('../../lib/acceso/marcadores-panel.ts').marcadoresDelPanel;
let abrirPuertaTrasEscaneo: typeof import('../../lib/acceso/escanear-servidor.ts').abrirPuertaTrasEscaneo;

// Sede A: propietaria, recepción y dos instructoras. Sede B: propietaria e instructora.
let A: StudioFixture;
let B: StudioFixture;
let slugA: string;
let slugB: string;
let recepcionA: InstructoraFixture;
let instructoraA: InstructoraFixture;
let otraInstructoraA: InstructoraFixture;
let instructoraB: InstructoraFixture;
const tk: Record<'propA' | 'recA' | 'insA' | 'propB' | 'insB', string> = { propA: '', recA: '', insA: '', propB: '', insB: '' };
let claseA: string;       // de instructoraA, ahora
let claseOtraA: string;   // de otraInstructoraA, ahora, misma sede
let claseB: string;       // de instructoraB, ahora

interface Alumna { socioId: string; qr: string; reservaId: string }

async function alumnaConReserva(
  studioId: string, sesionId: string, opts: { activa?: boolean; conFoto?: boolean; estado?: string } = {},
): Promise<Alumna> {
  const socioId = await crearSocia(admin, studioId); // «RLS Test»
  if (opts.activa === false) {
    const { error } = await admin.from('socios').update({ activo: false }).eq('id', socioId);
    assert.equal(error, null, error?.message);
  }
  if (opts.conFoto) {
    // Como en producción: el objeto vive en el bucket privado con el id de la socia como ruta.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const { error: eSubida } = await admin.storage.from('avatars-privadas').upload(socioId, new Blob([png], { type: 'image/png' }), { contentType: 'image/png', upsert: true });
    assert.equal(eSubida, null, eSubida?.message);
    const { error } = await admin.from('socios').update({ foto_url: socioId }).eq('id', socioId);
    assert.equal(error, null, error?.message);
  }
  // El QR por fuera (`TNT1-` + 22) y, guardado, solo su hash: como `socios_qr_acceso` en producción.
  const qr = `TNT1-${randomBytes(16).toString('base64url')}`;
  const { error: eQr } = await admin.from('socios_qr_acceso').insert({
    id: `qra-${randomUUID()}`, studio_id: studioId, socio_id: socioId, token_hash: createHash('sha256').update(qr).digest('hex'),
  });
  assert.equal(eQr, null, eQr?.message);
  const reservaId = `res-qr-${randomUUID()}`;
  const { error: eRes } = await admin.from('reservas').insert({ id: reservaId, studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado: opts.estado ?? 'CONFIRMADA' });
  assert.equal(eRes, null, eRes?.message);
  return { socioId, qr, reservaId };
}

const tokenDe = async (c: StudioFixture['comoPropietaria']) => (await c.auth.getSession()).data.session!.access_token;

const req = (url: string, token: string | null, json?: unknown) => new NextRequest(`http://localhost${url}`, {
  method: json === undefined ? 'GET' : 'POST',
  headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
  body: json === undefined ? undefined : JSON.stringify(json),
});

type Escaneo = {
  escaneoId: number | null; veredicto: string; motivo: string; alumna: { nombre: string; foto: string | null } | null;
  clase: { id: string } | null; reservaId: string | null; asistenciaMarcada: boolean; errorAsistencia: string | null;
  acciones: string[]; avisos: string[]; porMarcar?: boolean; error?: string;
};
async function cuerpo(r: Response): Promise<Escaneo> { return await r.json() as Escaneo; }

/** Panel y Manager de equipo: la misma ruta, con el token de quien escanea. */
const escanearEquipo = (token: string | null, lectura: string, sesionId: string | null) =>
  escanear.POST(req('/api/acceso/escanear', token, { lectura, sesionId }));
/** App de la instructora y Manager de instructora: la misma ruta, con su slug y SU clase. */
const escanearInstructora = (token: string, slug: string, sesionId: string | null, lectura: string) =>
  instructoraEscanear.POST(req('/api/portal/instructora/escanear', token, { slug, sesionId, accion: 'escanear', lectura }));

async function reserva(id: string) {
  const { data } = await admin.from('reservas').select('estado, check_in_en').eq('id', id).single();
  return data as { estado: string; check_in_en: string | null };
}
/** Lo que deja una asistencia además del estado: el premio (único por reserva) y el saldo de la alumna. */
async function premios(studioId: string, a: Alumna) {
  const [{ count }, { data: saldo }] = await Promise.all([
    admin.from('reward_actions').select('id', { count: 'exact', head: true })
      .eq('studio_id', studioId).eq('trigger', 'ASISTENCIA_CLASE').eq('ref_id', a.reservaId),
    admin.from('member_credits').select('saldo, total_ganado').eq('socio_id', a.socioId).maybeSingle(),
  ]);
  return { acciones: count ?? 0, saldo: (saldo as { saldo: number } | null)?.saldo ?? 0, ganado: (saldo as { total_ganado: number } | null)?.total_ganado ?? 0 };
}
async function escaneosDe(studioId: string, filtro: { reservaId?: string; ids?: number[] } = {}) {
  let q = admin.from('accesos_escaneos').select('id, studio_id, socio_id, reserva_id, motivo, asistencia_marcada, decision_de').eq('studio_id', studioId);
  if (filtro.reservaId) q = q.eq('reserva_id', filtro.reservaId);
  if (filtro.ids) q = q.in('id', filtro.ids);
  const { data, error } = await q;
  assert.equal(error, null, error?.message);
  return (data ?? []) as { id: number; studio_id: string; socio_id: string | null; reserva_id: string | null; motivo: string; asistencia_marcada: boolean; decision_de: number | null }[];
}

before(async () => {
  ({ marcadoresDelPanel } = await import('../../lib/acceso/marcadores-panel.ts'));
  ({ abrirPuertaTrasEscaneo } = await import('../../lib/acceso/escanear-servidor.ts'));
  [escanear, decidir, puerta, instructoraEscanear, gestionSesion, gestionLista] = await Promise.all([
    import('../../app/api/acceso/escanear/route.ts'),
    import('../../app/api/acceso/decidir/route.ts'),
    import('../../app/api/acceso/puerta/route.ts'),
    import('../../app/api/portal/instructora/escanear/route.ts'),
    import('../../app/api/gestion/sesion/route.ts'),
    import('../../app/api/gestion/lista/route.ts'),
  ]);
  A = await crearStudioConPropietaria(admin);
  B = await crearStudioConPropietaria(admin);
  slugA = `qr-sede-a-${randomUUID().slice(0, 8)}`;
  slugB = `qr-sede-b-${randomUUID().slice(0, 8)}`;
  for (const [id, slug] of [[A.studioId, slugA], [B.studioId, slugB]] as const) {
    // Control de acceso con QR encendido y se pasa lista por QR: lo que viene por defecto, explícito.
    const { error } = await admin.from('studios').update({ slug, control_acceso_qr: true, requiere_checkin_qr: true }).eq('id', id);
    assert.equal(error, null, error?.message);
  }
  recepcionA = await crearInstructora(admin, A.studioId, 'RECEPCION');
  instructoraA = await crearInstructora(admin, A.studioId);
  otraInstructoraA = await crearInstructora(admin, A.studioId);
  instructoraB = await crearInstructora(admin, B.studioId);
  claseA = await crearSesion(admin, A.studioId, { instructorId: instructoraA.instructorId });
  claseOtraA = await crearSesion(admin, A.studioId, { instructorId: otraInstructoraA.instructorId });
  claseB = await crearSesion(admin, B.studioId, { instructorId: instructoraB.instructorId });
  // Créditos por asistir en la sede A: así «no duplica» también se mide en dinero de gamificación.
  const { error: eRegla } = await admin.from('reward_rules').insert({
    id: `rr-qr-${randomUUID()}`, studio_id: A.studioId, trigger: 'ASISTENCIA_CLASE', nombre: 'Asistir a clase', creditos: CREDITOS_POR_ASISTIR, activa: true,
  });
  assert.equal(eRegla, null, eRegla?.message);
  [tk.propA, tk.recA, tk.insA, tk.propB, tk.insB] = await Promise.all([
    tokenDe(A.comoPropietaria), tokenDe(recepcionA.comoInstructora), tokenDe(instructoraA.comoInstructora),
    tokenDe(B.comoPropietaria), tokenDe(instructoraB.comoInstructora),
  ]);
});

after(async () => {
  await limpiarFixtures(admin, [A, B].filter(Boolean));
  for (const i of [recepcionA, instructoraA, otraInstructoraA, instructoraB]) {
    if (i) await admin.auth.admin.deleteUser(i.authUserId).catch(() => {});
  }
});

// ── 1. Permisos por sede ─────────────────────────────────────────────────────

test('panel / Manager de equipo: un QR de otra sede no da nombre ni marca, y queda solo en el registro de quien escanea', async () => {
  const deB = await alumnaConReserva(B.studioId, claseB);
  const escaneosBAntes = (await escaneosDe(B.studioId)).length;

  const r = await escanearEquipo(tk.recA, deB.qr, null);
  assert.equal(r.status, 200);
  const e = await cuerpo(r);
  assert.equal(e.veredicto, 'DENEGADO');
  assert.equal(e.motivo, 'QR_OTRO_ESTUDIO');
  assert.equal(e.alumna, null, 'ni el nombre de una alumna de otra sede');
  assert.equal(e.asistenciaMarcada, false);
  assert.deepEqual(e.acciones, []);
  assert.deepEqual(await reserva(deB.reservaId), { estado: 'CONFIRMADA', check_in_en: null });

  assert.ok(e.escaneoId, 'el intento queda registrado');
  const [fila] = await escaneosDe(A.studioId, { ids: [e.escaneoId!] });
  assert.equal(fila?.socio_id, null, 'el registro de A no guarda la socia de B');
  assert.equal(fila?.reserva_id, null);
  assert.equal((await escaneosDe(B.studioId)).length, escaneosBAntes, 'nada se escribe en el registro de B');
});

test('panel / Manager de equipo: no se fija una clase de otra sede, ni se ve en «clases de ahora»; sin sesión o sin rol, nada', async () => {
  const deA = await alumnaConReserva(A.studioId, claseA);
  const r = await escanearEquipo(tk.recA, deA.qr, claseB);
  assert.equal(r.status, 404, 'una clase de otra sede responde como una que no existe');
  assert.deepEqual(await reserva(deA.reservaId), { estado: 'CONFIRMADA', check_in_en: null });

  const g = await escanear.GET(req('/api/acceso/escanear', tk.recA));
  assert.equal(g.status, 200);
  const ids = ((await g.json()) as { clases: { id: string }[] }).clases.map(c => c.id);
  assert.ok(ids.includes(claseA) && ids.includes(claseOtraA), 'recepción ve las clases de ahora de SU sede');
  assert.ok(!ids.includes(claseB), 'y ninguna de otra');

  assert.equal((await escanearEquipo(null, deA.qr, null)).status, 401);
  assert.equal((await escanearEquipo('no-es-un-token', deA.qr, null)).status, 401);
  assert.equal((await escanearEquipo(tk.insA, deA.qr, claseA)).status, 403, 'la instructora no entra por la puerta del equipo');
  assert.deepEqual(await reserva(deA.reservaId), { estado: 'CONFIRMADA', check_in_en: null });
});

test('panel / Manager de equipo: un 🟠 de otra sede no se decide ni abre la puerta; en su sede, sí se decide', async () => {
  const inactivaB = await alumnaConReserva(B.studioId, claseB, { activa: false });
  const rB = await cuerpo(await escanearEquipo(tk.propB, inactivaB.qr, claseB));
  assert.equal(rB.veredicto, 'REVISAR');
  assert.equal(rB.motivo, 'CLIENTA_DESACTIVADA');
  assert.ok(rB.acciones.includes('DEJAR_PASAR'));
  const n = rB.escaneoId!;

  const d = await decidir.POST(req('/api/acceso/decidir', tk.recA, { escaneoId: n, decision: 'DEJAR_PASAR' }));
  assert.equal(d.status, 404);
  assert.equal(((await d.json()) as { error: string }).error, 'No encontramos ese escaneo.');
  assert.equal((await puerta.POST(req('/api/acceso/puerta', tk.recA, { escaneoId: n }))).status, 404);
  assert.equal((await decidir.POST(req('/api/acceso/decidir', tk.insA, { escaneoId: n, decision: 'DEJAR_PASAR' }))).status, 403);
  assert.deepEqual(await reserva(inactivaB.reservaId), { estado: 'CONFIRMADA', check_in_en: null });
  const { data: decisiones } = await admin.from('accesos_escaneos').select('id').eq('decision_de', n);
  assert.deepEqual(decisiones, [], 'ninguna decisión colgada del escaneo de B');

  // Control positivo: el 404 de arriba es por la sede, no por un escaneo mal montado.
  const propia = await decidir.POST(req('/api/acceso/decidir', tk.propB, { escaneoId: n, decision: 'DEJAR_PASAR' }));
  assert.equal(propia.status, 200);
  const dp = (await propia.json()) as { veredicto: string; asistenciaMarcada: boolean };
  assert.equal(dp.veredicto, 'PERMITIDO');
  assert.equal(dp.asistenciaMarcada, true);
  assert.equal((await reserva(inactivaB.reservaId)).estado, 'ASISTIDA');
  // Y el doble toque de la decisión no decide dos veces.
  assert.equal((await decidir.POST(req('/api/acceso/decidir', tk.propB, { escaneoId: n, decision: 'DEJAR_PASAR' }))).status, 409);
});

test('instructora (app y Manager): solo SU clase de SU sede; un QR de otra sede, sin nombre; y con su QR, marca', async () => {
  const deA = await alumnaConReserva(A.studioId, claseA);
  const enOtra = await alumnaConReserva(A.studioId, claseOtraA);
  const deB = await alumnaConReserva(B.studioId, claseB);

  assert.equal((await escanearInstructora(tk.insA, slugA, claseOtraA, enOtra.qr)).status, 404, 'la clase de otra instructora de la sede');
  assert.equal((await escanearInstructora(tk.insA, slugA, claseB, deA.qr)).status, 404, 'una clase de otra sede');
  assert.equal((await escanearInstructora(tk.insB, slugA, claseA, deA.qr)).status, 401, 'una instructora de otra sede con el slug de A');
  assert.equal((await escanearInstructora(tk.insA, slugB, claseB, deB.qr)).status, 401, 'y la de A con el slug de B');
  assert.equal((await escanearInstructora(tk.insA, slugA, null, deA.qr)).status, 400, 'su ruta exige la clase');
  assert.equal((await escanearInstructora(tk.recA, slugA, claseA, deA.qr)).status, 401, 'recepción no entra por la puerta de la instructora');

  const ajena = await cuerpo(await escanearInstructora(tk.insA, slugA, claseA, deB.qr));
  assert.equal(ajena.motivo, 'QR_OTRO_ESTUDIO');
  assert.equal(ajena.alumna, null);
  for (const a of [enOtra, deB]) assert.deepEqual(await reserva(a.reservaId), { estado: 'CONFIRMADA', check_in_en: null });

  // Decidir un escaneo de otra sede tampoco.
  const rB = await cuerpo(await escanearEquipo(tk.propB, (await alumnaConReserva(B.studioId, claseB, { activa: false })).qr, claseB));
  const d = await instructoraEscanear.POST(req('/api/portal/instructora/escanear', tk.insA, { slug: slugA, sesionId: claseA, accion: 'decidir', escaneoId: rB.escaneoId, decision: 'DEJAR_PASAR' }));
  assert.equal(d.status, 404);

  // Control positivo + doble lectura en su superficie.
  const r1 = await cuerpo(await escanearInstructora(tk.insA, slugA, claseA, deA.qr));
  assert.equal(r1.veredicto, 'PERMITIDO');
  assert.equal(r1.motivo, 'RESERVA_CONFIRMADA');
  assert.equal(r1.asistenciaMarcada, true);
  assert.equal(r1.alumna?.foto, null, 'la instructora no recibe fotos de socias');
  const primera = await reserva(deA.reservaId);
  assert.equal(primera.estado, 'ASISTIDA');
  const r2 = await cuerpo(await escanearInstructora(tk.insA, slugA, claseA, deA.qr));
  assert.equal(r2.motivo, 'YA_ENTRO');
  assert.equal(r2.asistenciaMarcada, false);
  assert.deepEqual(await reserva(deA.reservaId), primera, 'la segunda lectura no reescribe el check-in');
  assert.deepEqual(await premios(A.studioId, deA), { acciones: 1, saldo: CREDITOS_POR_ASISTIR, ganado: CREDITOS_POR_ASISTIR });
});

test('lo que ve cada quien: el equipo, foto y nombre completo; la instructora, nombre corto, sin foto, sin dinero, sin aprobar ni puerta', async () => {
  // Foto real en el bucket privado: el control positivo del equipo es lo que da sentido al `null` de la instructora.
  const conFoto = await alumnaConReserva(A.studioId, claseA, { conFoto: true });
  const eq = await cuerpo(await escanearEquipo(tk.recA, conFoto.qr, claseA));
  assert.equal(eq.alumna?.nombre, 'RLS Test');
  assert.equal(typeof eq.alumna?.foto, 'string', 'recepción ve la foto (URL firmada) para comparar la cara');
  const ins = await cuerpo(await escanearInstructora(tk.insA, slugA, claseA, conFoto.qr));
  assert.equal(ins.alumna?.nombre, 'RLS T.', 'la instructora, el nombre de su lista');
  assert.equal(ins.alumna?.foto, null, 'y nunca la foto');

  // Un estado de la ficha: el equipo sabe cuál; la instructora, solo que hay que revisarlo.
  const desactivada = await alumnaConReserva(A.studioId, claseA, { activa: false });
  const eqD = await cuerpo(await escanearEquipo(tk.recA, desactivada.qr, claseA));
  assert.equal(eqD.motivo, 'CLIENTA_DESACTIVADA');
  assert.deepEqual(eqD.avisos, ['CLIENTA_DESACTIVADA']);
  const insD = await cuerpo(await escanearInstructora(tk.insA, slugA, claseA, desactivada.qr));
  assert.equal(insD.veredicto, 'REVISAR');
  assert.equal(insD.motivo, 'ESTADO_A_REVISAR', 'mismo camino que el impago: la instructora no sabe cuál');
  assert.deepEqual(insD.avisos, []);
  assert.deepEqual(insD.acciones, ['DEJAR_PASAR', 'NO_PERMITIR']);

  // Pendiente de aprobación en una clase que aún no ha empezado: el equipo puede aprobar; la instructora, no.
  // Empieza a los 55 min: después de que acabe `claseA` (50 min, misma instructora; la base no deja que se
  // solapen) y dentro de la hora previa en la que el QR ya vale.
  const pronto = new Date(Date.now() + 55 * 60_000);
  const clasePronto = `sesion-qr-${randomUUID()}`;
  const { error: eSes } = await admin.from('sesiones').insert({
    id: clasePronto, studio_id: A.studioId, instructor_id: instructoraA.instructorId,
    inicio: pronto.toISOString(), fin: new Date(pronto.getTime() + 50 * 60_000).toISOString(),
  });
  assert.equal(eSes, null, eSes?.message);
  const pendiente = await alumnaConReserva(A.studioId, clasePronto, { estado: 'PENDIENTE_APROBACION' });
  const eqP = await cuerpo(await escanearEquipo(tk.propA, pendiente.qr, clasePronto));
  assert.equal(eqP.motivo, 'PENDIENTE_APROBACION');
  assert.deepEqual(eqP.acciones, ['APROBAR', 'NO_PERMITIR']);
  const insP = await cuerpo(await escanearInstructora(tk.insA, slugA, clasePronto, pendiente.qr));
  assert.equal(insP.motivo, 'PENDIENTE_APROBACION');
  assert.deepEqual(insP.acciones, ['NO_PERMITIR']);
  const aprobar = await instructoraEscanear.POST(req('/api/portal/instructora/escanear', tk.insA, {
    slug: slugA, sesionId: clasePronto, accion: 'decidir', escaneoId: insP.escaneoId, decision: 'APROBAR',
  }));
  assert.equal(aprobar.status, 400, 'su ruta no acepta APROBAR');
  assert.equal((await reserva(pendiente.reservaId)).estado, 'PENDIENTE_APROBACION');

  // La puerta del estudio: tampoco desde la instructora, ni con un 🟢 reciente de su propia sede.
  const verde = await cuerpo(await escanearEquipo(tk.recA, (await alumnaConReserva(A.studioId, claseA)).qr, claseA));
  assert.equal(verde.veredicto, 'PERMITIDO');
  assert.equal((await puerta.POST(req('/api/acceso/puerta', tk.insA, { escaneoId: verde.escaneoId }))).status, 403);
});

test('Manager: la sesión es la de su sede, «Deshacer asistencia» no toca otra sede, y con el QR apagado no escanea nadie', async () => {
  const s = await gestionSesion.GET(req('/api/gestion/sesion', tk.recA));
  assert.equal(s.status, 200);
  const ses = (await s.json()) as { rol: string; studioId: string; slug: string; qrAcceso: boolean };
  assert.deepEqual({ rol: ses.rol, studioId: ses.studioId, slug: ses.slug, qrAcceso: ses.qrAcceso }, { rol: 'RECEPCION', studioId: A.studioId, slug: slugA, qrAcceso: true });
  const si = (await (await gestionSesion.GET(req('/api/gestion/sesion', tk.insA))).json()) as { rol: string; studioId: string };
  assert.deepEqual({ rol: si.rol, studioId: si.studioId }, { rol: 'INSTRUCTOR', studioId: A.studioId });

  // «Deshacer» de Manager (equipo) sobre una asistencia de otra sede: 404, y la de B sigue ASISTIDA.
  const deB = await alumnaConReserva(B.studioId, claseB);
  assert.equal((await escanearEquipo(tk.propB, deB.qr, claseB)).status, 200);
  const marcadaB = await reserva(deB.reservaId);
  assert.equal(marcadaB.estado, 'ASISTIDA');
  for (const accion of ['deshacer', 'asistio', 'no-vino'] as const) {
    const l = await gestionLista.POST(req('/api/gestion/lista', tk.recA, { sesionId: claseB, reservaId: deB.reservaId, accion }));
    assert.equal(l.status, 404, `${accion} en una clase de otra sede`);
  }
  assert.equal((await gestionLista.POST(req('/api/gestion/lista', tk.recA, { sesionId: claseA, reservaId: deB.reservaId, accion: 'deshacer' }))).status, 404,
    'ni colando la reserva de B en una clase de A');
  assert.equal((await gestionLista.POST(req('/api/gestion/lista', tk.insA, { sesionId: claseA, reservaId: deB.reservaId, accion: 'deshacer' }))).status, 403,
    'la instructora deshace por su lista, no por la del equipo');
  assert.deepEqual(await reserva(deB.reservaId), marcadaB);

  // Control de acceso apagado en A: Manager no ofrece «Escanear» y ninguna puerta escanea en A. B sigue igual.
  const deA = await alumnaConReserva(A.studioId, claseA);
  await admin.from('studios').update({ control_acceso_qr: false }).eq('id', A.studioId);
  try {
    assert.equal(((await (await gestionSesion.GET(req('/api/gestion/sesion', tk.recA))).json()) as { qrAcceso: boolean }).qrAcceso, false);
    assert.equal((await escanearEquipo(tk.recA, deA.qr, null)).status, 403);
    assert.equal((await escanearEquipo(tk.propA, deA.qr, claseA)).status, 403);
    assert.equal((await escanearInstructora(tk.insA, slugA, claseA, deA.qr)).status, 403);
    assert.deepEqual(await reserva(deA.reservaId), { estado: 'CONFIRMADA', check_in_en: null });
    assert.equal(((await (await gestionSesion.GET(req('/api/gestion/sesion', tk.propB))).json()) as { qrAcceso: boolean }).qrAcceso, true);
  } finally {
    await admin.from('studios').update({ control_acceso_qr: true }).eq('id', A.studioId);
  }
});

// ── 2. Dos lecturas del mismo QR ─────────────────────────────────────────────

test('dos lecturas seguidas (Llegadas sin clase fija, luego desde la clase, luego la instructora): una asistencia, un check-in, un premio', async () => {
  const a = await alumnaConReserva(A.studioId, claseA);
  const r1 = await cuerpo(await escanearEquipo(tk.recA, a.qr, null));
  assert.equal(r1.veredicto, 'PERMITIDO');
  assert.equal(r1.motivo, 'RESERVA_CONFIRMADA');
  assert.equal(r1.reservaId, a.reservaId);
  assert.equal(r1.clase?.id, claseA, 'sin clase fija, la encuentra por su reserva');
  assert.equal(r1.asistenciaMarcada, true);
  const tras1 = await reserva(a.reservaId);
  assert.equal(tras1.estado, 'ASISTIDA');
  assert.ok(tras1.check_in_en);

  const r2 = await cuerpo(await escanearEquipo(tk.propA, a.qr, claseA));
  const r3 = await cuerpo(await escanearInstructora(tk.insA, slugA, claseA, a.qr));
  for (const r of [r2, r3]) {
    assert.equal(r.veredicto, 'PERMITIDO');
    assert.equal(r.motivo, 'YA_ENTRO');
    assert.equal(r.asistenciaMarcada, false);
  }
  assert.deepEqual(await reserva(a.reservaId), tras1, 'la hora de entrada es la de la primera lectura');
  assert.deepEqual(await premios(A.studioId, a), { acciones: 1, saldo: CREDITOS_POR_ASISTIR, ganado: CREDITOS_POR_ASISTIR });
  const filas = await escaneosDe(A.studioId, { reservaId: a.reservaId });
  assert.equal(filas.length, 3, 'las tres lecturas quedan en el historial');
  assert.equal(filas.filter(f => f.asistencia_marcada).length, 1, 'y solo una marcó');
});

// A la vez, las lecturas pueden ver la reserva aún CONFIRMADA. Lo que garantiza que no se duplica es el check-in
// de siempre (`checkinPublico`): compare-and-set sobre CONFIRMADA y premio único por reserva. La que llega tarde
// cuenta como «ya registrada» (`yaEstaba`): ni falso error ni segunda marca en el historial.
async function sinDuplicar(a: Alumna, es: Escaneo[]) {
  assert.ok(es.every(e => e.veredicto === 'PERMITIDO'), 'todas dejan pasar');
  assert.ok(es.every(e => e.errorAsistencia === null), 'ninguna dice que no se pudo registrar');
  assert.ok(es.some(e => e.asistenciaMarcada), 'al menos una la registra');
  const tras = await reserva(a.reservaId);
  assert.equal(tras.estado, 'ASISTIDA');
  assert.ok(tras.check_in_en);
  assert.deepEqual(await premios(A.studioId, a), { acciones: 1, saldo: CREDITOS_POR_ASISTIR, ganado: CREDITOS_POR_ASISTIR }, 'un solo premio');
  assert.equal((await escaneosDe(A.studioId, { reservaId: a.reservaId })).filter(f => f.asistencia_marcada).length, 1,
    'el historial apunta UNA lectura que marcó');
  // Y una lectura después ya no cambia nada.
  const otra = await cuerpo(await escanearEquipo(tk.recA, a.qr, claseA));
  assert.equal(otra.motivo, 'YA_ENTRO');
  assert.deepEqual(await reserva(a.reservaId), tras, 'la hora de entrada es la de la primera');
}

test('dos lecturas A LA VEZ desde el mismo sitio: una asistencia, un check-in y un premio', async () => {
  const a = await alumnaConReserva(A.studioId, claseA);
  const rs = await Promise.all([escanearEquipo(tk.recA, a.qr, claseA), escanearEquipo(tk.recA, a.qr, null)]);
  for (const [i, r] of rs.entries()) assert.equal(r.status, 200, `lectura ${i + 1}`);
  await sinDuplicar(a, await Promise.all(rs.map(cuerpo)));
});

test('lecturas A LA VEZ desde recepción, propietaria (Manager) y la instructora: una asistencia y un premio', async () => {
  const a = await alumnaConReserva(A.studioId, claseA);
  const rs = await Promise.all([
    escanearEquipo(tk.recA, a.qr, null),
    escanearEquipo(tk.propA, a.qr, claseA),
    escanearInstructora(tk.insA, slugA, claseA, a.qr),
  ]);
  for (const [i, r] of rs.entries()) assert.equal(r.status, 200, `superficie ${i + 1}`);
  await sinDuplicar(a, await Promise.all(rs.map(cuerpo)));
});

test('la carrera, forzada: seis check-ins a la vez sobre la misma reserva escriben UNA vez y ninguno falla', async () => {
  // Sin la ruta delante, para que las seis lleguen a la vez al compare-and-set.
  const a = await alumnaConReserva(A.studioId, claseA);
  const m = marcadoresDelPanel(A.studioId);
  const rs = await Promise.all(Array.from({ length: 6 }, () => m.marcar(a.reservaId)));
  assert.ok(rs.every(r => r.ok), `ningún falso error: ${JSON.stringify(rs)}`);
  assert.equal(rs.filter(r => r.ok && !r.yaEstaba).length, 1, 'exactamente una escribe');
  assert.equal((await reserva(a.reservaId)).estado, 'ASISTIDA');
  assert.deepEqual(await premios(A.studioId, a), { acciones: 1, saldo: CREDITOS_POR_ASISTIR, ganado: CREDITOS_POR_ASISTIR });
});

test('deshacer desde Manager y volver a escanear: avisa y no marca; marcada desde la lista, el premio vuelve UNA vez', async () => {
  const a = await alumnaConReserva(A.studioId, claseA);
  const r1 = await cuerpo(await escanearEquipo(tk.recA, a.qr, null));
  assert.equal(r1.asistenciaMarcada, true);
  assert.deepEqual(await premios(A.studioId, a), { acciones: 1, saldo: CREDITOS_POR_ASISTIR, ganado: CREDITOS_POR_ASISTIR });

  // Lo que hace «Deshacer asistencia» en el escáner de Manager (equipo): la lista de la clase.
  const d = await gestionLista.POST(req('/api/gestion/lista', tk.recA, { sesionId: claseA, reservaId: a.reservaId, accion: 'deshacer' }));
  assert.equal(d.status, 200);
  const { data: tras } = await admin.from('reservas').select('estado, asistencia_correccion').eq('id', a.reservaId).single();
  assert.deepEqual(tras, { estado: 'CONFIRMADA', asistencia_correccion: 'ASISTENCIA_QUITADA' }, 'corrección de persona (Fase 0)');
  assert.deepEqual(await premios(A.studioId, a), { acciones: 0, saldo: 0, ganado: 0 }, 'los créditos de esa asistencia se retiran');
  // Un doble toque en «Deshacer» es idempotente: no cambia nada ni retira dos veces.
  const d2 = await gestionLista.POST(req('/api/gestion/lista', tk.recA, { sesionId: claseA, reservaId: a.reservaId, accion: 'deshacer' }));
  assert.equal(d2.status, 200);
  assert.equal(((await d2.json()) as { cambio: boolean }).cambio, false);
  assert.deepEqual(await premios(A.studioId, a), { acciones: 0, saldo: 0, ganado: 0 });

  // Releer el mismo QR no deshace esa corrección: avisa y no marca.
  const r2 = await cuerpo(await escanearEquipo(tk.recA, a.qr, claseA));
  assert.equal(r2.motivo, 'YA_ENTRO');
  assert.equal(r2.asistenciaMarcada, false);
  assert.equal(r2.porMarcar, true, 'se ofrece «Marcar asistencia»');
  const { data: sigue } = await admin.from('reservas').select('estado, asistencia_correccion').eq('id', a.reservaId).single();
  assert.deepEqual(sigue, { estado: 'CONFIRMADA', asistencia_correccion: 'ASISTENCIA_QUITADA' }, 'la corrección se respeta');
  assert.deepEqual(await premios(A.studioId, a), { acciones: 0, saldo: 0, ganado: 0 });

  // Si de verdad está, quien escanea lo confirma (va por la lista): dos confirmaciones a la vez escriben una vez,
  // queda apuntado quién, el premio vuelve una vez y ni repetirlo ni releer añade nada.
  const marcarEnLista = async () => {
    const r = await gestionLista.POST(req('/api/gestion/lista', tk.recA, { sesionId: claseA, reservaId: a.reservaId, accion: 'asistio' }));
    assert.equal(r.status, 200);
    return ((await r.json()) as { cambio: boolean }).cambio;
  };
  assert.deepEqual((await Promise.all([marcarEnLista(), marcarEnLista()])).sort(), [false, true]);
  assert.deepEqual(await premios(A.studioId, a), { acciones: 1, saldo: CREDITOS_POR_ASISTIR, ganado: CREDITOS_POR_ASISTIR });
  assert.equal(await marcarEnLista(), false);
  const { data: libro } = await admin.from('auditoria_estudio').select('actor_uid, actor_rol, contexto')
    .eq('studio_id', A.studioId).eq('fila_id', a.reservaId);
  const repuestas = (libro ?? []).filter(f => (f.contexto as { accion?: string } | null)?.accion === 'ASISTENCIA_REPUESTA');
  assert.equal(repuestas.length, 1, 'quién la volvió a marcar, una sola vez');
  assert.ok(repuestas[0].actor_uid);
  assert.equal(repuestas[0].actor_rol, 'RECEPCION');
  // Marcar y abrir son botones aparte: quien la ha repuesto sigue pudiendo abrir desde esa tarjeta.
  const { data: leida } = await admin.from('accesos_escaneos').select('actor_uid').eq('id', r2.escaneoId!).single();
  const quien = { uid: leida!.actor_uid as string, rol: 'RECEPCION', studioId: A.studioId, origen: 'PANEL' as const, puedeAprobar: true };
  const conPuerta = { ...marcadoresDelPanel(A.studioId), tienePuerta: async () => true, abrirPuerta: async () => 'abierta' as const };
  const abrir = (uid: string) => abrirPuertaTrasEscaneo(
    admin as unknown as Parameters<typeof abrirPuertaTrasEscaneo>[0], { ...quien, uid }, conPuerta, { escaneoId: r2.escaneoId! });
  assert.deepEqual(await abrir(quien.uid), { puerta: 'abierta' });
  const otraPersona = await abrir(randomUUID());
  assert.equal('status' in otraPersona && otraPersona.status, 409);
  const r3 = await cuerpo(await escanearEquipo(tk.recA, a.qr, claseA));
  assert.equal(r3.motivo, 'YA_ENTRO');
  assert.equal((await reserva(a.reservaId)).estado, 'ASISTIDA');
  assert.deepEqual(await premios(A.studioId, a), { acciones: 1, saldo: CREDITOS_POR_ASISTIR, ganado: CREDITOS_POR_ASISTIR });
});

test('asistencia puesta a mano y quitada: ni el primer escaneo ni la escritura automática la reponen', async () => {
  const a = await alumnaConReserva(A.studioId, claseA);
  const lista = async (accion: string) => assert.equal((await gestionLista.POST(req('/api/gestion/lista', tk.recA, { sesionId: claseA, reservaId: a.reservaId, accion }))).status, 200);
  await lista('asistio');
  await lista('deshacer');

  const r = await cuerpo(await escanearEquipo(tk.recA, a.qr, claseA));
  assert.equal(r.motivo, 'RESERVA_CONFIRMADA');
  assert.equal(r.porMarcar, true);
  assert.equal(r.asistenciaMarcada, false);

  // Por si la quitan entre la lectura y la escritura: la marca automática no la pisa; la de una persona sí.
  const m = marcadoresDelPanel(A.studioId);
  assert.equal((await m.marcar(a.reservaId, true)).ok, false);
  assert.equal((await reserva(a.reservaId)).estado, 'CONFIRMADA');
  assert.deepEqual(await premios(A.studioId, a), { acciones: 0, saldo: 0, ganado: 0 });
  assert.equal((await m.marcar(a.reservaId)).ok, true);
  assert.equal((await reserva(a.reservaId)).estado, 'ASISTIDA');
  assert.deepEqual(await premios(A.studioId, a), { acciones: 1, saldo: CREDITOS_POR_ASISTIR, ganado: CREDITOS_POR_ASISTIR });
});
