// Se pasa lista desde una hora antes: puede haber gente marcada «Vino» en una clase que aún no ha empezado. Aquí corren
// las funciones de verdad contra tablas en memoria. Lo que hacen las funciones de la base se prueba en `supabase/tests`.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { montarPostgrest, type Fila } from '../test/postgrest-en-memoria.ts';

const DENTRO_DE_MEDIA_HORA = new Date(Date.now() + 30 * 60_000).toISOString();
const ESTUDIO = 'st-ficticio';
const llamadas: string[] = [];
const reserva = (id: string, estado: string): Fila => ({ id, studio_id: ESTUDIO, sesion_id: 'c1', socio_id: `s-${id}`, estado });

/** Como la función de la base: pasa a CANCELADA lo que esté en esos estados y dice qué ha hecho con cada una. */
const cancelaLasQueEsten = (estados: string[]) => tablas.reservas.filter((r) => estados.includes(String(r.estado))).map((r) => {
  const estado_previo = r.estado;
  r.estado = 'CANCELADA';
  return { reserva_id: r.id, socio_id: r.socio_id, estado_previo, bono: 'DEVUELTO', recuperacion_restituida: false, penalizacion: null };
});
let alCancelarLasActivas = () => {};
const tablas = montarPostgrest({
  socios: [{ id: 's-r1', studio_id: ESTUDIO, auth_user_id: 'u1', nombre: 'Ana Ficticia' }], reservas: [], sesiones: [], suscripciones: [],
}, {
  cancelar_reservas_de_sesion: () => { llamadas.push('activas'); alCancelarLasActivas(); return cancelaLasQueEsten(['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION']); },
  corregir_asistencias_de_sesion_cancelada: () => { llamadas.push('asistencias'); return cancelaLasQueEsten(['ASISTIDA', 'NO_ASISTIO']); },
  cancelar_reserva_plaza: () => { llamadas.push('cancelar_reserva_plaza'); return []; },
});
const enMemoria = globalThis.fetch;
/** La tabla cuya lectura falla. */
let falla = '';
/** Lo que pasa justo después de marcar la clase como cancelada, con sus reservas aún vivas. */
let alMarcarLaClase = () => {};
globalThis.fetch = async (e: string | URL | Request, i?: RequestInit) => {
  const url = String(e instanceof Request ? e.url : e);
  if (falla && url.includes(`/${falla}?`)) return Response.json({ message: 'no se pudo leer' }, { status: 400 });
  const res = await enMemoria(e, i);
  if (i?.method === 'PATCH' && url.includes('/sesiones?')) alMarcarLaClase();
  return res;
};

beforeEach(() => {
  falla = '';
  llamadas.length = 0;
  alCancelarLasActivas = () => {};
  alMarcarLaClase = () => {};
  tablas.sesiones.splice(0, 9, { id: 'c1', studio_id: ESTUDIO, inicio: DENTRO_DE_MEDIA_HORA, cancelada: false });
  tablas.reservas.splice(0, 9);
});

const { cancelarReservaPublica, cancelarReservasDeSesion, cancelarSesionPorMinimoNoAlcanzado } = await import('../db/supabase-data-admin.ts');
const { getSupabaseAdmin } = await import('../db/supabase-admin.ts');
const estados = () => Object.fromEntries(tablas.reservas.map((r) => [r.id, r.estado]));

// ── Quien ya ha venido no se quita la clase ─────────────────────

const cancelar = () => cancelarReservaPublica({ studioId: ESTUDIO, reservaId: 'r1', socioId: 's-r1', authUserId: 'u1' });

test('la clienta no puede cancelar una clase a la que el estudio ya ha anotado que ha venido', async () => {
  tablas.reservas.push(reserva('r1', 'ASISTIDA'));
  const r = await cancelar();
  assert.ok('error' in r && /ya ha anotado que has venido/.test(String(r.error)), JSON.stringify(r));
  assert.deepEqual(llamadas, []);
});

test('si no se puede leer su reserva o su clase, no se cancela a ciegas', async () => {
  tablas.reservas.push(reserva('r1', 'CONFIRMADA'));
  for (const tabla of ['reservas', 'sesiones']) {
    falla = tabla;
    const r = await cancelar();
    assert.ok('error' in r && /No hemos podido comprobar tu reserva/.test(String(r.error)), `${tabla}: ${JSON.stringify(r)}`);
  }
  assert.deepEqual(llamadas, []);
});

test('deshecho el «Vino», vuelve a poder cancelarla', async () => {
  tablas.reservas.push(reserva('r1', 'ASISTIDA'));
  await cancelar();
  tablas.reservas[0].estado = 'CONFIRMADA';
  await cancelar().catch(() => {}); // Lo que pasa después de llamar a la base no es de esta prueba.
  assert.deepEqual(llamadas, ['cancelar_reserva_plaza']);
});

// ── «Vino» justo mientras el mínimo de asistentes cancela la clase ─────────────────────

const cancelarClase = (motivo: 'minimo_asistentes' | 'estudio_cancela_clase') =>
  cancelarReservasDeSesion(getSupabaseAdmin()!, { studioId: ESTUDIO, sesionId: 'c1', tipoClaseId: null, motivo });

test('quien llega mientras se cancela no se queda «asistida» en una clase que no se da: se corrige, se le avisa y recupera su sesión', async () => {
  tablas.reservas.push(reserva('r1', 'CONFIRMADA'), reserva('r2', 'CONFIRMADA'));
  alCancelarLasActivas = () => { tablas.reservas[0].estado = 'ASISTIDA'; };
  const r = await cancelarClase('minimo_asistentes');
  assert.ok(r.ok);
  assert.deepEqual(estados(), { r1: 'CANCELADA', r2: 'CANCELADA' });
  // `confirmadas` es a quién se le escribe, y `devueltoPorSocia` lo que se le dice de su sesión.
  assert.deepEqual(r.confirmadas.map((c) => c.reservaId).sort(), ['r1', 'r2']);
  assert.equal(r.devueltoPorSocia.get('s-r1'), true);
});

test('también si era la única apuntada: la clase entera, de principio a fin', async () => {
  tablas.reservas.push(reserva('r1', 'CONFIRMADA'));
  alMarcarLaClase = () => { tablas.reservas[0].estado = 'ASISTIDA'; };
  const r = await cancelarSesionPorMinimoNoAlcanzado({ studioId: ESTUDIO, sesionId: 'c1' });
  assert.ok('ok' in r, JSON.stringify(r));
  assert.equal(tablas.sesiones[0].cancelada, true);
  assert.deepEqual(estados(), { r1: 'CANCELADA' });
});

test('si nadie ha llegado, el mínimo no toca los «No vino», como hasta ahora', async () => {
  tablas.reservas.push(reserva('r1', 'CONFIRMADA'), reserva('r2', 'NO_ASISTIO'));
  await cancelarClase('minimo_asistentes');
  assert.deepEqual(estados(), { r1: 'CANCELADA', r2: 'NO_ASISTIO' });
  assert.deepEqual(llamadas, ['activas']);
});

test('las demás cancelaciones siguen pidiendo la corrección a propósito', async () => {
  tablas.reservas.push(reserva('r1', 'ASISTIDA'));
  await cancelarClase('estudio_cancela_clase');
  assert.deepEqual(estados(), { r1: 'ASISTIDA' });
  assert.deepEqual(llamadas, ['activas']);
});
