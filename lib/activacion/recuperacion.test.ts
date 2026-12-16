import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { TIPOS_BLOQUEO } from './motor.ts';
import {
  canalesDisponibles, decidirEnvio, estadoDeEventoResend, horaEnMadrid, metricasRecuperacion, resolucionDe, type CasoPrevio,
} from './recuperacion.ts';

const LUN_11H = new Date('2026-12-14T10:00:00Z'); // 11:00 Madrid, lunes
const base = { tipo: 'sin_primera_clase' as const, ahora: LUN_11H, global: true, pausado: false, tieneCorreo: true, previos: [] as CasoPrevio[] };

test('hora de Madrid, con horario de invierno y de verano', () => {
  assert.deepEqual(horaEnMadrid(LUN_11H), { hora: 11, dia: 1, fecha: '2026-12-14' });
  assert.equal(horaEnMadrid(new Date('2026-07-01T10:00:00Z')).hora, 12);
});

test('interruptor global apagado, estudio pausado o sin correo: no se envía', () => {
  assert.deepEqual(decidirEnvio({ ...base, global: false }), { accion: 'no', razon: 'apagado' });
  assert.deepEqual(decidirEnvio({ ...base, pausado: true }), { accion: 'no', razon: 'pausado' });
  assert.deepEqual(decidirEnvio({ ...base, tieneCorreo: false }), { accion: 'no', razon: 'sin_correo' });
  assert.deepEqual(decidirEnvio(base), { accion: 'enviar' });
});

test('horas y días: se espera, no se descarta', () => {
  assert.deepEqual(decidirEnvio({ ...base, ahora: new Date('2026-12-14T05:00:00Z') }), { accion: 'esperar', razon: 'fuera_de_hora' }); // 06:00
  assert.deepEqual(decidirEnvio({ ...base, ahora: new Date('2026-12-14T19:30:00Z') }), { accion: 'esperar', razon: 'fuera_de_hora' }); // 20:30
  assert.deepEqual(decidirEnvio({ ...base, ahora: new Date('2026-12-13T10:00:00Z') }), { accion: 'esperar', razon: 'fin_de_semana' });
});

test('no se repite el mismo mensaje ni se manda más de uno por semana', () => {
  const previo: CasoPrevio = { tipo: 'sin_primera_clase', canal: 'email', estado: 'enviado', creadoEn: '2026-11-01T10:00:00Z' };
  assert.deepEqual(decidirEnvio({ ...base, previos: [previo] }), { accion: 'no', razon: 'repetido' });
  const otro: CasoPrevio = { ...previo, tipo: 'sin_bases', creadoEn: '2026-12-10T10:00:00Z' };
  assert.deepEqual(decidirEnvio({ ...base, previos: [otro] }), { accion: 'esperar', razon: 'frecuencia' });
  assert.deepEqual(decidirEnvio({ ...base, previos: [{ ...otro, creadoEn: '2026-12-01T10:00:00Z' }] }), { accion: 'enviar' });
  // Un caso cancelado no cuenta como mensaje enviado.
  assert.deepEqual(decidirEnvio({ ...base, previos: [{ ...previo, estado: 'cancelado' }] }), { accion: 'enviar' });
});

test('la gestión manual manda: cerrada y contactada no se tocan, aplazada espera', () => {
  const c: CasoPrevio = { tipo: 'sin_bases', canal: 'email', estado: 'cancelado', creadoEn: '2026-12-01T10:00:00Z' };
  assert.deepEqual(decidirEnvio({ ...base, previos: [{ ...c, gestion: 'cerrada' }] }), { accion: 'no', razon: 'gestionado' });
  assert.deepEqual(decidirEnvio({ ...base, previos: [{ ...c, gestion: 'contactada' }] }), { accion: 'no', razon: 'gestionado' });
  assert.deepEqual(decidirEnvio({ ...base, previos: [{ ...c, gestion: 'aplazada', aplazadaHasta: '2026-12-20' }] }), { accion: 'esperar', razon: 'aplazada' });
  assert.deepEqual(decidirEnvio({ ...base, previos: [{ ...c, gestion: 'aplazada', aplazadaHasta: '2026-12-13' }] }), { accion: 'enviar' });
});

test('WhatsApp solo con todo; sin ello, correo y sin error', () => {
  const todo = { telefonoValido: true, consentimientoWhatsapp: true, canalPlataforma: true, plantillaAprobada: true };
  assert.deepEqual(canalesDisponibles(todo), ['email', 'whatsapp']);
  for (const k of Object.keys(todo) as (keyof typeof todo)[]) assert.deepEqual(canalesDisponibles({ ...todo, [k]: false }), ['email'], k);
});

test('resolución: tarea hecha, volvió, o sigue igual', () => {
  assert.equal(resolucionDe({ enviadoEn: '2026-12-10T10:00:00Z', ultimaAccion: '2026-12-09T10:00:00Z', sigueBloqueado: false }), 'tarea_hecha');
  assert.equal(resolucionDe({ enviadoEn: '2026-12-10T10:00:00Z', ultimaAccion: '2026-12-11T10:00:00Z', sigueBloqueado: true }), 'volvio');
  assert.equal(resolucionDe({ enviadoEn: '2026-12-10T10:00:00Z', ultimaAccion: '2026-12-09T10:00:00Z', sigueBloqueado: true }), null);
  assert.equal(resolucionDe({ enviadoEn: null, ultimaAccion: null, sigueBloqueado: true }), null);
});

