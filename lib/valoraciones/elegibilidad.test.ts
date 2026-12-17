import test from 'node:test';
import assert from 'node:assert/strict';
import { ajustesDeValoracion, claveCombinacion, decidirPeticion, peticionAbierta, sinValoraciones, type SolicitudExistente } from './elegibilidad.ts';

const c = (tipo: string | null, prof: string | null, socio = 'ana') => ({ studioId: 'e1', socioId: socio, tipoClaseId: tipo, instructorId: prof });

// Simula lo que hace la base de datos: el UNIQUE de la combinación reclama la primera petición.
function recorrido(clases: [tipo: string, prof: string][]) {
  const filas = new Map<string, SolicitudExistente>();
  return clases.map(([tipo, prof]) => {
    const comb = c(tipo, prof);
    const clave = claveCombinacion(comb)!;
    const r = decidirPeticion({ estadoReserva: 'ASISTIDA', combinacion: comb, existente: filas.get(clave) ?? null });
    if (r.pedir) filas.set(clave, { estado: 'PENDIENTE' });
    return r.pedir;
  });
}

test('el ejemplo del encargo, en orden', () => {
  assert.deepEqual(recorrido([
    ['reformer', 'maria'], ['reformer', 'juana'], ['mat', 'juana'],
    ['mat', 'juana'], ['reformer', 'juana'], ['mat', 'maria'],
  ]), [true, true, true, false, false, true]);
});

test('solo se pide tras una asistencia efectiva', () => {
  for (const e of ['CONFIRMADA', 'NO_ASISTIO', 'CANCELADA', '', null, undefined]) {
    const r = decidirPeticion({ estadoReserva: e, combinacion: c('mat', 'juana'), existente: null });
    assert.deepEqual(r, { pedir: false, motivo: 'no-asistio' }, String(e));
  }
});

test('sin tipo de clase o sin profesional no se puede pedir', () => {
  assert.equal(decidirPeticion({ estadoReserva: 'ASISTIDA', combinacion: c(null, 'juana'), existente: null }).pedir, false);
  assert.equal(decidirPeticion({ estadoReserva: 'ASISTIDA', combinacion: c('mat', null), existente: null }).pedir, false);
});

test('ya pedida, ya valorada (también en el histórico) o descartada: no se vuelve a pedir en ningún canal', () => {
  const motivo = (estado: SolicitudExistente['estado']) => {
    const r = decidirPeticion({ estadoReserva: 'ASISTIDA', combinacion: c('mat', 'juana'), existente: { estado } });
    return r.pedir ? null : r.motivo;
  };
  assert.equal(motivo('PENDIENTE'), 'ya-pedida');
  assert.equal(motivo('VALORADA'), 'ya-valorada');
  assert.equal(motivo('DESCARTADA'), 'descartada');
});

test('cada cliente tiene sus combinaciones: lo de una no cuenta para otra', () => {
  assert.notEqual(claveCombinacion(c('mat', 'juana', 'ana')), claveCombinacion(c('mat', 'juana', 'bea')));
  assert.equal(claveCombinacion({ ...c('mat', 'juana'), studioId: 'e2' })!.startsWith('e2|'), true);
});

test('los ajustes: encendidos de serie, cada canal por separado y los dos apagados', () => {
  assert.deepEqual(ajustesDeValoracion(null), { pedirPorEmail: true, pedirEnApp: true });
  assert.deepEqual(ajustesDeValoracion({ pedir_valoracion_por_email: null, app_pide_valoracion: null }), { pedirPorEmail: true, pedirEnApp: true });
  assert.deepEqual(ajustesDeValoracion({ pedir_valoracion_por_email: false }), { pedirPorEmail: false, pedirEnApp: true });
  assert.deepEqual(ajustesDeValoracion({ app_pide_valoracion: false }), { pedirPorEmail: true, pedirEnApp: false });
  assert.equal(sinValoraciones(ajustesDeValoracion({ pedir_valoracion_por_email: false, app_pide_valoracion: false })), true);
  assert.equal(sinValoraciones(ajustesDeValoracion({ app_pide_valoracion: false })), false);
});

test('una petición abierta solo mientras es PENDIENTE y dentro de su ventana', () => {
  const H = 3600_000;
  const fin = Date.parse('2026-12-10T10:00:00Z');
  assert.equal(peticionAbierta({ estado: 'PENDIENTE', finClaseMs: fin }, fin + H, 24 * H), true);
  assert.equal(peticionAbierta({ estado: 'PENDIENTE', finClaseMs: fin }, fin + 25 * H, 24 * H), false);
  assert.equal(peticionAbierta({ estado: 'PENDIENTE', finClaseMs: fin }, fin - H, 24 * H), false);
  assert.equal(peticionAbierta({ estado: 'VALORADA', finClaseMs: fin }, fin + H, 24 * H), false);
  assert.equal(peticionAbierta({ estado: 'DESCARTADA', finClaseMs: fin }, fin + H, 24 * H), false);
});
