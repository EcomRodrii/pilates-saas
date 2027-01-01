import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manejadorValoraciones, procesarValoracionesEstudio } from './valoraciones.ts';

// Reanudación de `valoraciones-estudio` con un `step` falso que reproduce la memoización de Inngest:
// los pasos sembrados NO se ejecutan (devuelven lo guardado); los demás solo se anotan. Sin base de datos,
// sin Resend y sin envíos: lo que se prueba es qué pasos corren al reanudar tras un envío parcial.
type Paso = { id: string; ejecutado: boolean };
function stepConMemoria(sembrados: Record<string, unknown>) {
  const pasos: Paso[] = [];
  const step = {
    run: async (id: string, _fn: () => unknown) => {
      if (id in sembrados) { pasos.push({ id, ejecutado: false }); return sembrados[id]; }
      pasos.push({ id, ejecutado: true });
      return undefined;
    },
  };
  return { step, pasos };
}
const fn = (procesarValoracionesEstudio as unknown as { fn: (ctx: { event: unknown; step: unknown }) => Promise<Record<string, number>> }).fn;
const evento = { data: { studioId: 'st-1', nowISO: '2026-12-20T12:00:00.000Z' } };
const clase = { id: 'c1', inicio: '2026-12-20T10:00:00.000Z', tipo_clase_id: 't1', instructor_id: 'i1' };
const marca = { nombre: 'Estudio', colorPrimario: '#000', logoUrl: null };
const datos = { claseNombre: 'Reformer', marca, replyTo: null };
const ajustes = { pedirPorEmail: true, pedirEnApp: true };
const alumna = (id: string, extra: Record<string, unknown> = {}) => ({ socio_id: id, reserva_id: `r-${id}`, conCuenta: false, tieneEmail: true, solicitudId: `sol-${id}`, ...extra });

test('tras un envío parcial solo se reintentan las alumnas sin envío memorizado', async () => {
  assert.equal(typeof fn, 'function');
  const { step, pasos } = stepConMemoria({
    'clases-terminadas': [clase],
    'pedir-c1': { pedida: true, lista: [alumna('s1'), alumna('s2'), alumna('s3', { tieneEmail: false })], ajustes, datos },
    'valorar-inapp-c1': { creadas: 0, conAviso: [] },
    'valoracion-email-activo-c1': true,
    'valorar-c1-s1': true, // ya enviado antes de la caída
  });
  const salida = await fn({ event: evento, step });
  const envios = pasos.filter(p => p.id.startsWith('valorar-c1-'));
  assert.deepEqual(envios, [{ id: 'valorar-c1-s1', ejecutado: false }, { id: 'valorar-c1-s2', ejecutado: true }],
    's1 no se reejecuta (no hay aviso duplicado), s2 sí, s3 no tiene email y no genera paso');
  assert.equal(pasos.find(p => p.id === 'pedir-c1')?.ejecutado, false, 'la clase no se vuelve a marcar como pedida');
  assert.equal(salida.emailsEnviados, 1, 'solo cuenta el envío memorizado; el reintento de s2 lo decide su paso');
});

test('quien ya recibe el aviso en el móvil no recibe además el correo', async () => {
  const { step, pasos } = stepConMemoria({
    'clases-terminadas': [clase],
    'pedir-c1': { pedida: true, lista: [alumna('s1', { conCuenta: true }), alumna('s2')], ajustes, datos },
    'valorar-inapp-c1': { creadas: 1, conAviso: ['s1'] },
    'valoracion-email-activo-c1': true,
  });
  await fn({ event: evento, step });
  assert.deepEqual(pasos.filter(p => p.id.startsWith('valorar-c1-')).map(p => p.id), ['valorar-c1-s2']);
});

test('con el correo apagado por el estudio no se crea ningún paso de envío', async () => {
  const { step, pasos } = stepConMemoria({
    'clases-terminadas': [clase],
    'pedir-c1': { pedida: true, lista: [alumna('s1'), alumna('s2')], ajustes: { pedirPorEmail: false, pedirEnApp: true }, datos },
    'valorar-inapp-c1': { creadas: 0, conAviso: [] },
    'valoracion-email-activo-c1': false,
  });
  await fn({ event: evento, step });
  assert.equal(pasos.filter(p => p.id.startsWith('valorar-c1-')).length, 0);
});

test('reanuda un resultado ANTIGUO de pedir-* (con email y nombre) sin perder ni duplicar envíos', async () => {
  const antigua = (id: string, email: string | null) => ({ socio_id: id, reserva_id: `r-${id}`, nombre: 'Nombre Ficticio', email, conCuenta: false, authUserId: null, solicitudId: `sol-${id}` });
  const { step, pasos } = stepConMemoria({
    'clases-terminadas': [clase],
    'pedir-c1': { pedida: true, lista: [antigua('s1', 'a@example.test'), antigua('s2', 'b@example.test'), antigua('s3', null)], ajustes, datos: { ...datos, instructorNombre: 'Instructora Ficticia' } },
    'valorar-inapp-c1': { creadas: 0, conAviso: [] },
    'valoracion-email-activo-c1': true,
    'valorar-c1-s1': true,
  });
  await fn({ event: evento, step });
  assert.deepEqual(pasos.filter(p => p.id.startsWith('valorar-c1-')),
    [{ id: 'valorar-c1-s1', ejecutado: false }, { id: 'valorar-c1-s2', ejecutado: true }]);
});

test('una clase ya pedida y sin alumnas no genera pasos de envío ni de aviso', async () => {
  const { step, pasos } = stepConMemoria({
    'clases-terminadas': [clase],
    'pedir-c1': { pedida: false, lista: [], datos: null },
  });
  const salida = await fn({ event: evento, step });
  assert.equal(pasos.filter(p => p.id.startsWith('valorar')).length, 0);
  assert.equal(salida.clasesPedidas, 0);
});

test('la cola interna ejecuta el mismo flujo: mismos pasos, mismo orden y mismo resultado', async () => {
  const sembrados = () => ({
    'clases-terminadas': [clase],
    'pedir-c1': { pedida: true, lista: [alumna('s1'), alumna('s2')], ajustes, datos },
    'valorar-inapp-c1': { creadas: 0, conAviso: [] },
    'valoracion-email-activo-c1': true,
    'valorar-c1-s1': true,
  });
  const viejo = stepConMemoria(sembrados()), nuevo = stepConMemoria(sembrados());
  const salida = await fn({ event: evento, step: viejo.step });
  const porCola = await manejadorValoraciones.ejecutar({ ...evento.data, nowISO: new Date().toISOString() }, nuevo.step as never);
  assert.deepEqual(nuevo.pasos, viejo.pasos);
  assert.deepEqual(porCola, salida);
});
