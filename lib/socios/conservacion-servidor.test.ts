// Las rutas de servidor de la conservación (#3438): apagadas, con el rol comprobado y filtrando lo que la RLS no cubre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CONSERVACION_ACTIVA, filtrarConservacion } from './conservacion-acceso.ts';
import { accionConservacion, accionInterna } from './conservacion-servidor.ts';

function base(bloqueos: { fila_id: string; clase: string; roles: string[] }[] = [], error: string | null = null, cubierta: string | null = null) {
  const llamadas: [string, Record<string, unknown>][] = [];
  const consulta = { select: () => consulta, eq: () => consulta, is: () => consulta, or: () => consulta,
    in: async () => (error ? { data: null, error: { message: error } } : { data: bloqueos, error: null }) };
  const admin = {
    from: () => { llamadas.push(['from', {}]); return consulta; },
    rpc: async (n: string, a: Record<string, unknown>) => {
      llamadas.push([n, a]);
      if (error) return { data: null, error: { message: error } };
      return { data: n === 'excepcion_terceros_vigente' ? cubierta : 1, error: null };
    },
  };
  return { admin: admin as unknown as SupabaseClient, llamadas };
}
const PROPIETARIA = { rol: 'PROPIETARIO', studioId: 'a', userId: 'u1' };
const FILAS = [{ id: 'f' }, { id: 'b' }, { id: 'libre' }];
const BLOQUEOS = [{ fila_id: 'f', clase: 'fiscal', roles: ['PROPIETARIO'] }, { fila_id: 'b', clase: 'bloqueado', roles: ['PROPIETARIO'] }];
const ids = async (rol: string | null) => (await filtrarConservacion(base(BLOQUEOS).admin, 'a', 'recibos', FILAS, rol, true)).map((x) => x.id);

test('apagada: no consulta, no filtra y las rutas contestan 404', async () => {
  assert.equal(CONSERVACION_ACTIVA, false);
  const b = base(BLOQUEOS);
  assert.deepEqual(await filtrarConservacion(b.admin, 'a', 'recibos', FILAS, 'RECEPCION'), FILAS);
  assert.equal((await accionConservacion(b.admin, PROPIETARIA, { accion: 'segregar', solicitudId: 's' })).status, 404);
  assert.equal((await accionInterna(b.admin, { userId: 'i' }, { accion: 'listar' })).status, 404);
  assert.equal(b.llamadas.length, 0);
});

test('lo fiscal solo para sus roles; lo bloqueado para nadie, aunque la fila traiga roles', async () => {
  assert.deepEqual(await ids('PROPIETARIO'), ['f', 'libre']);
  assert.deepEqual(await ids('RECEPCION'), ['libre']);
  assert.deepEqual(await ids(null), ['libre']);
  await assert.rejects(filtrarConservacion(base([], 'caída').admin, 'a', 'recibos', FILAS, 'PROPIETARIO', true), /conservación/);
});

test('B2C: solo la propietaria, y el estudio y el actor salen de la sesión', async () => {
  for (const rol of ['RECEPCION', 'MANAGER', 'INSTRUCTOR']) {
    const b = base();
    assert.equal((await accionConservacion(b.admin, { ...PROPIETARIA, rol }, { accion: 'segregar', solicitudId: 's' }, true)).status, 403);
    assert.equal(b.llamadas.length, 0);
  }
  const b = base();
  await accionConservacion(b.admin, PROPIETARIA, { accion: 'segregar', solicitudId: 's', p_studio_id: 'otro', p_actor: 'otro' }, true);
  assert.deepEqual(b.llamadas, [['registrar_segregacion_solicitud', { p_studio_id: 'a', p_actor: 'u1', p_solicitud_id: 's' }]]);
});

