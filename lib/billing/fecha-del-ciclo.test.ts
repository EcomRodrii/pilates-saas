// La fecha que se enseña de una renovación es el primer día del ciclo; lo guardado (el ancla) no cambia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fechaDelCiclo } from './fecha-del-ciclo.ts';
import { mesDeLaCuota } from '../cobros/cuotas-del-mes.ts';
import { proximoFinAlineadoDia1 } from '../bono-logic.ts';

const r = (id: string, venc: string) => ({ id, socioId: 'a', suscripcionId: 'sus-a', estado: 'PENDIENTE', importe: 50, fechaVencimiento: venc, esRenovacion: true });
const ID = 'rec-renov-sus-a-2027-01';
// Finales de cuota con y sin alinear: fin de mes, día 1 (aniversario), día 2, mitad, penúltimo y febrero.
const FINES = ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-15', '2027-01-30', '2027-02-28', '2028-02-29', '2027-06-01'];

test('renovaciones de cuota: el día siguiente al ancla; el resto, tal cual', () => {
  for (const id of [ID, `${ID}-sa`, 'rec-venc-k3j', 'rec-aline-sus-a-2026-12-31']) {
    assert.equal(fechaDelCiclo(r(id, '2026-12-31')), '2027-01-01', id);
  }
  for (const id of ['rec-renov-sus-a-2026-12-31', 'rec-alta-sus-a', 'rec-abc123', 'rec-mant-p-20261231', 'rec-pos-1', 'rec-web-1']) {
    assert.equal(fechaDelCiclo(r(id, '2026-12-31')), '2026-12-31', id);
  }
});

test('con «cobrar el día 1», el mes es el de la entrega real, anclada en el mismo dato', () => {
  for (const fin of FINES) for (const meses of [1, 3, 6, 12] as const) {
    assert.equal(mesDeLaCuota(r(ID, fin), true, meses), proximoFinAlineadoDia1(fin, { periodicidadMeses: meses }).slice(0, 7), `${fin} x${meses}`);
  }
  assert.equal(mesDeLaCuota(r(ID, '2027-01-01'), true), '2027-01');
});

test('sin «cobrar el día 1», el mes en que empieza el ciclo; cambiar el ajuste no mueve el dato', () => {
  for (const fin of FINES) for (const meses of [1, 3, 6, 12]) {
    const recibo = r(ID, fin);
    assert.equal(mesDeLaCuota(recibo, false, meses), fechaDelCiclo(recibo)!.slice(0, 7), `${fin} x${meses}`);
    assert.equal(recibo.fechaVencimiento, fin);
  }
});

test('quien crea la renovación y quien la cobra siguen usando el ancla: ni reintentos ni plazos cambian', () => {
  const leer = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(leer('../inngest/renovaciones.ts'), /fecha_vencimiento: sus\.fecha_fin,/);
  assert.match(leer('../studio-context.tsx'), /fechaVencimiento: sus\.fechaFin,/);
  assert.match(leer('../../app/api/public/renovar-plan/route.ts'), /fecha_vencimiento: sus\.fecha_fin \?\? hoy,/);
  for (const p of ['./dunning.ts', './dunning-server.ts', './confirmacion-plazo.ts', './renovacion-server.ts']) {
    assert.doesNotMatch(leer(p), /fechaDelCiclo/, p);
  }
});
