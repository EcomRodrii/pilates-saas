// Datos inventados y ninguna llamada a un proveedor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { segmentoPerfila, sinOpuestas } from './oposicion.ts';
import { leerSinMarketing } from './sin-marketing.ts';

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
  assert.match(campanas, /segmentoPerfila\(campana\.destinatarios\) && \(await leerSinMarketing\(admin, studioId, socioId\)\)\.has\(socioId\)/);
  assert.match(leer('lib/marketing/campana-seleccion.ts'), /if \(fila\.opuesta\) return omitir/);
  const decision = leer('lib/inngest/decision.ts');
  assert.equal((decision.match(/const veto = await vetoDeMarketing\(r, r\.socioId\);\s+if \(veto\) return/g) ?? []).length, 2);
  const ruta = leer('app/api/ai/recomendacion/route.ts');
  assert.ok(ruta.indexOf("body.tipo !== 'CLASE_LLENA' &&") > 0);
  assert.ok(ruta.indexOf('puedePerfilarse(sesion.studioId') < ruta.indexOf('client.messages.create'));
  const hueco = leer('app/api/marketing/hueco/avisar/route.ts');
  assert.ok(hueco.indexOf('leerSinMarketing(admin') < hueco.indexOf('topeAvisosHueco(candidatas.length'));
  assert.match(leer('lib/comunidad/avisar-post.ts'), /if \(segmentoPerfila\(audiencia\)\)/);
});

test('sin poder leer la oposición se aplaza lo comercial, no los avisos transaccionales', () => {
  const lista = [c('AUSENCIA_DIAS', 's-otra'), c('PAGO_PENDIENTE_DIAS', 's-otra'), c('CLASE_MANANA', 's-otra'), c('SUSCRIPCION_EXPIRA_1D', 's-otra')];
  assert.deepEqual(sinOpuestas(lista, x => x.trigger, null).map(x => x.trigger), ['PAGO_PENDIENTE_DIAS', 'CLASE_MANANA', 'SUSCRIPCION_EXPIRA_1D']);
});

test('la oposición y la limitación se leen por id, y un fallo lanza', async () => {
  const base = (fallo?: string) => ({
    from: (tabla: string) => {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'in', 'order']) q[m] = () => q;
      q.range = async () => tabla === fallo ? { data: null, error: { message: 'caído' } }
        : { data: tabla === 'socios' ? [{ id: 's-opuesta' }] : [{ socio_id: 's-limitada' }], error: null };
      return q;
    },
  }) as never;
  assert.deepEqual([...await leerSinMarketing(base(), 'est-1')].sort(), ['s-limitada', 's-opuesta']);
  await assert.rejects(leerSinMarketing(base('socios'), 'est-1'));
  await assert.rejects(leerSinMarketing(base('solicitudes_derechos'), 'est-1'));
});

test('los avisos de cobro y de caducidad del bono contratado no preguntan por la oposición', () => {
  const decision = leer('lib/inngest/decision.ts');
  assert.match(decision, /motivo === 'DEUDA' \|\| motivo === 'TARJETA_CADUCA'/);
  assert.match(decision, /if \(esAvisoDeCobro\(r\) \|\| esAvisoDeCaducidad\(r\)\) return null;/);
  // La misma condición que separa el aviso («te quedan clases») de la venta («¿renovamos?»).
  assert.match(leer('lib/decision/mensajes-socia.ts'), /dias !== null && restantes !== null && restantes >= 2/);
  assert.match(decision, /typeof r\.datosUsados\.diasParaCaducar === 'number'[\s\S]{0,120}sesionesRestantes >= 2/);
});

test('las automatizaciones tampoco mandan «clase llena» a la IA con oposición o sin poder leerla', () => {
  const motor = leer('lib/inngest/automatizaciones.ts');
  assert.match(motor, /const detalle = c\.contextoIA && opts\.sinOposicion === true/);
  assert.match(motor, /sinOposicion: opuestas\?\.size === 0/);
  assert.match(leer('app/api/automatizaciones/run/route.ts'), /sinOposicion: opuestas\?\.size === 0/);
});