test('eventos de Resend → estado de entrega', () => {
  assert.deepEqual(estadoDeEventoResend({ type: 'email.delivered', data: { email_id: 'a' } }), { mensajeId: 'a', estado: 'entregado' });
  assert.deepEqual(estadoDeEventoResend({ type: 'email.bounced', data: { email_id: 'a' } }), { mensajeId: 'a', estado: 'fallido' });
  assert.equal(estadoDeEventoResend({ type: 'email.opened', data: { email_id: 'a' } }), null);
  assert.equal(estadoDeEventoResend({ type: 'email.delivered', data: {} }), null);
  assert.equal(estadoDeEventoResend(null), null);
});

test('métricas: sin envíos es «—» (null), nunca 0 %', () => {
  assert.equal(metricasRecuperacion([]).reengagementPct, null);
  const m = metricasRecuperacion([
    { tipo: 'sin_bases', canal: 'email', estado: 'entregado', enviadoEn: '2026-12-10T10:00:00Z', resueltoEn: '2026-12-10T22:00:00Z', resolucion: 'volvio' },
    { tipo: 'sin_bases', canal: 'email', estado: 'enviado', enviadoEn: '2026-12-10T10:00:00Z', resueltoEn: null, resolucion: null },
    { tipo: 'sin_reservas', canal: 'email', estado: 'fallido', enviadoEn: null, resueltoEn: null, resolucion: null },
  ]);
  assert.equal(m.enviados, 2); assert.equal(m.recuperados, 1);
  assert.equal(m.reengagementPct, 50); assert.equal(m.horasMediasHastaRecuperar, 12);
  assert.deepEqual(m.porTipo.sin_bases, { enviados: 2, recuperados: 1 });
});

test('la migración: lista de bloqueos igual a la de TypeScript, tablas cerradas y interruptor apagado', () => {
  const f = readdirSync('supabase/migrations').find(x => x.endsWith('_recuperacion_estudios.sql'))!;
  const sql = readFileSync(`supabase/migrations/${f}`, 'utf8');
  const lista = [...(sql.match(/tipo_bloqueo in \(([^)]*)\)/)?.[1].matchAll(/'([a-z_]+)'/g) ?? [])].map(m => m[1]);
  assert.deepEqual(lista, [...TIPOS_BLOQUEO]);
  for (const t of ['recuperacion_casos', 'recuperacion_pausas']) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`));
    assert.match(sql, new RegExp(`create policy exige_doble_factor on public\\.${t} as restrictive`));
  }
  assert.match(sql, /'recuperacion_automatica', '\{"activa": false\}'/);
  assert.match(sql, /revoke execute on function public\.senales_recuperacion\(text\) from authenticated/);
  assert.match(sql, /grant execute on function public\.senales_recuperacion\(text\) to service_role/);
  assert.doesNotMatch(sql, /grant [^;]*to (anon|authenticated)/);
});

import { leerAccionRecuperacion } from './recuperacion.ts';
test('acciones de /interno: formas cerradas y plazos acotados', () => {
  const id = '3f0c1c6e-6a52-4e37-9d2e-0a8f4f0b1c11';
  assert.deepEqual(leerAccionRecuperacion({ accion: 'interruptor', activar: true }), { accion: 'interruptor', activar: true });
  assert.equal(leerAccionRecuperacion({ accion: 'interruptor', activar: 'si' }), null);
  assert.equal(leerAccionRecuperacion({ accion: 'pausar', studioId: '', pausar: true }), null);
  assert.equal(leerAccionRecuperacion({ accion: 'gestionar', id: 'x', gestion: 'cerrada' }), null);
  assert.equal(leerAccionRecuperacion({ accion: 'gestionar', id, gestion: 'borrar' }), null);
  assert.deepEqual(leerAccionRecuperacion({ accion: 'gestionar', id, gestion: 'cerrada' }), { accion: 'gestionar', id, gestion: 'cerrada' });
  assert.equal((leerAccionRecuperacion({ accion: 'gestionar', id, gestion: 'aplazada', dias: 999 }) as { dias: number }).dias, 30);
  assert.equal((leerAccionRecuperacion({ accion: 'gestionar', id, gestion: 'aplazada' }) as { dias: number }).dias, 7);
});

import { correoRecuperacion } from '../emails/tentare/recuperacion.ts';
test('el correo es contextual, con enlace directo y vía de soporte, sin tono de vigilancia', () => {
  for (const tipo of TIPOS_BLOQUEO) {
    const c = correoRecuperacion({ tipo, estudioNombre: 'Estudio Luna', urlDirecta: 'https://app.example.com/calendario?nueva=1' });
    assert.match(c.asunto, /Estudio Luna/);
    assert.ok(c.html.includes('https://app.example.com/calendario?nueva=1'), tipo);
    assert.match(c.html, /mailto:/);
    assert.doesNotMatch(c.html, /hemos visto|hemos detectado|llevas \d+ (horas|días) sin/i);
  }
});
