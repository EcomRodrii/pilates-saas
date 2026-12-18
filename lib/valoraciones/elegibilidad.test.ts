import test from 'node:test';
import assert from 'node:assert/strict';
import { ajustesConfirmados, ajustesDeValoracion, claveCombinacion, decidirEnvioCorreo, decidirPeticion, interpretarRegistro, peticionAbierta, sinValoraciones, type SolicitudExistente } from './elegibilidad.ts';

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

// ── Simulación de la fila única (lo que hace el UNIQUE + el candado) con datos sintéticos ──────────────
type Fila = { estado: SolicitudExistente['estado']; canal: 'APP' | 'CORREO'; sesion: string; correoEnviado: boolean };
function crearBd() {
  const filas = new Map<string, Fila>();
  const valoradasPorSesion = new Set<string>();
  return {
    filas,
    // INSERT … ON CONFLICT DO NOTHING: solo el primero gana.
    reclamar(comb: ReturnType<typeof c>, sesion: string, canal: 'APP' | 'CORREO') {
      const k = claveCombinacion(comb)!;
      if (filas.has(k)) return false;
      filas.set(k, { estado: 'PENDIENTE', canal, sesion, correoEnviado: false });
      return true;
    },
    // registrar_valoracion: todo o nada, serializado por la fila.
    registrar(comb: ReturnType<typeof c>, sesion: string, fallo = false) {
      const k = claveCombinacion(comb)!;
      const f = filas.get(k) ?? { estado: 'PENDIENTE' as const, canal: 'APP' as const, sesion, correoEnviado: false };
      if (valoradasPorSesion.has(k + sesion)) return { resultado: 'misma_sesion_ya_valorada' };
      if (f.estado === 'VALORADA') return { resultado: 'combinacion_ya_valorada' };
      if (fallo) throw new Error('fallo de persistencia'); // la transacción vuelve atrás: nada queda escrito
      filas.set(k, { ...f, estado: 'VALORADA', sesion });
      valoradasPorSesion.add(k + sesion);
      return { resultado: 'creada' };
    },
  };
}

test('dos clases de la MISMA combinación: solo se valora una, en cualquier orden y desde cualquier canal', () => {
  const bd = crearBd();
  const comb = c('mat', 'juana');
  assert.equal(bd.registrar(comb, 'ses-1').resultado, 'creada');
  assert.equal(bd.registrar(comb, 'ses-2').resultado, 'combinacion_ya_valorada');
  assert.equal(bd.registrar(comb, 'ses-1').resultado, 'misma_sesion_ya_valorada'); // reenviar la misma: no duplica
  assert.equal(bd.registrar(c('mat', 'maria'), 'ses-3').resultado, 'creada'); // otra combinación sí
  assert.equal(decidirPeticion({ estadoReserva: 'ASISTIDA', combinacion: comb, existente: bd.filas.get(claveCombinacion(comb)!)! }).pedir, false);
});

test('carrera app/Resend por la misma clase: un solo ganador y el perdedor no distribuye', () => {
  const bd = crearBd();
  const comb = c('reformer', 'maria');
  const app = bd.reclamar(comb, 'ses-1', 'APP');
  const correo = bd.reclamar(comb, 'ses-1', 'CORREO');
  assert.deepEqual([app, correo], [true, false]);
  const fila = bd.filas.get(claveCombinacion(comb)!)!;
  // La app la creó: la distribuye la app, el correo NO se envía.
  assert.deepEqual(decidirEnvioCorreo({ solicitud: fila, ajustes: ajustesDeValoracion(null) }), { enviar: false, motivo: 'distribuye-la-app' });
});

test('el correo solo sale si la creó el barrido y sigue vigente al enviar', () => {
  const ok = { estado: 'PENDIENTE' as const, canal: 'CORREO' as const, correoEnviado: false };
  const todos = ajustesDeValoracion(null);
  assert.deepEqual(decidirEnvioCorreo({ solicitud: ok, ajustes: todos }), { enviar: true });
  assert.deepEqual(decidirEnvioCorreo({ solicitud: { ...ok, estado: 'VALORADA' }, ajustes: todos }), { enviar: false, motivo: 'no-pendiente' });
  assert.deepEqual(decidirEnvioCorreo({ solicitud: { ...ok, estado: 'DESCARTADA' }, ajustes: todos }), { enviar: false, motivo: 'no-pendiente' });
  assert.deepEqual(decidirEnvioCorreo({ solicitud: { ...ok, correoEnviado: true }, ajustes: todos }), { enviar: false, motivo: 'ya-enviado' });
  assert.deepEqual(decidirEnvioCorreo({ solicitud: ok, ajustes: ajustesDeValoracion({ pedir_valoracion_por_email: false }) }), { enviar: false, motivo: 'correo-apagado' });
  assert.deepEqual(decidirEnvioCorreo({ solicitud: null, ajustes: todos }), { enviar: false, motivo: 'sin-peticion' });
});

test('fallo de persistencia: nada queda a medias ni se da por guardado', () => {
  const bd = crearBd();
  const comb = c('mat', 'juana');
  bd.reclamar(comb, 'ses-1', 'CORREO');
  assert.throws(() => bd.registrar(comb, 'ses-1', true));
  assert.equal(bd.filas.get(claveCombinacion(comb)!)!.estado, 'PENDIENTE'); // sigue pendiente: se puede reintentar
  assert.equal(bd.registrar(comb, 'ses-1').resultado, 'creada');
  // Y la capa de servidor trata cualquier error o respuesta rara como error, nunca como guardada.
  assert.equal(interpretarRegistro(null, { message: 'x' }), 'error');
  assert.equal(interpretarRegistro({ resultado: 'otra' }, null), 'error');
  assert.equal(interpretarRegistro(null, null), 'error');
  assert.equal(interpretarRegistro({ resultado: 'creada' }, null), 'creada');
  assert.equal(interpretarRegistro({ resultado: 'combinacion_ya_valorada' }, null), 'combinacion-ya-valorada');
  assert.equal(interpretarRegistro({ resultado: 'misma_sesion_ya_valorada' }, null), 'misma-sesion-ya-valorada');
});

test('una lectura fallida de ajustes no equivale a correo activado', () => {
  assert.equal(ajustesConfirmados(null, { message: 'timeout' }), null);
  assert.equal(ajustesConfirmados({ pedir_valoracion_por_email: true }, { message: 'x' }), null);
  assert.equal(ajustesConfirmados(null, null), null);
  assert.deepEqual(ajustesConfirmados({ pedir_valoracion_por_email: true }, null), { pedirPorEmail: true, pedirEnApp: true });
  const ok = { estado: 'PENDIENTE' as const, canal: 'CORREO' as const, correoEnviado: false };
  assert.deepEqual(decidirEnvioCorreo({ solicitud: ok, ajustes: null }), { enviar: false, motivo: 'ajustes-no-confirmados' });
});
