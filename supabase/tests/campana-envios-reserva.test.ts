// Reserva atómica del envío de campañas (migración 20261220192943), contra Postgres de verdad. Lo que NO puede probar
// el almacén en memoria de lib/marketing/campana-reserva-envio.test.ts:
//
//  · N conexiones reservando a la vez la MISMA destinataria: exactamente UNA recibe RESERVADO;
//  · caducidad real de la reserva (reservado_en en el pasado): pasa a INCIERTO y no se reenvía, también en WhatsApp;
//  · barrido `recuperar_envios_campana_bloqueados` y conciliación con el webhook de Meta (una coincidencia, varias, ninguna);
//  · compatibilidad con filas anteriores a la migración (ENVIADO y FALLIDO sin clase);
//  · permisos: anon y authenticated no pueden ejecutar ninguna de las funciones.
//
// Solo datos ficticios en la BD local desechable de CI. No envía nada ni toca producción.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { anotarEnviosCampana } from '../../lib/marketing/campana-envios.ts';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = postgres(process.env.SUPABASE_LOCAL_DB_URL as string, { max: 8 });
after(async () => { await sql.end(); });

const sufijo = `${process.pid}-${Date.now()}`;
let n = 0;
const id = (p: string) => `${p}-res1-${sufijo}-${++n}`;

async function montar(telefonos: string[] = ['600000001']) {
  const f = await crearStudioConPropietaria(admin);
  const campana = id('camp');
  await sql`insert into public.campanas (id, studio_id, nombre, tipo, estado) values (${campana}, ${f.studioId}, 'Prueba', 'WHATSAPP', 'ENVIANDO')`;
  const socios: string[] = [];
  for (const tel of telefonos) {
    const s = id('socio');
    await sql`insert into public.socios (id, studio_id, nombre, apellidos, email, telefono) values (${s}, ${f.studioId}, 'Ficticia', 'Prueba', ${s + '@campana-test.invalid'}, ${tel})`;
    socios.push(s);
  }
  const reservar = async (socio: string, canal = 'WHATSAPP', token = id('tok'), max = 3, caduca = 10) =>
    (await sql`select public.reservar_envio_campana(${campana}, ${f.studioId}, ${socio}, ${canal}, ${token}, ${max}, ${caduca}) as r`)[0].r as string;
  const registrar = async (socio: string, token: string, estado: string, clase: string | null = null, prov: string | null = null) =>
    (await sql`select public.registrar_resultado_envio_campana(${campana}, ${socio}, ${token}, ${estado}, ${clase}, ${prov}, null) as r`)[0].r as boolean;
  const fila = async (socio: string) => (await sql`select * from public.campana_envios where campana_id = ${campana} and socio_id = ${socio}`)[0];
  const envejecer = (socio: string, minutos: number) =>
    sql`update public.campana_envios set reservado_en = now() - make_interval(mins => ${minutos}) where campana_id = ${campana} and socio_id = ${socio}`;
  return { f, campana, socios, reservar, registrar, fila, envejecer };
}

