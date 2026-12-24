import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cerrarCobrosAnterioresDeCuota, type SesionDeCuota, type SesionesStripe } from './cuota-un-solo-cobro.ts';
import { idsDe } from './entregar-plan-comprado.ts';

const AHORA = Date.parse('2026-12-24T10:00:30Z');
const haceS = (s: number) => Math.floor(AHORA / 1000) - s;
const META = { studioId: 'st', planId: 'cuota' };
const EMAIL = 'persona@example.com';

function sesion(id: string, o: Partial<SesionDeCuota> = {}): SesionDeCuota {
  return { id: `cs_test_${id.padEnd(20, '0')}`, created: haceS(600), customer_email: EMAIL, metadata: META, payment_status: 'unpaid', ...o };
}

function montar({ abiertas = [] as SesionDeCuota[], completas = [] as SesionDeCuota[], entregadas = [] as SesionDeCuota[], fallaExpirar = false, hayMas = false } = {}) {
  const caducadas: string[] = [];
  const stripe: SesionesStripe = {
    list: async (params) => ({ data: params.status === 'open' ? abiertas : completas, has_more: hayMas }),
    expire: async (id) => { if (fallaExpirar) throw new Error('This Session is not open'); caducadas.push(id); return {}; },
  };
  const recibos = new Set(entregadas.map((s) => idsDe(s.id).reciboId));
  const admin = {
    from: () => {
      let id = '';
      return {
        select() { return this; },
        eq(c: string, v: string) { if (c === 'id') id = v; return this; },
        maybeSingle: async () => ({ data: recibos.has(id) ? { id } : null, error: null }),
      };
    },
  } as never;
  const llamar = (p: Partial<{ socioId: string | null; emailVerificado: string | null }> = {}) =>
    cerrarCobrosAnterioresDeCuota(stripe, admin, { cuenta: 'acct', studioId: 'st', planId: 'cuota', socioId: null, emailVerificado: EMAIL, ahoraMs: AHORA, ...p });
  return { llamar, caducadas };
}

test('segunda pestaña: la sesión anterior de esa persona se caduca y solo queda una pagable', async () => {
  const vieja = sesion('vieja');
  const { llamar, caducadas } = montar({ abiertas: [vieja] });
  assert.equal(await llamar(), 'libre');
  assert.deepEqual(caducadas, [vieja.id]);
});

test('doble pulsación en el mismo minuto: no se toca, la devuelve la clave de idempotencia', async () => {
  const { llamar, caducadas } = montar({ abiertas: [sesion('ahora', { created: haceS(5) })] });
  assert.equal(await llamar(), 'libre');
  assert.deepEqual(caducadas, []);
});

test('no se toca el pago de otra persona, de otro plan, de otro estudio ni el de un recibo', async () => {
  const ajenas = [
    sesion('otra', { customer_email: 'otra@example.com' }),
    sesion('otroplan', { metadata: { studioId: 'st', planId: 'bono' } }),
    sesion('otroest', { metadata: { studioId: 'st2', planId: 'cuota' } }),
    sesion('recibo', { metadata: { ...META, reciboId: 'r1' } }),
    sesion('ficha', { metadata: { ...META, socioId: 'so-1' } }),
  ];
  const invitada = montar({ abiertas: ajenas });
  assert.equal(await invitada.llamar(), 'libre');
  assert.deepEqual(invitada.caducadas, []);
  // Con ficha manda la ficha, no el correo que escriba el navegador.
  const alumna = montar({ abiertas: [...ajenas, sesion('suya', { customer_email: 'x@example.com', metadata: { ...META, socioId: 'so-2' } })] });
  assert.equal(await alumna.llamar({ socioId: 'so-2', emailVerificado: null }), 'libre');
  assert.equal(alumna.caducadas.length, 1);
});

test('webhook tardío: pagada y sin entregar no deja abrir otro cobro; ya entregada, decide la regla de sus cuotas', async () => {
  const pagada = sesion('pagada', { payment_status: 'paid' });
  assert.equal(await montar({ completas: [pagada] }).llamar(), 'ya-pagada');
  assert.equal(await montar({ completas: [pagada], entregadas: [pagada] }).llamar(), 'libre');
});

test('si no se puede comprobar o caducar, no se abre otro cobro', async () => {
  assert.equal(await montar({ abiertas: [sesion('x')], fallaExpirar: true }).llamar(), 'no-se-sabe');
  assert.equal(await montar({ hayMas: true }).llamar(), 'no-se-sabe');
});

test('sin identidad demostrada no se mira ni se caduca nada', async () => {
  const { llamar, caducadas } = montar({ abiertas: [sesion('x')] });
  assert.equal(await llamar({ emailVerificado: null }), 'libre');
  assert.deepEqual(caducadas, []);
});

test('la ruta lo hace para las cuotas antes de reservar matrícula o plaza', () => {
  const ruta = readFileSync(new URL('../../app/api/stripe/checkout/route.ts', import.meta.url), 'utf8');
  const guarda = ruta.indexOf('await cerrarCobrosAnterioresDeCuota(');
  assert.ok(guarda > 0);
  assert.ok(guarda < ruta.indexOf("metadata.cupoMatriculaReservado = '1'"));
  assert.ok(guarda < ruta.indexOf('await reservarPlazaEtapa('));
});
