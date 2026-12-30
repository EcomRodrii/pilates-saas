// Datos inventados y ninguna llamada a un proveedor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { segmentoPerfila, sinOpuestas } from './oposicion.ts';

const leer = (r: string) => readFileSync(r, 'utf8');
const opuestas = new Set(['s-opuesta']);
const c = (trigger: string, id?: string) => ({ trigger, ...(id ? { socio: { id } } : {}) });

test('quien se opuso no recibe reactivaciones ni venta cruzada; los avisos transaccionales sí', () => {
  const lista = [
    c('AUSENCIA_DIAS', 's-opuesta'), c('INACTIVIDAD_30D', 's-opuesta'), c('BONO_SESIONES_BAJAS', 's-opuesta'),
    c('PAGO_PENDIENTE_DIAS', 's-opuesta'), c('CLASE_MANANA', 's-opuesta'), c('RENOVACION_COBRADA', 's-opuesta'),
    c('AUSENCIA_DIAS', 's-otra'), c('CLASE_LLENA_RECURRENTE'),
  ];
  assert.deepEqual(sinOpuestas(lista, x => x.trigger, opuestas).map(x => `${x.trigger}:${x.socio?.id ?? '-'}`), [
    'PAGO_PENDIENTE_DIAS:s-opuesta', 'CLASE_MANANA:s-opuesta', 'RENOVACION_COBRADA:s-opuesta', 'AUSENCIA_DIAS:s-otra', 'CLASE_LLENA_RECURRENTE:-',
  ]);
});

test('en campañas solo cuentan los segmentos calculados por comportamiento', () => {
  for (const s of ['INACTIVAS', 'BONO_CADUCA_PRONTO', 'ETAPA:ACTIVA']) assert.equal(segmentoPerfila(s), true, s);
  for (const s of ['TODAS', 'VIP', 'ETIQUETA:mañanas', 'PAGO_FALLIDO', 'CUMPLE_ESTE_MES']) assert.equal(segmentoPerfila(s), false, s);
});

test('todos los envíos revalidan antes de salir', () => {
  assert.equal((leer('lib/inngest/automatizaciones.ts').match(/sinOpuestas\(/g) ?? []).length, 2);
  assert.equal((leer('app/api/automatizaciones/run/route.ts').match(/sinOpuestas\(/g) ?? []).length, 1);
  const campanas = leer('lib/inngest/campanas.ts');
  assert.match(campanas, /if \(segmentoPerfila\(campana\.destinatarios\)\) \{/);
  assert.match(campanas, /excluir_de_perfilado === true/);
  assert.match(leer('lib/marketing/campana-seleccion.ts'), /if \(fila\.opuesta\) return omitir/);
  const decision = leer('lib/inngest/decision.ts');
  assert.equal((decision.match(/return \{ ok: false, codigo: 'OPOSICION' \}/g) ?? []).length, 2);
  const ruta = leer('app/api/ai/recomendacion/route.ts');
  assert.ok(ruta.indexOf("body.tipo !== 'CLASE_LLENA' &&") > 0);
  assert.ok(ruta.indexOf('excluir_de_perfilado') < ruta.indexOf('client.messages.create'));
});

test('aprobar una propuesta ya creada relee la oposición; la tarjeta que caduca sigue avisando', () => {
  const envio = leer('app/api/emails/send/route.ts');
  assert.ok(envio.indexOf('excluir_de_perfilado') > 0 && envio.indexOf('excluir_de_perfilado') < envio.indexOf('resend.emails.send'));
  assert.match(leer('components/automatizaciones/pantalla-automatizaciones.tsx'), /automationLogId: log\.id/);
  assert.match(leer('lib/inngest/decision.ts'), /motivo === 'DEUDA' \|\| motivo === 'TARJETA_CADUCA'/);
});
