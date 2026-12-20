// Reserva del WhatsApp de «Enviarle el mensaje» contra Postgres de verdad (lib/decision/reserva-contacto.ts).
// Lo que NO puede probar el almacén en memoria: que el UPDATE condicionado (estado APROBADA y resultado NULL) es
// atómico con N conexiones reales, que el filtro por token de `resultado->contacto->>token` funciona en PostgREST
// y que una reserva no cruza de estudio. Solo datos ficticios en la BD local desechable de CI; no envía nada.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearStudioConPropietaria, limpiarFixtures, sqlLocal } from '../../lib/db/rls-test-helpers.ts';
import { almacenContactoSupabase, contactarWhatsAppUnaVez, type ClienteContacto } from '../../lib/decision/reserva-contacto.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
after(async () => { await sql.end(); });
const db = admin as unknown as ClienteContacto;

async function montar(estado = 'APROBADA') {
  const f = await crearStudioConPropietaria(admin);
  const ses = `ds-${crypto.randomUUID()}`;
  await sql`insert into public.decision_sessions (id, studio_id, disparado_por, algorithm_version) values (${ses}, ${f.studioId}, 'CRON', 'test')`;
  const id = `rec-${crypto.randomUUID()}`;
  await sql`
    insert into public.recomendaciones
      (id, studio_id, decision_session_id, algorithm_version, especialista, tipo, dedupe_key, titulo, motivo,
       confianza, prioridad, accion, estado, expira_en)
    values
      (${id}, ${f.studioId}, ${ses}, 'test', 'RETENCION', 'RECUPERAR_SOCIA', ${id}, 't', 'm',
       ${sql.json({ nivel: 'ALTA', evidencia: [], autonomiaMaxima: 2 })}, 'ALTA',
       ${sql.json({ tipo: 'CONTACTO_MANUAL', canal: 'WHATSAPP' })}, ${estado}, now() + interval '7 days')`;
  const fila = async () => (await sql<{ resultado: { contacto?: { estado: string; token: string } } | null }[]>`select resultado from public.recomendaciones where id = ${id}`)[0].resultado;
  return { f, id, fila, almacen: () => almacenContactoSupabase(db, id, f.studioId) };
}

test('20 intentos simultáneos con conexiones reales: Meta (simulado) se llama una sola vez', async () => {
  const m = await montar();
  try {
    let llamadas = 0;
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => contactarWhatsAppUnaVez({
      almacen: m.almacen(), token: `t${i}`, enviar: async () => { llamadas++; return { ok: true as const }; },
    })));
    assert.equal(llamadas, 1);
    // Quien reservó devuelve ENVIADO; el resto, INCIERTO (si leyó la fila antes de anotar) o ENVIADO (si ya estaba
    // anotada): lo que importa es que ninguno vuelve a llamar a Meta y ninguno devuelve RECHAZADO.
    assert.ok(rs.every(r => r === 'ENVIADO' || r === 'INCIERTO'));
    assert.ok(rs.includes('ENVIADO'));
    assert.equal((await m.fila())?.contacto?.estado, 'ENVIADO');
  } finally { await limpiarFixtures(admin, [m.f]); }
});

test('caída tras aceptar Meta: queda RESERVADO y el reintento no envía; con timeout queda INCIERTO', async () => {
  const m = await montar();
  try {
    assert.equal(await m.almacen().reservar('muerto'), null); // el proceso murió justo aquí
    let llamadas = 0;
    const enviar = async () => { llamadas++; return { ok: true as const }; };
    assert.equal(await contactarWhatsAppUnaVez({ almacen: m.almacen(), token: 'b', enviar }), 'INCIERTO');
    assert.equal(llamadas, 0);
    assert.equal((await m.fila())?.contacto?.estado, 'RESERVADO');
  } finally { await limpiarFixtures(admin, [m.f]); }
  const t = await montar();
  try {
    let llamadas = 0;
    const enviar = async () => { llamadas++; return { ok: false as const, clase: 'INCIERTO' as const }; };
    assert.equal(await contactarWhatsAppUnaVez({ almacen: t.almacen(), token: 'a', enviar }), 'INCIERTO');
    assert.equal(await contactarWhatsAppUnaVez({ almacen: t.almacen(), token: 'b', enviar }), 'INCIERTO');
    assert.equal(llamadas, 1);
    assert.equal((await t.fila())?.contacto?.estado, 'INCIERTO');
  } finally { await limpiarFixtures(admin, [t.f]); }
});

test('solo quien tiene el token anota; otro estudio no puede reservar ni anotar; una no APROBADA no se envía', async () => {
  const m = await montar();
  const otro = await crearStudioConPropietaria(admin);
  const cerrada = await montar('EJECUTADA');
  try {
    assert.equal(await m.almacen().reservar('yo'), null);
    assert.equal(await m.almacen().marcar('otro-token', 'ENVIADO'), false);
    assert.equal((await m.fila())?.contacto?.estado, 'RESERVADO');
    assert.equal(await m.almacen().marcar('yo', 'ENVIADO'), true);
    // El mismo id desde el estudio equivocado no reserva nada: lo trata como no reservable (INCIERTO, sin enviar).
    const ajeno = almacenContactoSupabase(db, m.id, otro.studioId);
    assert.notEqual(await ajeno.reservar('intruso'), null);
    assert.equal(await ajeno.marcar('yo', 'FALLIDO'), false);
    assert.equal((await m.fila())?.contacto?.estado, 'ENVIADO');
    // Una recomendación que ya no está APROBADA no se contacta.
    assert.notEqual(await cerrada.almacen().reservar('x'), null);
    assert.equal(await cerrada.fila(), null);
  } finally { await limpiarFixtures(admin, [m.f, otro, cerrada.f]); }
});
