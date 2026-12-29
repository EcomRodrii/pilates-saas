import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SELECT_RECIBOS_REMESA, prepararRemesa, recibosSinCobroEnMarcha, vistaPreviaRemesa, type FilaReciboRemesa, type LecturaRecibosRemesa,
} from './remesa-sepa-reglas.ts';

// La remesa cobra por banco: tampoco puede llevar la renovación de un bono de pago único. Lecturas inventadas que,
// como la base, solo traen las columnas que la consulta pide. No se genera ningún fichero real ni se toca un banco.
const REPARTO = [{ tipos: ['t1'], sesiones: 4 }];
function fila(id: string, renovacion: boolean, tipo: string, reparto: unknown, bolsas: unknown): FilaReciboRemesa {
  const pide = (c: string) => SELECT_RECIBOS_REMESA.includes(c);
  return {
    id, estado: 'PENDIENTE', es_renovacion: renovacion, tras_cancelar_cuota: null,
    suscripciones: {
      estado: 'ACTIVA', fecha_fin: '2020-01-01', ...(pide('bolsas') ? { bolsas } : {}),
      planes_tarifa: { tipo, ...(pide('reparto_sesiones') ? { reparto_sesiones: reparto } : {}) },
    },
  } as FilaReciboRemesa;
}
const FILAS = [
  fila('tarifa-convertida', true, 'BONO', REPARTO, null),
  fila('con-bolsas', true, 'BONO', null, [{ id: 'b1', tipos: ['t1'], sesiones: 4, restantes: 0 }]),
  fila('cuota', true, 'MENSUAL', null, null),
  fila('bono-normal', true, 'BONO', null, null),
  fila('compra-combinado', false, 'BONO', REPARTO, null),
  { id: 'sin-cuota', estado: 'PENDIENTE' } as FilaReciboRemesa,
];
const NORMALES = ['cuota', 'bono-normal', 'compra-combinado', 'sin-cuota'];
const lectura: LecturaRecibosRemesa = { ok: true, hoy: '2027-01-15', filas: new Map(FILAS.map((f) => [f.id, f])) };
const recibos = FILAS.map((f) => ({ id: f.id, socioId: 's1', importe: 10 }));

test('vista previa: fuera las de pago único, con su motivo; las normales entran', () => {
  const v = vistaPreviaRemesa({ pendientes: recibos, conMandatoVigente: () => true, penalizaciones: { ok: true, estadoPorRecibo: new Map() }, cobrosEnMarcha: lectura });
  assert.deepEqual(v.entran.map((r) => r.id), NORMALES);
  assert.equal(v.total, 40);
  assert.deepEqual(v.fuera.map((f) => [f.recibo.id, f.motivo]), [['tarifa-convertida', 'PAGO_UNICO'], ['con-bolsas', 'PAGO_UNICO']]);
});

test('al generar: no se marcan ni van en el fichero, y se avisa', async () => {
  const libres = recibosSinCobroEnMarcha(recibos, lectura);
  assert.equal(libres.fueraPagoUnico, 2);
  let marcados: string[] = [];
  const r = await prepararRemesa(libres.entran.map((x) => x.id), {
    marcar: async (ids) => { marcados = ids; return { ok: true, idsActualizados: ids, cargoPedidoPara: new Map(ids.map((i) => [i, '2027-01-22'])) }; },
    generarXml: (ids) => ids.join(','), desmarcar: async (ids) => ({ ok: true, idsActualizados: ids }),
  });
  assert.deepEqual(marcados, NORMALES);
  assert.equal(r.paso === 'LISTA' && r.xml, NORMALES.join(','));
});