test('acceso excepcional: sin finalidad legal, organismo y expediente no se pide; un motivo libre no sirve', async () => {
  const pide = { accion: 'pedir-acceso', tabla: 'firmas_acuerdos', filas: ['f1'], expediente: 'EXP-1', organismo: 'Juzgado 1', finalidad: 'juzgados_tribunales' };
  for (const falta of [{ finalidad: 'porque la propietaria quiere' }, { finalidad: '' }, { organismo: '' }, { expediente: '' }, { filas: [] }]) {
    const b = base();
    assert.equal((await accionConservacion(b.admin, PROPIETARIA, { ...pide, ...falta }, true)).status, 400);
    assert.equal(b.llamadas.length, 0);
  }
  const b = base();
  await accionConservacion(b.admin, PROPIETARIA, pide, true);
  assert.equal(b.llamadas[0][0], 'solicitar_acceso_bloqueado');
  assert.equal((await accionInterna(b.admin, { userId: 'i' }, { accion: 'aprobar-acceso', autorizacionId: 'x' })).status, 404);
});

const NOTA = 'Comprobado el envío y que no queda nada pendiente.';

test('no se cierra sin justificación, con otro rol ni sin que los terceros lo confirmen', async () => {
  const cuerpo = { accion: 'cerrar', solicitudId: 's', respuestaRef: 'msg-1', respuestaEl: '2027-01-02', nota: NOTA };
  for (const nota of [undefined, '', 'ok']) {
    const b = base();
    assert.equal((await accionConservacion(b.admin, PROPIETARIA, { ...cuerpo, nota }, true, async () => true)).status, 400);
    assert.equal(b.llamadas.length, 0);
  }
  for (const verificar of [undefined, async () => false, async () => { throw new Error('Stripe'); }]) {
    const b = base();
    assert.equal((await accionConservacion(b.admin, PROPIETARIA, cuerpo, true, verificar)).status, 409);
    // Solo se pregunta si hay excepción: no se llama a la base para cerrar nada.
    assert.deepEqual(b.llamadas.map(([n]) => n), ['excepcion_terceros_vigente']);
  }
  for (const rol of ['RECEPCION', 'MANAGER', 'INSTRUCTOR']) {
    const b = base();
    assert.equal((await accionConservacion(b.admin, { ...PROPIETARIA, rol }, cuerpo, true, async () => true)).status, 403);
    assert.equal(b.llamadas.length, 0);
  }
  const b = base();
  assert.equal((await accionConservacion(b.admin, PROPIETARIA, cuerpo, true, async () => true)).status, 200);
  assert.equal(b.llamadas.at(-1)?.[1].p_nota, NOTA);
});

test('circuito Tentare: proponer exige evidencias y justificación; cerrar, Stripe; los rechazos de la base salen como 409', async () => {
  const interno = { userId: 'equipo' };
  const NOTA_T = 'Las cuatro evidencias revisadas en el expediente.';
  const pruebas = Object.fromEntries(['supresiones', 'retenciones', 'terceros', 'respuesta'].flatMap((p) => [[`${p}El`, '2027-01-02'], [`${p}Ref`, 'r-1']]));
  const propone = { accion: 'proponer', id: 's1', nota: NOTA_T, stripeResultado: 'eliminado', ...pruebas };
  assert.equal((await accionInterna(base().admin, interno, propone)).status, 404);
  for (const malo of [{ ...propone, tercerosRef: '' }, { ...propone, nota: 'corta' }, { ...propone, stripeResultado: '' },
    { ...propone, stripeResultado: 'retenido_fiscal' }, { ...propone, stripeResultado: 'sin_referencia_justificada', stripeDetalle: 'no hay' }]) {
    const b = base();
    assert.equal((await accionInterna(b.admin, interno, malo, true)).status, 400);
    assert.equal(b.llamadas.length, 0);
  }
  for (const verificar of [undefined, async () => false, async () => { throw new Error('Stripe'); }]) {
    const b = base();
    assert.equal((await accionInterna(b.admin, interno, { accion: 'cerrar', id: 's1', version: 'v1' }, true, verificar)).status, 409);
    assert.equal(b.llamadas.length, 0);
  }
  const b = base();
  assert.equal((await accionInterna(b.admin, interno, propone, true)).status, 200);
  assert.equal((await accionInterna(b.admin, { userId: 'otra' }, { accion: 'cerrar', id: 's1', version: 'v1', p_actor: 'x' }, true, async () => true)).status, 200);
  assert.deepEqual([b.llamadas[0][0], b.llamadas[1]], ['proponer_cierre_saas', ['registrar_cierre_saas', { p_id: 's1', p_actor: 'otra', p_version: 'v1' }]]);
  for (const [clave, error] of [['MISMA_PERSONA', 'El cierre lo tiene que aprobar otra persona.'], ['SOLO_EQUIPO', 'Solo el equipo de Tentare.']]) {
    const r = await accionInterna(base([], `ERROR: ${clave}`).admin, interno, { accion: 'cerrar', id: 's1', version: 'v1' }, true, async () => true);
    assert.deepEqual([r.status, r.body.error], [409, error]);
  }
});

