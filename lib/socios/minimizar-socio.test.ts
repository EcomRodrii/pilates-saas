import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMPOS_PRIVADOS_SOCIO, minimizarSocio } from './minimizar-socio.ts';
import type { Socio } from '../types.ts';

const completa = {
  id: 's1', studioId: 'e1', nombre: 'Ana', apellidos: 'Pérez', email: 'ana@example.test', telefono: '600000000', nif: '00000000T',
  fechaAlta: '2026-01-01', activo: true, direccion: 'Calle Falsa 1', fechaNacimiento: '1990-05-05', cumpleMmDd: '05-05',
  camposExtra: { alergia: 'frutos secos' }, aceptacionContrato: { fecha: '2026-01-01', versionTexto: 'x', registradoPor: 'u' },
  consentimientoSalud: { fecha: '2026-01-01', registradoPor: 'u' }, stripeCustomerId: 'cus_1', tarjetaUltimos4: '4242',
  avatar: 'a.png', fotoUrl: 'f.png', usuario: 'ana', referidoPor: 's0', origenLead: 'ig', objetivoClasesMes: 8,
  tarjetaMarca: 'visa', tarjetaExpMes: 1, tarjetaExpAnio: 2030,
} as unknown as Socio;

test('minimizarSocio vacía NIF, dirección, firma, consentimiento de salud y campos libres', () => {
  const m = minimizarSocio(completa) as Record<string, unknown>;
  for (const k of CAMPOS_PRIVADOS_SOCIO) assert.equal(k in m, false, `queda ${k}`);
  assert.equal(m.nif, null);
  assert.equal(JSON.stringify(m).includes('00000000T'), false);
  assert.equal(JSON.stringify(m).includes('Calle Falsa'), false);
  assert.equal(JSON.stringify(m).includes('frutos secos'), false);
});

test('minimizarSocio conserva lo que leen los motores y no muta la ficha original', () => {
  const m = minimizarSocio(completa);
  assert.equal(m.id, 's1'); assert.equal(m.nombre, 'Ana'); assert.equal(m.referidoPor, 's0'); assert.equal(m.email, 'ana@example.test');
  assert.equal(m.telefono, '600000000'); assert.equal(m.fechaNacimiento, '1990-05-05'); assert.equal(m.stripeCustomerId, 'cus_1');
  assert.equal(m.tarjetaUltimos4, '4242'); // lo lee el motor de decisiones (caducidad de tarjeta)
  assert.equal(completa.nif, '00000000T');
});
