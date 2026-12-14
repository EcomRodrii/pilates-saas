// Los escenarios de aceptación del 14-dic-2026, de extremo a extremo sobre la lógica pura (ruta + motor + ayudas).
// Lo que depende de pantalla, base de datos o dispositivo no se prueba aquí: ver docs/activacion-adopcion.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rutaPuestaEnMarcha, type DatosRuta } from '../guia/ruta-puesta-en-marcha.ts';
import { detectarBloqueo, madurez, RECOMENDACIONES, recomendar, type SenalesEstudio, type UsoEstudio } from './motor.ts';
import { ayudaQueToca } from './ayudas.ts';
import { decidirEnvio } from './recuperacion.ts';

const hitos = { cuenta: true, estudioCreado: true, datosBasicos: true };
const vacia: DatosRuta = { estudio: false, salas: false, instructoras: false, tipos: false, horario: false, tarifas: false, cobros: false, marca: false, alumnas: false, primeraReserva: false, ...hitos };
const todo: DatosRuta = { ...vacia, estudio: true, salas: true, instructoras: true, tipos: true, horario: true, tarifas: true, cobros: true, marca: true, alumnas: true, primeraReserva: true };
const AHORA = '2026-12-14T10:00:00Z';
const senales = (p: Partial<SenalesEstudio>): SenalesEstudio => ({
  hoy: '2026-12-14', ahora: AHORA, creadoEn: '2026-11-20T10:00:00Z', altaNueva: true, datosBasicos: true, salas: false, instructoras: false,
  tipos: false, clasesProgramadas: false, tarifas: false, cobrosOnline: false, clientas: false, marcaPersonalizada: false, enlaceCompartido: false,
  reservasTotal: 0, reservas30d: 0, ultimaAccion: '2026-12-12T10:00:00Z', funcionesUsadas: [], ...p,
});
const uso: UsoEstudio = { clasesLlenasSinEspera: null, cancelacionesTardias30d: null, politicaCancelacionPuesta: null, instructoras: 1, sustitucionesAutomaticas: null, cobrosManuales30d: null, cobrosAutomaticosActivos: null, clasesSinImagen: 0 };

test('estudio recién registrado: ≥ 3 tareas ya hechas, reales, y la siguiente es la que toca', () => {
  const r = rutaPuestaEnMarcha(vacia);
  assert.ok(r.hechos >= 3);
  assert.deepEqual(r.pasos.filter(p => p.estado === 'hecho').map(p => p.id), ['cuenta', 'estudio-creado', 'datos-basicos']);
  assert.equal(r.terminada, false);
});

test('parcialmente configurado: progreso real, el siguiente respeta las dependencias', () => {
  const r = rutaPuestaEnMarcha({ ...vacia, estudio: true, salas: true });
  assert.equal(r.hechos, 5);
  assert.equal(r.ahora?.id, 'instructoras');
  assert.equal(r.pasos.find(p => p.id === 'horario')?.estado, 'bloqueado');
});

test('recién llegado al 100 %: la guía sigue completa y con todo el historial; no hay vuelta atrás', () => {
  const r = rutaPuestaEnMarcha(todo);
  assert.equal(r.terminada, true);
  assert.equal(r.hechos, r.total);
  assert.equal(r.pasos.filter(p => p.estado === 'hecho').length, r.total);
  // Y completar la guía no es estar activado: sin reserva real el estudio solo está preparado.
  assert.equal(madurez(senales({ salas: true, instructoras: true, tipos: true, clasesProgramadas: true })).madurez, 'preparado');
});

test('estudio antiguo (no es del alta nueva): ni bloqueo ni correo de recuperación', () => {
  const s = senales({ altaNueva: false, ultimaAccion: '2026-10-01T10:00:00Z' });
  assert.equal(detectarBloqueo(s), null);
  assert.equal(detectarBloqueo(s, { sinInactividad: true }), null);
});