test('20 reservas simultáneas de la misma destinataria: exactamente una recibe RESERVADO', async () => {
  const m = await montar();
  try {
    const rs = await Promise.all(Array.from({ length: 20 }, () => m.reservar(m.socios[0])));
    assert.equal(rs.filter(r => r === 'RESERVADO').length, 1);
    assert.ok(rs.filter(r => r !== 'RESERVADO').every(r => r === 'EN_CURSO'));
    assert.equal((await m.fila(m.socios[0])).intentos, 1);
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('solo quien tiene el token anota el resultado; ENVIADO queda fijo y no se vuelve a reservar', async () => {
  const m = await montar();
  try {
    const token = id('tok');
    assert.equal(await m.reservar(m.socios[0], 'WHATSAPP', token), 'RESERVADO');
    assert.equal(await m.registrar(m.socios[0], 'otro-token', 'ENVIADO', null, 'wamid.1'), false);
    assert.equal(await m.registrar(m.socios[0], token, 'ENVIADO', null, 'wamid.1'), true);
    assert.equal(await m.reservar(m.socios[0]), 'YA_ENVIADO');
    const f = await m.fila(m.socios[0]);
    assert.equal(f.estado, 'ENVIADO');
    assert.equal(f.provider_id, 'wamid.1');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('caída tras reservar: dentro de 10 min EN_CURSO; después INCIERTO y NUNCA se reenvía (WhatsApp)', async () => {
  const m = await montar();
  try {
    assert.equal(await m.reservar(m.socios[0]), 'RESERVADO');
    assert.equal(await m.reservar(m.socios[0]), 'EN_CURSO');
    await m.envejecer(m.socios[0], 11);
    assert.equal(await m.reservar(m.socios[0]), 'INCIERTO');
    assert.equal((await m.fila(m.socios[0])).estado, 'INCIERTO');
    for (const min of [30, 600, 3000]) { await m.envejecer(m.socios[0], min); assert.equal(await m.reservar(m.socios[0]), 'INCIERTO'); }
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('el barrido pasa a INCIERTO las reservas viejas de la campaña y no toca las recientes ni las enviadas', async () => {
  const m = await montar(['600000001', '600000002', '600000003']);
  try {
    const [a, b, c] = m.socios;
    const tc = id('tok');
    await m.reservar(a); await m.reservar(b); await m.reservar(c, 'WHATSAPP', tc); await m.registrar(c, tc, 'ENVIADO', null, 'wamid.c');
    await m.envejecer(a, 15);
    const [{ r }] = await sql`select public.recuperar_envios_campana_bloqueados(${m.campana}, 10) as r`;
    assert.equal(r, 1);
    assert.equal((await m.fila(a)).estado, 'INCIERTO');
    assert.equal((await m.fila(b)).estado, 'RESERVADO');
    assert.equal((await m.fila(c)).estado, 'ENVIADO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('fallos: DEFINITIVO no se reintenta; RECUPERABLE hasta el tope y luego AGOTADO; INCIERTO de WhatsApp no se reenvía', async () => {
  const m = await montar(['600000001', '600000002', '600000003']);
  try {
    const [def, rec, inc] = m.socios;
    let t = id('tok');
    await m.reservar(def, 'WHATSAPP', t); await m.registrar(def, t, 'FALLIDO', 'DEFINITIVO');
    assert.equal(await m.reservar(def), 'DEFINITIVO');
    for (let i = 1; i <= 3; i++) {
      t = id('tok');
      assert.equal(await m.reservar(rec, 'WHATSAPP', t), 'RESERVADO', `intento ${i}`);
      await m.registrar(rec, t, 'FALLIDO', 'RECUPERABLE');
    }
    assert.equal(await m.reservar(rec), 'AGOTADO');
    assert.equal((await m.fila(rec)).intentos, 3);
    t = id('tok');
    await m.reservar(inc, 'WHATSAPP', t); await m.registrar(inc, t, 'INCIERTO', 'INCIERTO');
    assert.equal(await m.reservar(inc), 'INCIERTO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('un reenvío reinicia los intentos de los rechazos explícitos (RECUPERABLE) y no toca INCIERTO ni RESERVADO', async () => {
  const m = await montar(['600000001', '600000002', '600000003']);
  try {
    const [rec, inc, res] = m.socios;
    for (let i = 0; i < 3; i++) { const t = id('tok'); await m.reservar(rec, 'EMAIL', t); await m.registrar(rec, t, 'FALLIDO', 'RECUPERABLE'); }
    assert.equal(await m.reservar(rec, 'EMAIL'), 'AGOTADO');
    const ti = id('tok'); await m.reservar(inc, 'WHATSAPP', ti); await m.registrar(inc, ti, 'INCIERTO', 'INCIERTO');
    await m.reservar(res);
    const [{ r }] = await sql`select public.reiniciar_intentos_campana(${m.campana}) as r`;
    assert.equal(r, 1);
    assert.equal(await m.reservar(rec, 'EMAIL'), 'RESERVADO');
    assert.equal((await m.fila(inc)).intentos, 1);
    assert.equal(await m.reservar(inc), 'INCIERTO');
    assert.equal(await m.reservar(res), 'EN_CURSO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('un ENVIADO confirmado tarde gana a INCIERTO con el mismo token; lo contrario no', async () => {
  const m = await montar();
  try {
    const t = id('tok');
    await m.reservar(m.socios[0], 'WHATSAPP', t);
    await m.envejecer(m.socios[0], 11);
    assert.equal(await m.reservar(m.socios[0]), 'INCIERTO');
    assert.equal(await m.registrar(m.socios[0], t, 'FALLIDO', 'DEFINITIVO'), false, 'un fallo tardío no pisa el INCIERTO');
    assert.equal(await m.registrar(m.socios[0], t, 'ENVIADO', null, 'wamid.tarde'), true);
    assert.equal((await m.fila(m.socios[0])).estado, 'ENVIADO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('email: una reserva abandonada de más de 1 minuto se retoma (Resend deduplica) hasta el tope de intentos', async () => {
  const m = await montar();
  try {
    assert.equal(await m.reservar(m.socios[0], 'EMAIL'), 'RESERVADO');
    assert.equal(await m.reservar(m.socios[0], 'EMAIL'), 'EN_CURSO');
    await m.envejecer(m.socios[0], 2);
    assert.equal(await m.reservar(m.socios[0], 'EMAIL'), 'RESERVADO');
    assert.equal((await m.fila(m.socios[0])).intentos, 2);
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('las omitidas no pisan una fila con rastro de intento (RESERVADO, ENVIADO, INCIERTO) y sí actualizan OMITIDO', async () => {
  const m = await montar(['600000001', '600000002', '600000003']);
  try {
    const [a, b, c] = m.socios;
    const ta = id('tok');
    await m.reservar(a, 'WHATSAPP', ta); await m.registrar(a, ta, 'ENVIADO', null, 'wamid.a');
    await m.reservar(b);
    const filas = [a, b, c].map(s => ({ campana_id: m.campana, studio_id: m.f.studioId, socio_id: s, canal: 'WHATSAPP', detalle: 'Sin consentimiento de marketing vigente' }));
    const [{ r }] = await sql`select public.anotar_omitidas_campana(${sql.json(filas)}) as r`;
    assert.equal(r, 1, 'solo c es nueva');
    assert.equal((await m.fila(a)).estado, 'ENVIADO');
    assert.equal((await m.fila(b)).estado, 'RESERVADO');
    assert.equal((await m.fila(c)).estado, 'OMITIDO');
    assert.equal(await m.reservar(c), 'RESERVADO', 'una OMITIDO se puede reservar cuando el consentimiento vuelve');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('compatibilidad: filas anteriores (ENVIADO, FALLIDO sin clase) siguen siendo válidas', async () => {
  const m = await montar(['600000001', '600000002']);
  try {
    const [env, fal] = m.socios;
    await sql`insert into public.campana_envios (campana_id, studio_id, socio_id, canal, estado, provider_id)
              values (${m.campana}, ${m.f.studioId}, ${env}, 'WHATSAPP', 'ENVIADO', 'wamid.viejo')`;
    await sql`insert into public.campana_envios (campana_id, studio_id, socio_id, canal, estado, detalle)
              values (${m.campana}, ${m.f.studioId}, ${fal}, 'WHATSAPP', 'FALLIDO', 'timeout')`;
    assert.equal(await m.reservar(env), 'YA_ENVIADO');
    assert.equal(await m.reservar(fal), 'DEFINITIVO', 'un FALLIDO antiguo de WhatsApp no se reenvía: pudo salir');
    assert.equal((await m.fila(env)).intentos, 0);
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('compatibilidad con el código ANTERIOR: su upsert (ENVIADO/FALLIDO/OMITIDO, sin columnas nuevas) y su lectura de `estado` siguen funcionando sobre el esquema nuevo', async () => {
  const m = await montar(['600000001', '600000002', '600000003']);
  try {
    const [env, fal, omi] = m.socios;
    const base = { campanaId: m.campana, studioId: m.f.studioId, canal: 'WHATSAPP' as const };
    // Misma llamada que hacía el código anterior a esta migración.
    assert.deepEqual(await anotarEnviosCampana(admin, [
      { ...base, socioId: env, estado: 'ENVIADO', providerId: 'wamid.old' },
      { ...base, socioId: fal, estado: 'FALLIDO', detalle: 'timeout' },
      { ...base, socioId: omi, estado: 'OMITIDO', detalle: 'Sin consentimiento de marketing vigente' },
    ]), { ok: true });
    // Reintento del step del código anterior: actualiza la fila, no duplica ni viola ningún CHECK.
    assert.deepEqual(await anotarEnviosCampana(admin, [{ ...base, socioId: fal, estado: 'ENVIADO', providerId: 'wamid.old2' }]), { ok: true });
    // Lectura de rastro previo del código anterior (`select estado … maybeSingle`).
    const { data } = await admin.from('campana_envios').select('estado').eq('campana_id', m.campana).eq('socio_id', env).maybeSingle();
    assert.equal((data as { estado: string }).estado, 'ENVIADO');
    const f = await m.fila(fal);
    assert.equal(f.estado, 'ENVIADO');
    assert.equal(f.intentos, 0, 'defaults de las columnas nuevas');
    assert.equal(f.clase_fallo, null);
    // y el código nuevo respeta lo que escribió el anterior
    assert.equal(await m.reservar(env), 'YA_ENVIADO');
    assert.equal(await m.reservar(omi), 'RESERVADO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('conciliación por webhook: solo un `sent` de un INCIERTO con una única coincidencia; nunca toca RESERVADO ni usa delivered/read/failed de un wamid desconocido', async () => {
  const m = await montar(['+34 600 111 222', '600333444', '600555666']);
  try {
    const [a, b, c] = m.socios;
    await m.reservar(a); await m.reservar(b); await m.reservar(c);
    await m.envejecer(a, 12); await m.reservar(a); // a → INCIERTO
    await m.envejecer(c, 12); await m.reservar(c); // c → INCIERTO
    const ts = new Date().toISOString();
    const conciliar = async (dest: string, wamid: string, estado: string) =>
      (await sql`select public.conciliar_envio_campana_whatsapp(${m.f.studioId}, ${dest}, ${wamid}, ${estado}, ${ts}::timestamptz) as r`)[0].r as string;
    assert.equal(await conciliar('34600111222', 'wamid.A', 'read'), 'SIN_COINCIDENCIA', 'read de un wamid desconocido no concilia');
    assert.equal(await conciliar('34600111222', 'wamid.A', 'failed'), 'SIN_COINCIDENCIA', 'failed de un wamid desconocido no concilia');
    assert.equal((await m.fila(a)).estado, 'INCIERTO');
    assert.equal(await conciliar('34600333444', 'wamid.B', 'sent'), 'SIN_COINCIDENCIA', 'b está RESERVADO (en curso): no se toca');
    assert.equal((await m.fila(b)).estado, 'RESERVADO');
    assert.equal(await conciliar('34600111222', 'wamid.A', 'sent'), 'CONCILIADO');
    const fa = await m.fila(a);
    assert.equal(fa.estado, 'ENVIADO');
    assert.equal(fa.provider_id, 'wamid.A');
    assert.equal(await conciliar('34600111222', 'wamid.A', 'delivered'), 'ACTUALIZADO');
    assert.equal((await m.fila(a)).entrega, 'delivered');
    assert.equal(await conciliar('34699999999', 'wamid.X', 'sent'), 'SIN_COINCIDENCIA');
    assert.equal(await conciliar('', 'wamid.Y', 'sent'), 'SIN_COINCIDENCIA');
    assert.equal(await conciliar('34600555666', '', 'sent'), 'IGNORADO');
    // un aviso anterior a la reserva (de otro mensaje) no concilia
    const antes = new Date(Date.now() - 3600_000).toISOString();
    assert.equal((await sql`select public.conciliar_envio_campana_whatsapp(${m.f.studioId}, '34600555666', 'wamid.C', 'sent', ${antes}::timestamptz) as r`)[0].r, 'SIN_COINCIDENCIA');
    assert.equal((await m.fila(c)).estado, 'INCIERTO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('conciliación ambigua: dos inciertos al mismo número → no se concilia ninguno', async () => {
  const m = await montar(['600777888', '+34 600 777 888']);
  try {
    for (const s of m.socios) { await m.reservar(s); await m.envejecer(s, 12); await m.reservar(s); }
    const [{ r }] = await sql`select public.conciliar_envio_campana_whatsapp(${m.f.studioId}, '34600777888', 'wamid.Z', 'sent', now()) as r`;
    assert.equal(r, 'AMBIGUO');
    for (const s of m.socios) assert.equal((await m.fila(s)).estado, 'INCIERTO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('la conciliación no cruza estudios', async () => {
  const a = await montar(['600123123']);
  const b = await montar(['600123123']);
  try {
    await a.reservar(a.socios[0]); await a.envejecer(a.socios[0], 12); await a.reservar(a.socios[0]);
    const [{ r }] = await sql`select public.conciliar_envio_campana_whatsapp(${b.f.studioId}, '34600123123', 'wamid.Q', 'sent', now()) as r`;
    assert.equal(r, 'SIN_COINCIDENCIA');
    assert.equal((await a.fila(a.socios[0])).estado, 'INCIERTO');
  } finally { await limpiarFixtures(admin, [a.f, b.f]); }
});

test('aislamiento: reservar con una socia o campaña de otro estudio falla y no deja filas', async () => {
  const a = await montar(['600000001']);
  const b = await montar(['600000002']);
  try {
    await assert.rejects(sql`select public.reservar_envio_campana(${a.campana}, ${a.f.studioId}, ${b.socios[0]}, 'WHATSAPP', 'tok', 3, 10)`, /no pertenecen al estudio/);
    await assert.rejects(sql`select public.reservar_envio_campana(${b.campana}, ${a.f.studioId}, ${a.socios[0]}, 'WHATSAPP', 'tok', 3, 10)`, /no pertenecen al estudio/);
    assert.equal((await sql`select count(*)::int as n from public.campana_envios where campana_id in (${a.campana}, ${b.campana})`)[0].n, 0);
  } finally { await limpiarFixtures(admin, [a.f, b.f]); }
});

test('el resultado exige una clase coherente con el estado', async () => {
  const m = await montar();
  try {
    const t = id('tok');
    await m.reservar(m.socios[0], 'WHATSAPP', t);
    await assert.rejects(m.registrar(m.socios[0], t, 'FALLIDO', null), /incoherente/);
    await assert.rejects(m.registrar(m.socios[0], t, 'FALLIDO', 'INCIERTO'), /incoherente/);
    await assert.rejects(m.registrar(m.socios[0], t, 'INCIERTO', 'DEFINITIVO'), /incoherente/);
    assert.equal((await m.fila(m.socios[0])).estado, 'RESERVADO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('reservas concurrentes sobre FALLIDO/RECUPERABLE y OMITIDO: solo una recibe RESERVADO', async () => {
  const m = await montar(['600000001', '600000002']);
  try {
    const [rec, omi] = m.socios;
    const t = id('tok');
    await m.reservar(rec, 'WHATSAPP', t); await m.registrar(rec, t, 'FALLIDO', 'RECUPERABLE');
    await sql`select public.anotar_omitidas_campana(${sql.json([{ campana_id: m.campana, studio_id: m.f.studioId, socio_id: omi, canal: 'WHATSAPP', detalle: 'x' }, { campana_id: m.campana, studio_id: m.f.studioId, socio_id: omi, canal: 'WHATSAPP', detalle: 'duplicada en el mismo lote' }])})`;
    for (const s of [rec, omi]) {
      const rs = await Promise.all(Array.from({ length: 12 }, () => m.reservar(s)));
      assert.equal(rs.filter(r => r === 'RESERVADO').length, 1, s);
    }
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('permisos: anon y authenticated no pueden ejecutar ninguna función; service_role sí', async () => {
  const funciones = [
    'reservar_envio_campana(text, text, text, text, text, integer, integer)',
    'registrar_resultado_envio_campana(text, text, text, text, text, text, text)',
    'anotar_omitidas_campana(jsonb)',
    'recuperar_envios_campana_bloqueados(text, integer)',
    'conciliar_envio_campana_whatsapp(text, text, text, text, timestamptz)',
    'reiniciar_intentos_campana(text)',
  ];
  for (const f of funciones) {
    const [r] = await sql`select
      has_function_privilege('anon', ${f}, 'execute') as anon,
      has_function_privilege('authenticated', ${f}, 'execute') as auth,
      has_function_privilege('service_role', ${f}, 'execute') as servicio`;
    assert.deepEqual([r.anon, r.auth, r.servicio], [false, false, true], f);
  }
});
