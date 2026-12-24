import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { avisarCobroEscapado, avisarRegalosEscapados } from './cobros-escapados.ts';

type Recibo = { estado: string; concepto: string };

function admin(filas: { recibo?: Recibo | null; tarjeta?: { id: string } | null; falla?: boolean } = {}) {
  return {
    from: (tabla: string) => ({
      select() { return this; },
      eq() { return this; },
      maybeSingle: async () => {
        if (tabla === 'planes_tarifa') return { data: { nombre: 'Cuota mensual' }, error: null };
        if (filas.falla) return { data: null, error: { message: 'timeout' } };
        return { data: (tabla === 'recibos' ? filas.recibo : filas.tarjeta) ?? null, error: null };
      },
    }),
  } as never;
}

function registro() {
  const dados: Array<Record<string, unknown>> = [];
  return { dados, deps: { avisarSinEntregar: async (_a: unknown, x: Record<string, unknown>) => { dados.push(x); } } };
}

const PLAN = { sesionId: 'cs_test_plan00000000000000', tipo: 'plan' as const, studioId: 'st', planId: 'pl', socioId: null, origenLead: null };
const RECIBO = { sesionId: 'cs_test_recibo000000000000', tipo: 'recibo' as const, studioId: 'st', reciboId: 'r1' };

async function escapado(p: Parameters<typeof avisarCobroEscapado>[1], filas?: Parameters<typeof admin>[0]) {
  const { dados, deps } = registro();
  await avisarCobroEscapado(admin(filas), p, 5500, deps);
  return dados;
}

test('la cuota sin entregar y el recibo pagado sin apuntar dejan aviso al estudio', async () => {
  assert.deepEqual(await escapado(PLAN), [{ studioId: 'st', pago: PLAN.sesionId, importe: 55, concepto: 'Cuota mensual', reciboId: null }]);
  assert.deepEqual(await escapado(RECIBO, { recibo: { estado: 'PENDIENTE', concepto: 'Cuota de enero' } }),
    [{ studioId: 'st', pago: RECIBO.sesionId, importe: 55, concepto: 'Cuota de enero', reciboId: 'r1' }]);
});

test('nada de avisos falsos: compra ya entregada, recibo devuelto o lectura fallida', async () => {
  assert.deepEqual(await escapado(PLAN, { recibo: { estado: 'COBRADO', concepto: 'x' } }), []);
  assert.deepEqual(await escapado(PLAN, { falla: true }), []);
  assert.deepEqual(await escapado(RECIBO, { falla: true }), []);
  assert.deepEqual(await escapado(RECIBO, { recibo: { estado: 'DEVUELTO', concepto: 'x' } }), []);
});

test('un recibo anulado o borrado sí avisa', async () => {
  assert.equal((await escapado(RECIBO, { recibo: { estado: 'ANULADO', concepto: 'x' } })).length, 1);
  assert.equal((await escapado(RECIBO))[0].reciboId, null);
});

test('el recibo se avisa con la clave del cargo, la misma que usa la confirmación: un aviso por cargo', async () => {
  const { dados, deps } = registro();
  await avisarCobroEscapado(admin({ recibo: { estado: 'ANULADO', concepto: 'x' } }), RECIBO, 5500, deps, 'pi_cargo');
  assert.equal(dados[0].pago, 'pi_cargo');
});

test('tarjeta regalo pagada y sin tarjeta: avisa; con tarjeta, reciente o sin pagar, no', async () => {
  const s = { id: 'cs_regalo', created: 100, status: 'complete', payment_status: 'paid', amount_total: 3000, metadata: { origen: 'regalo' } };
  const avisos = async (sesiones: typeof s[], filas?: Parameters<typeof admin>[0]) => {
    const { dados, deps } = registro();
    await avisarRegalosEscapados(admin(filas), 'st', sesiones, 200, deps);
    return dados;
  };
  assert.deepEqual(await avisos([s]), [{ studioId: 'st', pago: 'cs_regalo', importe: 30, concepto: 'una tarjeta regalo' }]);
  assert.deepEqual(await avisos([s], { tarjeta: { id: 't' } }), []);
  assert.deepEqual(await avisos([s], { falla: true }), []);
  assert.deepEqual(await avisos([{ ...s, created: 300 }, { ...s, payment_status: 'unpaid' }, { ...s, metadata: { origen: 'x' } }]), []);
});

test('el repaso diario avisa de cada cobro fuera de la ventana, regalos incluidos', () => {
  const fuente = readFileSync(new URL('../inngest/conciliar-cobros.ts', import.meta.url), 'utf8');
  const vigilar = fuente.slice(fuente.indexOf('async function vigilarEstudio('), fuente.indexOf('return escapados.length;'));
  assert.match(vigilar, /for \(const p of escapados\)[\s\S]*await avisarCobroEscapado\(admin, p,[\s\S]*sesion\.payment_intent/);
  assert.match(vigilar, /await avisarRegalosEscapados\(admin, studio\.id, \[\.\.\.sesionPorId\.values\(\)\], limite\)/);
});
