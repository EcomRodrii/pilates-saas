import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { quienFirma } from './quien-firma.ts';
import { asuntoInvitacionEquipo, asuntoSolicitudDisponibilidad, correoInvitacionEquipo, correoSolicitudDisponibilidad } from '../emails/tentare/equipo.ts';

const cuenta = (user_metadata: Record<string, unknown>) => {
  const pedidas: string[] = [];
  return { pedidas, auth: { admin: { getUserById: async (id: string) => { pedidas.push(id); return { data: { user: { user_metadata } } }; } } } };
};
// Como la resuelve `resolverSesionStaff`: la propietaria lleva el nombre del ESTUDIO.
const DUENA = { userId: 'u-1', rol: 'PROPIETARIO' as const, nombre: 'Casa Pilates' };
const BASE = { nombre: 'Marta', estudioNombre: 'Casa Pilates', rol: 'INSTRUCTOR', url: 'https://app.example.com/x' };

test('⚠️ la propietaria firma con su nombre, no con el del estudio', async () => {
  const admin = cuenta({ nombre: ' Carmen  Ruiz\n' });
  const propietariaNombre = await quienFirma(admin, DUENA);
  assert.equal(propietariaNombre, 'Carmen Ruiz');
  assert.deepEqual(admin.pedidas, ['u-1']);
  assert.equal(asuntoInvitacionEquipo({ ...BASE, propietariaNombre }), 'Carmen Ruiz te ha invitado a Casa Pilates en Tentare');
});

test('quien tiene ficha firma con la de su ficha, sin leer la cuenta', async () => {
  const admin = cuenta({ nombre: 'Otro' });
  assert.equal(await quienFirma(admin, { userId: 'u-2', rol: 'MANAGER', nombre: 'Iria' }), 'Iria');
  assert.equal(admin.pedidas.length, 0);
});

test('⚠️ sin nombre en la cuenta (o si no se puede leer) el correo sale igual y no repite el estudio', async () => {
  const rota = { auth: { admin: { getUserById: async () => { throw new Error('sin red'); } } } };
  for (const admin of [cuenta({}), cuenta({ nombre: 'Casa Pilates' }), rota]) {
    assert.equal(await quienFirma(admin, DUENA), null);
  }
  const p = { ...BASE, propietariaNombre: null };
  assert.equal(asuntoInvitacionEquipo(p), 'Te han invitado al equipo de Casa Pilates en Tentare');
  assert.equal(asuntoSolicitudDisponibilidad(p), 'Casa Pilates te pide tu disponibilidad');
  assert.match(correoInvitacionEquipo(p), /Hola Marta, te han dado de alta como instructora en el equipo de Casa Pilates/);
  for (const html of [correoInvitacionEquipo(p), correoSolicitudDisponibilidad(p)]) assert.doesNotMatch(html, /null|undefined/);
});

test('ningún correo al equipo vuelve a firmar con `sesion.nombre`', () => {
  const raiz = join(import.meta.dirname, '../..');
  for (const f of ['lib/actions/equipo/equipoInvitarAction.ts', 'lib/actions/equipo/equipoAction.ts', 'app/api/sustituciones/pedir-disponibilidad/route.ts']) {
    const src = readFileSync(join(raiz, f), 'utf8');
    assert.match(src, /quienFirma\(admin, sesion\)/, f);
    assert.doesNotMatch(src, /propietariaNombre: sesion\.nombre/, f);
  }
});
