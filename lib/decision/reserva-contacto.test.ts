// El WhatsApp de «Enviarle el mensaje» sale como mucho UNA vez por recomendación, aunque el paso muera, caduque o se
// reintente (lib/decision/reserva-contacto.ts). El almacén en memoria replica el UPDATE condicionado de la versión de
// Supabase (la prueba contra Postgres de verdad está en supabase/tests/decision-contacto-reserva.test.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { aprobadaAntesDelCorte, CORTE_RESERVA_CONTACTO, contactarWhatsAppUnaVez, type AlmacenContacto, type ContactoWhatsApp, type EstadoContacto } from './reserva-contacto.ts';

function almacen(opts: { falla?: 'reservar' | 'marcar' } = {}) {
  let fila: ContactoWhatsApp | null = null;
  const a: AlmacenContacto = {
    async reservar(token) {
      if (opts.falla === 'reservar') throw new Error('BD caída');
      await Promise.resolve(); // cede el turno: simula la ida y vuelta a la base de datos
      if (fila) return fila;
      fila = { canal: 'WHATSAPP', estado: 'RESERVADO', token, en: 'ahora' };
      return null;
    },
    async marcar(token, estado: EstadoContacto) {
      if (opts.falla === 'marcar') throw new Error('BD caída');
      if (!fila || fila.token !== token) return false;
      fila = { ...fila, estado };
      return true;
    },
  };
  return { a, fila: () => fila };
}
const meta = (r: Parameters<typeof contactarWhatsAppUnaVez>[0]['enviar']) => { let n = 0; return { enviar: async () => { n++; return r(); }, llamadas: () => n }; };

test('20 intentos simultáneos: Meta se llama UNA vez', async () => {
  const { a } = almacen(); const m = meta(async () => ({ ok: true }));
  const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => contactarWhatsAppUnaVez({ almacen: a, token: `t${i}`, enviar: m.enviar })));
  assert.equal(m.llamadas(), 1);
  assert.equal(rs.filter(r => r === 'ENVIADO').length, 1);
  assert.ok(rs.filter(r => r !== 'ENVIADO').every(r => r === 'INCIERTO'));
});

test('Meta acepta y el reintento del paso no vuelve a enviar: devuelve ENVIADO', async () => {
  const { a, fila } = almacen(); const m = meta(async () => ({ ok: true }));
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'a', enviar: m.enviar }), 'ENVIADO');
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'b', enviar: m.enviar }), 'ENVIADO');
  assert.equal(m.llamadas(), 1);
  assert.equal(fila()?.estado, 'ENVIADO');
});

test('caída del proceso tras aceptar Meta y antes de anotar: el reintento NO reenvía', async () => {
  const { a } = almacen();
  const m = meta(async () => { throw new Error('el proceso muere aquí'); });
  // primer intento: la reserva se toma y el envío "muere" (excepción) sin anotar ENVIADO
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'a', enviar: m.enviar }), 'INCIERTO');
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'b', enviar: m.enviar }), 'INCIERTO');
  assert.equal(m.llamadas(), 1);
});

test('el paso muere sin ni siquiera devolver el control (reserva RESERVADO huérfana): el reintento no envía', async () => {
  const { a } = almacen();
  await a.reservar('muerto'); // quien reservó desaparece
  const m = meta(async () => ({ ok: true }));
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'b', enviar: m.enviar }), 'INCIERTO');
  assert.equal(m.llamadas(), 0);
});

test('timeout / 5xx / sin clase → INCIERTO, sin reenviar ni cambiar de canal; el reintento tampoco', async () => {
  for (const r of [{ ok: false as const, clase: 'INCIERTO' as const }, { ok: false as const }]) {
    const { a } = almacen(); const m = meta(async () => r);
    assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'a', enviar: m.enviar }), 'INCIERTO');
    assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'b', enviar: m.enviar }), 'INCIERTO');
    assert.equal(m.llamadas(), 1);
  }
});

