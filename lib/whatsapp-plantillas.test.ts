import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_FALLOS_PLANTILLAS, PLANTILLAS, avisoDePlantillas, errorDeTexto, proximaRevision, nombreDePlantilla, plantillaParaMeta, planificarPlantillas, textoVigente,
} from './whatsapp-plantillas.ts';

const PROPIO = 'Hola, te esperamos en {estudio} para {clase} el {fecha} a las {hora} en {sala}. ¡Hasta pronto!';

test('los textos de serie son válidos y llevan {{1}}…{{n}} con un ejemplo por dato', () => {
  for (const p of PLANTILLAS) {
    assert.equal(errorDeTexto(p.tipo, p.textoPorDefecto), null, p.tipo);
    const cuerpo = plantillaParaMeta(p.tipo, p.textoPorDefecto).components[0];
    assert.equal(cuerpo.example.body_text[0].length, p.datos.length);
    p.datos.forEach((_, i) => assert.ok(cuerpo.text.includes(`{{${i + 1}}}`)));
    assert.equal(nombreDePlantilla(p.tipo, p.textoPorDefecto), p.nombreBase);
  }
});

test('un texto al que le falta, sobra o cambia de orden un dato no vale y se usa el de serie', () => {
  for (const malo of [
    'Te esperamos en {estudio}.',
    'Hola {clase} {estudio} {fecha} {hora} {sala}.',
    `${PROPIO} {otra}.`,
    'Hola {estudio} {clase} {fecha} {hora} {sala}',
  ]) {
    assert.notEqual(errorDeTexto('recordatorio', malo), null, malo);
    assert.equal(textoVigente('recordatorio', { textoRecordatorio: malo }), PLANTILLAS[0].textoPorDefecto);
  }
});

test('un texto propio crea una plantilla con otro nombre', () => {
  const nombre = nombreDePlantilla('recordatorio', PROPIO);
  assert.match(nombre, /^recordatorio_clase_[0-9a-f]{8}$/);
});

test('cuenta vacía: se crean las de servicio (el hueco comercial no) y ninguna se da por aprobada', () => {
  const plan = planificarPlantillas({}, []);
  assert.deepEqual(plan.crear.map((c) => c.tipo), ['recordatorio', 'sustitucion']);
  assert.equal(plan.cambios.plantillaAprobada, 'false');
  assert.equal(plan.estados.recordatorio, 'SIN_CREAR');
});

test('aprobada en Meta: se marca y no se vuelve a crear; en otro idioma no cuenta', () => {
  const plan = planificarPlantillas({}, [
    { name: 'recordatorio_clase', language: 'es', status: 'APPROVED', category: 'UTILITY' },
    { name: 'hueco_disponible', language: 'en', status: 'APPROVED' },
  ]);
  assert.equal(plan.cambios.plantillaAprobada, 'true');
  assert.equal(plan.cambios.plantillaNombre, 'recordatorio_clase');
  assert.deepEqual(plan.crear.map((c) => c.tipo), ['sustitucion']);
});

test('al cambiar el texto, la anterior sigue en uso hasta que aprueben la nueva', () => {
  const config = { textoRecordatorio: PROPIO, plantillaNombre: 'recordatorio_clase', plantillaAprobada: 'true' };
  const plan = planificarPlantillas(config, [{ name: 'recordatorio_clase', language: 'es', status: 'APPROVED', category: 'UTILITY' }]);
  assert.equal(plan.cambios.plantillaAprobada, 'true');
  assert.equal(plan.cambios.plantillaNombre, undefined);
  assert.equal(plan.crear[0].plantilla.name, nombreDePlantilla('recordatorio', PROPIO));
});

test('rechazada o pendiente no se da por aprobada ni se envía', () => {
  for (const status of ['REJECTED', 'PENDING', 'PAUSED', 'DISABLED']) {
    const plan = planificarPlantillas({}, [{ name: 'recordatorio_clase', language: 'es', status, category: 'UTILITY' }]);
    assert.equal(plan.cambios.plantillaAprobada, 'false', status);
    assert.equal(plan.crear.some((c) => c.tipo === 'recordatorio'), false, status);
  }
});

test('I093: reclasificada a MARKETING deja de enviarse, aunque siga APPROVED', () => {
  const config = { plantillaNombre: 'recordatorio_clase', plantillaAprobada: 'true' };
  const plan = planificarPlantillas(config, [{ name: 'recordatorio_clase', language: 'es', status: 'APPROVED', category: 'MARKETING' }]);
  assert.equal(plan.cambios.plantillaAprobada, 'false');
  assert.equal(plan.estados.recordatorio, 'OTRA_CATEGORIA');
});

test('I095: pausada se recupera sola cuando Meta la reactiva', () => {
  const remota = { name: 'recordatorio_clase', language: 'es', category: 'UTILITY' };
  assert.equal(planificarPlantillas({}, [{ ...remota, status: 'PAUSED' }]).estados.recordatorio, 'PAUSADA');
  assert.equal(planificarPlantillas({ plantillaAprobada: 'false' }, [{ ...remota, status: 'APPROVED' }]).cambios.plantillaAprobada, 'true');
});

test('I095: con problemas se pregunta cada vez más tarde, hasta un día; aprobadas, cada 6 h', () => {
  const horas = (fallos: number, estado: 'RECHAZADA' | 'APROBADA') => (Date.parse(proximaRevision([estado], fallos, 0).revisarEn)) / 3_600_000;
  assert.deepEqual([horas(0, 'RECHAZADA'), horas(1, 'RECHAZADA'), horas(20, 'RECHAZADA')], [0.25, 0.5, 24]);
  assert.equal(horas(3, 'APROBADA'), 6);
  assert.equal(proximaRevision(['APROBADA'], 3, 0).fallos, '0');
  assert.ok(MAX_FALLOS_PLANTILLAS > 0);
});

test('«Volver a intentar» dice lo que pasa: detenido, aún sin crear o resuelto', () => {
  const falta = { estados: { recordatorio: 'SIN_CREAR' as const } };
  assert.match(avisoDePlantillas({ ...falta, detenida: true }, true)!, /hemos dejado de probar/);
  assert.match(avisoDePlantillas(falta, true)!, /Lo volveremos a intentar/);
  assert.equal(avisoDePlantillas(falta, false), null);
  assert.equal(avisoDePlantillas({ estados: { recordatorio: 'EN_REVISION' } }, true), null);
});
