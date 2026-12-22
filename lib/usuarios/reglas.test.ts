import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autenticadaHacePoco, estadoDeUsuario, hayFactorReciente, vetoAcceso } from './reglas.ts';
import { csv } from './csv.ts';
import { AREAS_DE_PERMISOS, contarPermisos } from '../permisos-areas.ts';

test('el estado: la baja manda sobre el bloqueo, y el bloqueo sobre la cuenta', () => {
  assert.equal(estadoDeUsuario({ activo: false, conCuenta: true, accesoBloqueado: true }), 'DE_BAJA');
  assert.equal(estadoDeUsuario({ activo: true, conCuenta: false, accesoBloqueado: true }), 'SIN_ACCESO');
  assert.equal(estadoDeUsuario({ activo: true, conCuenta: false, accesoBloqueado: false }), 'PENDIENTE');
  assert.equal(estadoDeUsuario({ activo: true, conCuenta: true, accesoBloqueado: false }), 'ACTIVO');
});

test('quién quita el acceso a quién', () => {
  const caso = { rolActor: 'PROPIETARIO', rolFicha: 'MANAGER', esPropia: false, esDuena: false } as const;
  assert.equal(vetoAcceso(caso), null);
  assert.equal(vetoAcceso({ ...caso, rolActor: 'MANAGER' }), 'SIN_PERMISO');
  assert.equal(vetoAcceso({ ...caso, rolActor: 'MANAGER', rolFicha: 'RECEPCION' }), null);
  assert.equal(vetoAcceso({ ...caso, rolActor: 'RECEPCION', rolFicha: 'INSTRUCTOR' }), 'SIN_PERMISO');
  assert.equal(vetoAcceso({ ...caso, esPropia: true }), 'ES_TU_CUENTA');
  assert.equal(vetoAcceso({ ...caso, esDuena: true, esPropia: true }), 'ES_LA_PROPIETARIA');
});

test('reautenticación: contraseña o código recientes; Google y el código por correo no cuentan', () => {
  const ahora = 1_800_000_000_000;
  const hace = (min: number, method: string) => [{ method, timestamp: (ahora - min * 60_000) / 1000 }];
  assert.equal(autenticadaHacePoco(hace(2, 'password'), ahora), true);
  assert.equal(autenticadaHacePoco(hace(11, 'password'), ahora), false);
  assert.equal(autenticadaHacePoco(hace(1, 'oauth'), ahora), false);
  assert.equal(autenticadaHacePoco(hace(1, 'otp'), ahora), false);
  assert.equal(autenticadaHacePoco(hace(1, 'token_refresh'), ahora), false);
  // Con verificación en dos pasos, la contraseña sola no basta.
  assert.equal(autenticadaHacePoco(hace(1, 'password'), ahora, true), false);
  assert.equal(autenticadaHacePoco(hace(1, 'totp'), ahora, true), true);
  assert.equal(autenticadaHacePoco(hace(1, 'totp'), ahora), false, 'sin factor previo, solo la contraseña');
  const factor = (horas: number, status = 'verified') => [{ status, created_at: new Date(ahora - horas * 3_600_000).toISOString() }];
  assert.equal(hayFactorReciente(factor(1), ahora), true);
  assert.equal(hayFactorReciente(factor(25), ahora), false);
  assert.equal(hayFactorReciente(factor(1, 'unverified'), ahora), false);
  assert.equal(hayFactorReciente([{ status: 'verified' }], ahora), true, 'sin fecha no se da por antiguo');
  for (const raro of [null, undefined, 'password', [], [null], [{ method: 'password' }]]) {
    assert.equal(autenticadaHacePoco(raro, ahora), false);
  }
});

test('el CSV no deja que una celda se lea como fórmula', () => {
  assert.equal(csv([['=1+1', 'a"b', '@x']]), `"'=1+1";"a""b";"'@x"`);
});

test('las casillas de cada rol salen de las reglas reales', () => {
  const ajustes = { recepcionDaCortesias: false, instructorasCreanClases: true };
  const area = (id: string) => AREAS_DE_PERMISOS.find(a => a.id === id)!;
  for (const a of AREAS_DE_PERMISOS) {
    assert.equal(new Set(a.permisos.map(p => p.id)).size, a.permisos.length, a.id);
  }
  assert.equal(contarPermisos('INSTRUCTOR', area('cobros'), ajustes).concedidos, 0);
  const cortesias = area('cobros').permisos.find(p => p.id === 'cortesias')!;
  assert.equal(cortesias.lo('RECEPCION', ajustes), false);
  assert.equal(cortesias.lo('RECEPCION', { ...ajustes, recepcionDaCortesias: true }), true);
  const transferir = area('equipo').permisos.find(p => p.id === 'transferir')!;
  assert.equal(transferir.lo('MANAGER', ajustes), false);
});