test('rechazo claro de Meta → RECHAZADO (se puede seguir por email); el reintento no vuelve a llamar a Meta', async () => {
  for (const clase of ['DEFINITIVO', 'RECUPERABLE'] as const) {
    const { a } = almacen(); const m = meta(async () => ({ ok: false, clase }));
    assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'a', enviar: m.enviar }), 'RECHAZADO');
    assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'b', enviar: m.enviar }), 'RECHAZADO');
    assert.equal(m.llamadas(), 1);
  }
});

test('si la base de datos falla al reservar, lanza ANTES de enviar (el paso se reintenta sin riesgo)', async () => {
  const { a } = almacen({ falla: 'reservar' }); const m = meta(async () => ({ ok: true }));
  await assert.rejects(contactarWhatsAppUnaVez({ almacen: a, token: 'a', enviar: m.enviar }), /BD caída/);
  assert.equal(m.llamadas(), 0);
});

test('si falla anotar tras aceptar Meta: devuelve ENVIADO, avisa, y un reintento NO reenvía (queda RESERVADO → INCIERTO)', async () => {
  const { a } = almacen({ falla: 'marcar' }); const m = meta(async () => ({ ok: true }));
  const avisos: string[] = [];
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'a', enviar: m.enviar, avisarFalloAnotar: e => avisos.push(e) }), 'ENVIADO');
  assert.deepEqual(avisos, ['ENVIADO']);
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'b', enviar: m.enviar }), 'INCIERTO');
  assert.equal(m.llamadas(), 1);
});

test('aprobada antes del corte y sin marca: no se envía (pudo salir con el código anterior) y queda INCIERTO; los reintentos tampoco', async () => {
  const { a, fila } = almacen(); const m = meta(async () => ({ ok: true }));
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'a', enviar: m.enviar, sinMarcaEsIncierto: true }), 'INCIERTO');
  assert.equal(await contactarWhatsAppUnaVez({ almacen: a, token: 'b', enviar: m.enviar }), 'INCIERTO');
  assert.equal(m.llamadas(), 0);
  assert.equal(fila()?.estado, 'INCIERTO');
});

test('aprobadaAntesDelCorte: antes → sí; después → no; sin fecha legible → sí (prudente)', () => {
  assert.equal(aprobadaAntesDelCorte('2026-12-20T22:29:59.000Z'), true);
  assert.equal(aprobadaAntesDelCorte('2026-12-20T22:30:01.000Z'), false);
  assert.equal(aprobadaAntesDelCorte(null), true);
  assert.equal(aprobadaAntesDelCorte('no es fecha'), true);
  assert.equal(aprobadaAntesDelCorte('2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z'), true);
  assert.ok(!Number.isNaN(Date.parse(CORTE_RESERVA_CONTACTO)));
});

test('un WhatsApp incierto queda marcado al cerrar y la migración lo cuenta para la frecuencia del piloto', async () => {
  const { readFileSync } = await import('node:fs');
  const dec = readFileSync(new URL('../inngest/decision.ts', import.meta.url), 'utf8');
  assert.match(dec, /e\.codigo === 'CONTACTO_WHATSAPP_INCIERTO' \? \{ incierto: true as const \}/);
  assert.match(dec, /resultado\.incierto \? \{ incierto: true as const \}/);
  const mig = readFileSync(new URL('../../supabase/migrations/20261220230000_autopilot_cuenta_whatsapp_incierto.sql', import.meta.url), 'utf8');
  assert.match(mig, /resultado->>'interrumpida' = 'true' or resultado->>'incierto' = 'true'/);
  assert.match(mig, /revoke all on function public\.aprobar_recomendacion_autonoma\(text, text, integer, integer\) from public, anon, authenticated;/);
  assert.match(mig, /grant execute on function public\.aprobar_recomendacion_autonoma\(text, text, integer, integer\) to service_role;/);
  assert.doesNotMatch(mig, /\bdrop\b|\bdelete\b|\btruncate\b/i, 'solo redefine la función: nada destructivo');
});