test('alta del circuito Tentare: estudio y fecha, con el actor de la sesión interna', async () => {
  const b = base();
  assert.equal((await accionInterna(b.admin, { userId: 'equipo' }, { accion: 'alta', studioId: 'e1' }, true)).status, 400);
  await accionInterna(b.admin, { userId: 'equipo' }, { accion: 'alta', studioId: 'e1', recibida: '2027-01-02' }, true);
  assert.deepEqual(b.llamadas[0], ['registrar_alta_saas', { p_studio_id: 'e1', p_actor: 'equipo', p_recibida: '2027-01-02' }]);
});

test('excepción de un tercero: con motivo de lista y detalle; Stripe se consulta siempre', async () => {
  const pedir = { accion: 'excepcion-terceros', solicitudId: 's', motivo: 'no_verificable', detalle: 'x'.repeat(30), revisarEl: '2027-06-01', refs: ['cus_x'] };
  assert.equal((await accionConservacion(base().admin, PROPIETARIA, { ...pedir, motivo: 'porque_si' }, true)).status, 400);
  assert.equal((await accionConservacion(base().admin, PROPIETARIA, { ...pedir, detalle: 'corto' }, true)).status, 400);
  const b = base();
  await accionConservacion(b.admin, PROPIETARIA, pedir, true);
  // Qué pendientes cubre lo decide la base, no el cuerpo.
  assert.deepEqual(b.llamadas, [['proponer_excepcion_terceros', { p_studio_id: 'a', p_actor: 'u1', p_solicitud_id: 's',
    p_motivo: 'no_verificable', p_detalle: 'x'.repeat(30), p_revisar_el: '2027-06-01' }]]);

  const cerrar = { accion: 'cerrar', solicitudId: 's', respuestaRef: 'm', respuestaEl: '2026-12-01T12:00:00Z', nota: 'x'.repeat(30) };
  const preguntas: boolean[] = [];
  const noConfirma = async (_e: string, _s: string, sinAcceso: boolean) => { preguntas.push(sinAcceso); return false; };
  assert.equal((await accionConservacion(base().admin, PROPIETARIA, cerrar, true, noConfirma)).status, 409);
  // Con excepción por falta de acceso Stripe se consulta igual, y su «no» sigue parando el cierre.
  const exceptuada = base([], null, '2026-12-01T00:00:00Z');
  assert.equal((await accionConservacion(exceptuada.admin, PROPIETARIA, cerrar, true, noConfirma)).status, 409);
  assert.equal((await accionConservacion(exceptuada.admin, PROPIETARIA, cerrar, true, async () => true)).status, 200);
  assert.deepEqual(preguntas, [false, true]);
  assert.equal(exceptuada.llamadas.at(-1)?.[0], 'registrar_cierre_solicitud');

  const interno = base();
  await accionInterna(interno.admin, { userId: 'i' }, { accion: 'aprobar-excepcion', excepcionId: 'e', p_actor: 'otro' }, true);
  assert.equal(interno.llamadas.length, 0); // sin la versión vista no se aprueba nada
  await accionInterna(interno.admin, { userId: 'i' }, { accion: 'aprobar-excepcion', excepcionId: 'e', version: 'v1', p_actor: 'otro' }, true);
  assert.deepEqual(interno.llamadas, [['aprobar_excepcion_terceros', { p_id: 'e', p_actor: 'i', p_version: 'v1' }]]);
});