test('estudio consolidado que vuelve a su guía: sigue operativo, sin acompañamiento de principiante', () => {
  const s = senales({ salas: true, instructoras: true, tipos: true, clasesProgramadas: true, reservasTotal: 80, reservas30d: 30, ultimaAccion: '2026-12-13T10:00:00Z' });
  assert.equal(madurez(s).madurez, 'operativo');
  assert.equal(detectarBloqueo({ ...s, ultimaAccion: '2026-12-01T10:00:00Z' }), null);
  assert.equal(rutaPuestaEnMarcha(todo).terminada, true); // la guía se puede repasar cuando quiera
});

test('roles: cada uno ve su experiencia', () => {
  const base = { pathname: '/productos', tab: null, aprendido: [], uso: {} };
  assert.ok(ayudaQueToca({ ...base, rol: 'PROPIETARIO' }));
  assert.ok(ayudaQueToca({ ...base, rol: 'MANAGER' }));
  assert.equal(ayudaQueToca({ ...base, rol: 'RECEPCION' }), null);
  assert.equal(ayudaQueToca({ ...base, rol: 'INSTRUCTOR' }), null);
  const ctx = { disponible: new Set(RECOMENDACIONES.map(r => r.requiere)) };
  const s = senales({ clasesProgramadas: true, reservasTotal: 3, marcaPersonalizada: true, enlaceCompartido: false });
  assert.equal(recomendar(s, uso, { ...ctx, rol: 'PROPIETARIO' }, [])[0]?.id, 'compartir-enlace');
  assert.deepEqual(recomendar(s, uso, { ...ctx, rol: 'INSTRUCTOR' }, []), []);
});

test('modelos de negocio: cobrar en el estudio no bloquea ni se recomienda Stripe sin motivo', () => {
  const r = rutaPuestaEnMarcha({ ...todo, cobros: false, saltados: ['cobros'] });
  assert.equal(r.pasos.find(p => p.id === 'cobros')?.nivel, 'opcional');
  assert.equal(r.listoParaAbrir, true);
  const s = senales({ clasesProgramadas: true, reservasTotal: 3, marcaPersonalizada: true, enlaceCompartido: true });
  assert.equal(recomendar(s, uso, { disponible: new Set(RECOMENDACIONES.map(x => x.requiere)), rol: 'PROPIETARIO' }, []).length, 0);
});

test('persistencia entre sesiones y dispositivos: lo cerrado no vuelve y lo desconocido espera', () => {
  const ctx = { disponible: new Set(RECOMENDACIONES.map(r => r.requiere)), rol: 'PROPIETARIO' as const };
  const s = senales({ clasesProgramadas: true, reservasTotal: 3, marcaPersonalizada: true, enlaceCompartido: false });
  assert.equal(recomendar(s, uso, ctx, [{ id: 'compartir-enlace', descartadaEn: '2026-12-13' }]).length, 0);
  assert.equal(ayudaQueToca({ pathname: '/calendario', tab: null, rol: 'PROPIETARIO', aprendido: null, uso: {} }), null);
});

test('recuperación: nada sale con el interruptor apagado, y con el estudio de vuelta se cancela', () => {
  const s = senales({ salas: true, instructoras: true, tipos: true, ultimaAccion: '2026-12-12T10:00:00Z' });
  const b = detectarBloqueo(s)!;
  assert.equal(b.tipo, 'sin_primera_clase');
  const d = { tipo: b.tipo, ahora: new Date('2026-12-14T10:00:00Z'), pausado: false, tieneCorreo: true, previos: [] };
  assert.deepEqual(decidirEnvio({ ...d, global: false }), { accion: 'no', razon: 'apagado' });
  assert.deepEqual(decidirEnvio({ ...d, global: true }), { accion: 'enviar' });
  assert.equal(detectarBloqueo({ ...s, ultimaAccion: '2026-12-14T09:30:00Z' }), null); // volvió: ya no hay bloqueo
});
