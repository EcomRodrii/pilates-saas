import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { soloDebeElAlta, type ReciboVivoDeCuota } from './renovacion-con-alta-pendiente.ts';

const alta = (venc: string | null, mas: Partial<ReciboVivoDeCuota> = {}): ReciboVivoDeCuota =>
  ({ estado: 'PENDIENTE', esRenovacion: false, fechaVencimiento: venc, ...mas });
const FIN = '2030-12-31';

test('debe el alta del periodo que acaba: se puede crear la renovación', () => {
  assert.equal(soloDebeElAlta([alta('2030-12-01')], FIN), true);
  assert.equal(soloDebeElAlta([alta('2030-11-01'), alta('2030-12-01')], FIN), true);
  assert.equal(soloDebeElAlta([alta('2030-12-11')], FIN), true, 'justo en el límite');
});

test('sin recibos vivos es el camino normal, no este', () => {
  assert.equal(soloDebeElAlta([], FIN), false);
});

test('un recibo de última hora puede ser ya el del mes siguiente: bloquea', () => {
  assert.equal(soloDebeElAlta([alta('2030-12-12')], FIN), false);
  assert.equal(soloDebeElAlta([alta('2030-12-31')], FIN), false);
  assert.equal(soloDebeElAlta([alta('2031-01-02')], FIN), false);
  assert.equal(soloDebeElAlta([alta('2030-12-01'), alta('2030-12-28')], FIN), false, 'basta con uno');
});

test('una renovación viva bloquea, sola o acompañada', () => {
  assert.equal(soloDebeElAlta([alta('2030-12-01', { esRenovacion: true })], FIN), false);
  assert.equal(soloDebeElAlta([alta('2030-12-01'), alta('2030-12-01', { esRenovacion: true })], FIN), false);
});

test('un cobro en el banco bloquea', () => {
  assert.equal(soloDebeElAlta([alta('2030-12-01', { estado: 'EN_CURSO' })], FIN), false);
});

test('sin fechas fiables, bloquea', () => {
  assert.equal(soloDebeElAlta([alta(null)], FIN), false);
  assert.equal(soloDebeElAlta([alta('2030-12-01')], null), false);
  assert.equal(soloDebeElAlta([alta('2030-12-01')], 'no-es-fecha'), false);
});

// Guardias del cableado en el cron: lo que hace seguro encenderlo.
const cron = readFileSync(new URL('../inngest/renovaciones.ts', import.meta.url), 'utf8');

test('guardia: solo con el interruptor del estudio y nunca en el modo proporcional', () => {
  assert.match(cron, /renovacionConAltaPendienteEncendida\(studioId\) && !ajustes\.proporcional\s*&& soloDebeElAlta/);
});

test('guardia: esa renovación nace sin cobro automático y sin aviso a la alumna', () => {
  assert.match(cron, /const proximoReintento = !debeElAlta && conMetodoCobro\.has/);
  assert.match(cron, /if \(proximoReintento === null && !debeElAlta\) await emitirRenovacionSinTarjeta/);
});

test('guardia: la adopción no la pone a cobrarse sola mientras se deba el alta', () => {
  assert.match(cron, /if \(cuotasQueDebenElAlta\.has\(r\.suscripcion_id as string\)\) continue;/);
});
