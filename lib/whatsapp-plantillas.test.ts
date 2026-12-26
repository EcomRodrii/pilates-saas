import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLANTILLAS, errorDeTexto, nombreDePlantilla, plantillaParaMeta, planificarPlantillas, textoPropioRelleno, textoVigente,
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

test('un texto propio crea una plantilla con otro nombre y se rellena para el envío suelto', () => {
  const nombre = nombreDePlantilla('recordatorio', PROPIO);
  assert.match(nombre, /^recordatorio_clase_[0-9a-f]{8}$/);
  assert.equal(
    textoPropioRelleno('recordatorio', { textoRecordatorio: PROPIO }, ['A', 'B', 'C', 'D', 'E']),
    'Hola, te esperamos en A para B el C a las D en E. ¡Hasta pronto!',
  );
  assert.equal(textoPropioRelleno('recordatorio', {}, ['A', 'B', 'C', 'D', 'E']), null);
});

test('cuenta vacía: se crean las tres y ninguna se da por aprobada', () => {
  const plan = planificarPlantillas({}, []);
  assert.equal(plan.crear.length, 3);
  assert.equal(plan.cambios.plantillaAprobada, 'false');
  assert.equal(plan.estados.recordatorio, 'SIN_CREAR');
});

test('aprobada en Meta: se marca y no se vuelve a crear; en otro idioma no cuenta', () => {
  const plan = planificarPlantillas({}, [
    { name: 'recordatorio_clase', language: 'es', status: 'APPROVED' },
    { name: 'hueco_disponible', language: 'en', status: 'APPROVED' },
  ]);
  assert.equal(plan.cambios.plantillaAprobada, 'true');
  assert.equal(plan.cambios.plantillaNombre, 'recordatorio_clase');
  assert.equal(plan.cambios.plantillaHuecoAprobada, 'false');
  assert.deepEqual(plan.crear.map((c) => c.tipo), ['hueco', 'sustitucion']);
});

test('al cambiar el texto, la anterior sigue en uso hasta que aprueben la nueva', () => {
  const config = { textoRecordatorio: PROPIO, plantillaNombre: 'recordatorio_clase', plantillaAprobada: 'true' };
  const plan = planificarPlantillas(config, [{ name: 'recordatorio_clase', language: 'es', status: 'APPROVED' }]);
  assert.equal(plan.cambios.plantillaAprobada, 'true');
  assert.equal(plan.cambios.plantillaNombre, undefined);
  assert.equal(plan.crear[0].plantilla.name, nombreDePlantilla('recordatorio', PROPIO));
});

test('rechazada o pendiente no se da por aprobada ni se envía', () => {
  for (const status of ['REJECTED', 'PENDING', 'PAUSED', 'DISABLED']) {
    const plan = planificarPlantillas({}, [{ name: 'recordatorio_clase', language: 'es', status }]);
    assert.equal(plan.cambios.plantillaAprobada, 'false', status);
    assert.equal(plan.crear.some((c) => c.tipo === 'recordatorio'), false, status);
  }
});
