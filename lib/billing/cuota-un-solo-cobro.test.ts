import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cerrarCobrosAnterioresDeCuota, TECHO_SESIONES_DE_CUOTA, type SesionDeCuota, type SesionesStripe } from './cuota-un-solo-cobro.ts';
import { falloDeEntregaPersistente, idsDe } from './entregar-plan-comprado.ts';

const AHORA = Date.parse('2026-12-24T10:00:30Z');
const META = { studioId: 'st', planId: 'cuota', cuota: '1' };
const EMAIL = 'persona@example.com';

function sesion(id: string, o: Partial<SesionDeCuota> = {}): SesionDeCuota {
  return { id: `cs_test_${id.padEnd(20, '0')}`, customer_email: EMAIL, metadata: META, payment_status: 'unpaid', ...o };
}

function montar({ abiertas = [] as SesionDeCuota[], completas = [] as SesionDeCuota[], entregadas = [] as SesionDeCuota[], fallaExpirar = false, estadoAlFallar = 'open' } = {}) {
  const caducadas: string[] = [];
  const stripe: SesionesStripe = {
    async *list(params) { yield* params.status === 'open' ? abiertas : completas; },
    expire: async (id) => { if (fallaExpirar) throw new Error('This Session is not open'); caducadas.push(id); return {}; },
    retrieve: async (id) => ({ id, status: estadoAlFallar }),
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
  const llamar = (p: Partial<{ socioId: string | null; emailVerificado: string | null; sesionActual: string | null }> = {}) =>
    cerrarCobrosAnterioresDeCuota(stripe, admin, {
      cuenta: 'acct', studioId: 'st', planId: 'cuota', socioId: null, emailVerificado: EMAIL, sesionActual: 'cs_test_nueva', ahoraMs: AHORA, ...p,
    });
  return { llamar, caducadas };
}

test('creada la nueva, se caducan todas las demás de cuota de esa persona y solo queda esa', async () => {
  const otras = [sesion('vieja'), sesion('otrocodigo'), sesion('otracuota', { metadata: { ...META, planId: 'cuota-2' } }), sesion('antesdemarcar', { metadata: { studioId: 'st', planId: 'cuota' } })];
  const nueva = sesion('nueva');
  const { llamar, caducadas } = montar({ abiertas: [...otras, nueva] });
  assert.equal(await llamar({ sesionActual: nueva.id }), 'libre');
  assert.deepEqual(caducadas, otras.map((s) => s.id));
});

test('antes de crearla no se caduca nada', async () => {
  const { llamar, caducadas } = montar({ abiertas: [sesion('vieja')] });
  assert.equal(await llamar({ sesionActual: null }), 'libre');
  assert.deepEqual(caducadas, []);
});

test('no se toca el pago de otra persona, de un bono, de otro estudio ni el de un recibo', async () => {
  const ajenas = [
    sesion('otra', { customer_email: 'otra@example.com' }),
    sesion('bono', { metadata: { studioId: 'st', planId: 'bono' } }),
    sesion('otroest', { metadata: { ...META, studioId: 'st2' } }),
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
  assert.equal(await montar({ completas: [pagada] }).llamar({ sesionActual: null }), 'ya-pagada');
  assert.equal(await montar({ completas: [pagada] }).llamar(), 'ya-pagada');
  assert.equal(await montar({ completas: [pagada], entregadas: [pagada] }).llamar(), 'libre');
});

test('si una anterior puede seguir pagable no se entrega otra; si ya estaba caducada, sí', async () => {
  assert.equal(await montar({ abiertas: [sesion('x')], fallaExpirar: true }).llamar(), 'no-se-sabe');
  assert.equal(await montar({ abiertas: [sesion('x')], fallaExpirar: true, estadoAlFallar: 'expired' }).llamar(), 'libre');
});

test('muchos pagos en la cuenta no cortan la venta de cuotas, y la pestaña reciente se sigue caducando', async () => {
  const reciente = sesion('reciente');
  const muchas = Array.from({ length: TECHO_SESIONES_DE_CUOTA + 50 }, (_, i) => sesion(`bono${i}`, { metadata: { studioId: 'st', planId: 'bono' } }));
  const { llamar, caducadas } = montar({ abiertas: [reciente, ...muchas] });
  assert.equal(await llamar(), 'libre');
  assert.deepEqual(caducadas, [reciente.id]);
});

test('sin identidad demostrada no se mira ni se caduca nada', async () => {
  const { llamar, caducadas } = montar({ abiertas: [sesion('x')] });
  assert.equal(await llamar({ emailVerificado: null }), 'libre');
  assert.deepEqual(caducadas, []);
});

test('un fallo de entrega solo se avisa cuando lleva horas sin arreglarse', () => {
  const hace = (h: number) => AHORA / 1000 - h * 3600;
  assert.equal(falloDeEntregaPersistente(hace(1), AHORA), false);
  assert.equal(falloDeEntregaPersistente(hace(7), AHORA), true);
  assert.equal(falloDeEntregaPersistente(undefined, AHORA), false);
});

test('la ruta mira lo ya pagado antes de reservar, y caduca las demás antes de devolver la URL', () => {
  const ruta = readFileSync(new URL('../../app/api/stripe/checkout/route.ts', import.meta.url), 'utf8');
  const antes = ruta.indexOf('await otrosCobrosDeCuota(null)');
  assert.ok(antes > 0);
  assert.ok(antes < ruta.indexOf("metadata.cupoMatriculaReservado = '1'"));
  assert.ok(antes < ruta.indexOf('await reservarPlazaEtapa('));
  const despues = ruta.indexOf('await otrosCobrosDeCuota(session.id)');
  assert.ok(despues > ruta.indexOf('await crearSesion(claveSesion)'));
  assert.ok(despues < ruta.lastIndexOf('return responderSesion(session);'));
});
