import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asignarCortesia, altaConMatriculaEximida, type DepsCortesia, type FilaCortesia, type PlanCortesia, type SuscripcionLeida } from './cortesia-servidor.ts';
import { puedeDarCortesia } from '../permisos-reglas.ts';
import { decidirMatricula, planesDePago } from './primer-plan.ts';
import { ACCIONES } from '../auditoria-estudio.ts';
import type { EntradaServidor } from '../auditoria/entrada-servidor.ts';

// Regresión de PERMISOS POR ROL ejecutando la lógica de las rutas
// `/api/suscripciones/cortesia` y `/eximir-matricula` (las dos solo enchufan
// estas funciones a Supabase). Datos ficticios.

const BONO: PlanCortesia = { id: 'plan-bono', nombre: 'Bono 10', tipo: 'BONO', activo: true, sesiones: 10, validezDias: 90, periodicidadMeses: null, matricula: 30 };
const CUOTA: PlanCortesia = { id: 'plan-cuota', nombre: 'Mensual', tipo: 'MENSUAL', activo: true, sesiones: null, validezDias: null, periodicidadMeses: 1, matricula: 30 };

// `insertarConAuditoria` simula la transacción: o guarda fila y auditoría, o ninguna.
function deps(o: { auditoriaFalla?: boolean; ajuste?: boolean | null; plan?: PlanCortesia | null; previos?: number | null; insertar?: () => Promise<Awaited<ReturnType<DepsCortesia['insertarConAuditoria']>>>; existente?: SuscripcionLeida | null } = {}) {
  const insertadas: FilaCortesia[] = [];
  const auditadas: EntradaServidor[] = [];
  let leyoAjuste = 0;
  const d: DepsCortesia = {
    ajusteRecepcion: async () => { leyoAjuste++; return o.ajuste === undefined ? false : o.ajuste; },
    existeSocia: async (_s, id) => id === 'soc-1',
    leerPlan: async (_s, id) => (o.plan !== undefined ? o.plan : [BONO, CUOTA].find(p => p.id === id) ?? null),
    insertarConAuditoria: async (f, e) => {
      if (o.insertar) return o.insertar();
      if (o.auditoriaFalla) return { ok: false, codigo: 'ERROR', mensaje: 'auditoría no escrita: se deshace todo' };
      insertadas.push(f); auditadas.push(e); return { ok: true };
    },
    leerSuscripcion: async () => o.existente ?? null,
    planesDePago: async () => (o.previos === undefined ? 0 : o.previos),
    ahoraISO: () => '2026-12-19T10:00:00.000Z',
    hoy: () => '2026-12-19',
  };
  return { d, insertadas, auditadas, leyoAjuste: () => leyoAjuste };
}

const sesion = (rol: string) => ({ userId: 'u-1', studioId: 'studio-1', rol });
const CORTESIA = { socioId: 'soc-1', planId: 'plan-bono', suscripcionId: 'sus-abc12345', motivo: 'Compensación por clase cancelada' };
const EXENCION = {
  socioId: 'soc-1', planId: 'plan-bono', motivo: 'Vuelve tras lesión, acordado con dirección',
  suscripcion: { id: 'sus-alta12345', fechaInicio: '2026-12-19', fechaFin: '2027-03-19', sesionesRestantes: 10 },
};

test('puedeDarCortesia: dirección siempre; recepción solo con el ajuste; gerencia e instructora nunca', () => {
  for (const ajuste of [false, true]) {
    assert.equal(puedeDarCortesia('PROPIETARIO', ajuste), true);
    assert.equal(puedeDarCortesia('RECEPCION', ajuste), ajuste);
    assert.equal(puedeDarCortesia('MANAGER', ajuste), false);
    assert.equal(puedeDarCortesia('INSTRUCTOR', ajuste), false);
  }
  assert.equal(puedeDarCortesia('RECEPCION'), false, 'sin el dato, recepción NO');
});

for (const [nombre, fn, cuerpo] of [['cortesía', asignarCortesia, CORTESIA], ['exención de matrícula', altaConMatriculaEximida, EXENCION]] as const) {
  test(`${nombre}: matriz de roles ejecutada (y sin permiso no se escribe ni se audita nada)`, async () => {
    const casos: Array<[string, boolean | null, number]> = [
      ['PROPIETARIO', false, 200],
      ['RECEPCION', true, 200],
      ['RECEPCION', false, 403],
      ['MANAGER', true, 403],
      ['INSTRUCTOR', true, 403],
      ['CLIENTA', true, 403],
    ];
    for (const [rol, ajuste, esperado] of casos) {
      const x = deps({ ajuste });
      const r = await fn(x.d, sesion(rol), cuerpo);
      assert.equal(r.status, esperado, `${rol} con ajuste=${ajuste}`);
      if (esperado === 403) {
        assert.equal(x.insertadas.length, 0, `${rol}: insertó sin permiso`);
        assert.equal(x.auditadas.length, 0, `${rol}: auditó sin permiso`);
      }
    }
  });

  test(`${nombre}: si no se puede leer el ajuste, recepción no pasa (500, no 200)`, async () => {
    const x = deps({ ajuste: null });
    const r = await fn(x.d, sesion('RECEPCION'), cuerpo);
    assert.equal(r.status, 500);
    assert.equal(x.insertadas.length + x.auditadas.length, 0);
  });

  test(`${nombre}: el motivo se valida en el SERVIDOR`, async () => {
    for (const motivo of [undefined, '', '  a ', 'x'.repeat(201)]) {
      const x = deps();
      const r = await fn(x.d, sesion('PROPIETARIO'), { ...cuerpo, motivo });
      assert.equal(r.status, 400, JSON.stringify(motivo));
      assert.equal(r.body.codigo, 'MOTIVO_NO_VALIDO');
      assert.equal(x.insertadas.length + x.auditadas.length, 0);
    }
  });
}

test('cortesía: la propietaria no depende del ajuste (ni se lee)', async () => {
  const x = deps({ ajuste: false });
  assert.equal((await asignarCortesia(x.d, sesion('PROPIETARIO'), CORTESIA)).status, 200);
  assert.equal(x.leyoAjuste(), 0);
});

test('cortesía: marca es_cortesia, no hay recibo que crear y queda en la auditoría con su motivo', async () => {
  const x = deps();
  const r = await asignarCortesia(x.d, sesion('PROPIETARIO'), CORTESIA);
  assert.equal(r.status, 200);
  assert.equal(x.insertadas.length, 1);
  const f = x.insertadas[0];
  assert.equal(f.es_cortesia, true);
  assert.equal(f.studio_id, 'studio-1', 'el estudio sale de la sesión');
  assert.equal(f.sesiones_restantes, 10);
  assert.equal(f.baja_al_vencer, false, 'un bono no se renueva: nada que cortar');
  assert.equal(x.auditadas.length, 1);
  assert.equal(x.auditadas[0].contexto.accion, 'CORTESIA_ASIGNADA');
  assert.equal(x.auditadas[0].contexto.motivo_cortesia, 'Compensación por clase cancelada');
  assert.equal(x.auditadas[0].sesion.rol, 'PROPIETARIO');
});

test('cortesía de una cuota: un ciclo y no se renueva sola (la renovación cobraría sin contrato ni matrícula)', async () => {
  const x = deps();
  const r = await asignarCortesia(x.d, sesion('PROPIETARIO'), { ...CORTESIA, planId: 'plan-cuota' });
  assert.equal(r.status, 200);
  assert.equal(x.insertadas[0].baja_al_vencer, true);
  assert.equal(x.insertadas[0].fecha_fin, '2027-01-19');
});

test('cortesía: el estudio del cuerpo se ignora; socia o plan de otro estudio → 404', async () => {
  const x = deps();
  await asignarCortesia(x.d, sesion('PROPIETARIO'), { ...CORTESIA, studioId: 'otro' });
  assert.equal(x.insertadas[0].studio_id, 'studio-1');
  assert.equal((await asignarCortesia(deps().d, sesion('PROPIETARIO'), { ...CORTESIA, socioId: 'soc-ajena' })).status, 404);
  assert.equal((await asignarCortesia(deps({ plan: null }).d, sesion('PROPIETARIO'), CORTESIA)).status, 404);
});

test('cortesía: plan desactivado → 409; id mal formado → 400', async () => {
  assert.equal((await asignarCortesia(deps({ plan: { ...BONO, activo: false } }).d, sesion('PROPIETARIO'), CORTESIA)).status, 409);
  assert.equal((await asignarCortesia(deps().d, sesion('PROPIETARIO'), { ...CORTESIA, suscripcionId: 'x' })).status, 400);
});

test('cortesía: un reintento con el mismo id no duplica ni vuelve a auditar', async () => {
  const x = deps({
    insertar: async () => ({ ok: false, codigo: 'DUPLICADO', mensaje: 'dup' }),
    existente: { socio_id: 'soc-1', plan_id: 'plan-bono', es_cortesia: true },
  });
  const r = await asignarCortesia(x.d, sesion('PROPIETARIO'), CORTESIA);
  assert.equal(r.status, 200);
  assert.equal(r.body.yaHecho, true);
  assert.equal(x.auditadas.length, 0);
  // El mismo id con otra fila (de otra socia): no se da por hecho.
  const y = deps({ insertar: async () => ({ ok: false, codigo: 'DUPLICADO', mensaje: 'dup' }), existente: { socio_id: 'soc-2', plan_id: 'plan-bono', es_cortesia: true } });
  assert.equal((await asignarCortesia(y.d, sesion('PROPIETARIO'), CORTESIA)).status, 409);
});

test('cortesía: cupo de altas lleno → 409 y sin auditoría', async () => {
  const x = deps({ insertar: async () => ({ ok: false, codigo: 'CUPO_ALTAS_LLENO', mensaje: 'CUPO_ALTAS_LLENO' }) });
  const r = await asignarCortesia(x.d, sesion('PROPIETARIO'), CORTESIA);
  assert.equal(r.status, 409);
  assert.equal(x.auditadas.length, 0);
});

test('exención: solo si de verdad tocaba matrícula (primer plan de pago con matrícula)', async () => {
  assert.equal((await altaConMatriculaEximida(deps({ previos: 1 }).d, sesion('PROPIETARIO'), EXENCION)).status, 409);
  assert.equal((await altaConMatriculaEximida(deps({ plan: { ...BONO, matricula: 0 } }).d, sesion('PROPIETARIO'), EXENCION)).status, 409);
  assert.equal((await altaConMatriculaEximida(deps({ previos: null }).d, sesion('PROPIETARIO'), EXENCION)).status, 500);
});

test('exención: queda en la auditoría con importe y motivo', async () => {
  const x = deps({ ajuste: true });
  const r = await altaConMatriculaEximida(x.d, sesion('RECEPCION'), EXENCION);
  assert.equal(r.status, 200);
  assert.equal(r.body.importeEximido, 30);
  assert.equal(x.auditadas.length, 1);
  const e = x.auditadas[0];
  assert.equal(e.contexto.accion, 'MATRICULA_EXIMIDA');
  assert.equal(e.contexto.importe, 30);
  assert.equal(e.contexto.motivo_exencion, 'Vuelve tras lesión, acordado con dirección');
  // Ligada al alta, que se guarda con ella (misma transacción).
  assert.equal(e.tabla, 'suscripciones');
  assert.equal(e.filaId, 'sus-alta12345');
  assert.equal(e.contexto.suscripcion_id, 'sus-alta12345');
  assert.equal(e.sesion.rol, 'RECEPCION');
  assert.deepEqual(e.antes, { matricula_a_cobrar: 30 });
  assert.equal(e.despues?.matricula_a_cobrar, 0);
  assert.equal(x.insertadas.length, 1);
  const f = x.insertadas[0];
  assert.equal(f.id, 'sus-alta12345');
  assert.equal(f.studio_id, 'studio-1', 'el estudio sale de la sesión');
  assert.equal(f.es_cortesia, false);
  assert.equal(f.fecha_inicio, '2026-12-19');
  assert.equal(f.fecha_fin, '2027-03-19');
  assert.equal(f.sesiones_restantes, 10);
});

test('las dos acciones existen en la pantalla de auditoría', () => {
  assert.ok('CORTESIA_ASIGNADA' in ACCIONES);
  assert.ok('MATRICULA_EXIMIDA' in ACCIONES);
});

// ── Reglas de matrícula ────────────────────────────────────────────────────

test('matrícula: una cortesía no cuenta como «ya tuvo plan»', () => {
  assert.equal(planesDePago({ todas: 1, pruebas: 0, sueltas: 0, cortesias: 1 }), 0);
  assert.equal(planesDePago({ todas: 2, pruebas: 0, sueltas: 0, cortesias: 1 }), 1);
  assert.equal(planesDePago({ todas: 3, pruebas: 1, sueltas: 1, cortesias: 1 }), 0);
});

test('matrícula: se cobra con el primer plan de pago, una vez; se omite si ya pagó, si se exime o si es cortesía', () => {
  assert.deepEqual(decidirMatricula({ matriculaCatalogo: 30, planesPrevios: 0, esCortesia: false, eximida: false }), { cobrar: true, importeCatalogo: 30 });
  assert.deepEqual(decidirMatricula({ matriculaCatalogo: 30, planesPrevios: 1, esCortesia: false, eximida: false }), { cobrar: false, motivo: 'NO_ES_PRIMER_PLAN' });
  assert.deepEqual(decidirMatricula({ matriculaCatalogo: 30, planesPrevios: 0, esCortesia: false, eximida: true }), { cobrar: false, motivo: 'EXIMIDA' });
  assert.deepEqual(decidirMatricula({ matriculaCatalogo: 30, planesPrevios: 0, esCortesia: true, eximida: false }), { cobrar: false, motivo: 'CORTESIA' });
  assert.deepEqual(decidirMatricula({ matriculaCatalogo: 0, planesPrevios: 0, esCortesia: false, eximida: false }), { cobrar: false, motivo: 'SIN_MATRICULA' });
  // Ante la duda, no se cobra (sin regresión respecto a lo de siempre).
  assert.deepEqual(decidirMatricula({ matriculaCatalogo: 30, planesPrevios: null, esCortesia: false, eximida: false }), { cobrar: false, motivo: 'NO_SE_SABE' });
});

test('matrícula: el TPV descuenta las cortesías con la misma regla, y las rutas no leen el estudio del cuerpo', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261219180000_cortesia_permiso_y_matricula.sql', import.meta.url), 'utf8');
  assert.match(sql, /NOT pt\.es_prueba AND pt\.tipo <> 'PUNTUAL' AND NOT s\.es_cortesia/);
  assert.match(sql, /CORTESIA_SOLO_SERVIDOR/);
  for (const r of ['cortesia', 'eximir-matricula']) {
    const f = readFileSync(new URL(`../../app/api/suscripciones/${r}/route.ts`, import.meta.url), 'utf8');
    assert.match(f, /verificarSesionStaff\(req\)/);
    assert.match(f, /depsCortesiaSupabase\(admin\), sesion, cuerpo\)/);
  }
});

test('matrícula: el aviso de promoción usa la misma condición que reservar_matricula', async () => {
  const { promocionMatriculaVigente } = await import('./primer-plan.ts');
  assert.equal(promocionMatriculaVigente({}, '2026-12-19'), false, 'sin promoción');
  assert.equal(promocionMatriculaVigente({ matriculaGratisHasta: '2026-12-19' }, '2026-12-19'), true, 'el último día cuenta');
  assert.equal(promocionMatriculaVigente({ matriculaGratisHasta: '2026-12-18' }, '2026-12-19'), false);
  assert.equal(promocionMatriculaVigente({ matriculaGratisCupos: 4, matriculaGratisUsados: 3 }, '2026-12-19'), true);
  assert.equal(promocionMatriculaVigente({ matriculaGratisCupos: 4, matriculaGratisUsados: 4 }, '2026-12-19'), false);
});

test('exención: si no queda en la auditoría, NO se exime (falla cerrada)', async () => {
  const x = deps({ auditoriaFalla: true });
  const r = await altaConMatriculaEximida(x.d, sesion('PROPIETARIO'), EXENCION);
  assert.equal(r.status, 500);
  assert.equal(r.body.ok, undefined);
  assert.equal(x.insertadas.length + x.auditadas.length, 0, 'ni alta ni exención');
});

test('una cortesía no pasa a ser de pago: ni la alumna la renueva desde la app, ni el panel le quita la baja o la reactiva', () => {
  const ruta = readFileSync(new URL('../../app/api/public/renovar-plan/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /if \(sus\.es_cortesia === true\)/);
  assert.ok(ruta.indexOf('sus.es_cortesia === true') < ruta.indexOf('renovacionPorLaAlumna('), 'se rechaza antes de ofrecer el cobro');
  const sql = readFileSync(new URL('../../supabase/migrations/20261219180000_cortesia_permiso_y_matricula.sql', import.meta.url), 'utf8');
  assert.match(sql, /CORTESIA_NO_SE_RENUEVA/);
  assert.match(sql, /before insert or update of es_cortesia, baja_al_vencer, estado on public\.suscripciones/);
});

// Revisión 20-dic: alta y constancia van JUNTAS (una transacción). Nunca una sin la otra.
test('exención: lo que impide eximir se comprueba ANTES de escribir: no queda ni alta ni exención', async () => {
  const casos: Array<[string, Parameters<typeof deps>[0], unknown, number]> = [
    ['ya tuvo un plan de pago', { previos: 1 }, EXENCION, 409],
    ['el plan no lleva matrícula', { plan: { ...BONO, matricula: 0 } }, EXENCION, 409],
    ['no se sabe si es su primer plan', { previos: null }, EXENCION, 500],
    ['plan desactivado', { plan: { ...BONO, activo: false } }, EXENCION, 409],
    ['sin datos del alta', {}, { ...EXENCION, suscripcion: undefined }, 400],
    ['alta que no empieza hoy', {}, { ...EXENCION, suscripcion: { ...EXENCION.suscripcion, fechaInicio: '2026-11-01' } }, 400],
    ['fin anterior a hoy', {}, { ...EXENCION, suscripcion: { ...EXENCION.suscripcion, fechaFin: '2026-12-01' } }, 400],
    ['sesiones no válidas', {}, { ...EXENCION, suscripcion: { ...EXENCION.suscripcion, sesionesRestantes: -1 } }, 400],
  ];
  for (const [nombre, o, cuerpo, esperado] of casos) {
    const x = deps(o);
    const r = await altaConMatriculaEximida(x.d, sesion('PROPIETARIO'), cuerpo);
    assert.equal(r.status, esperado, nombre);
    assert.equal(x.insertadas.length + x.auditadas.length, 0, `${nombre}: escribió algo`);
  }
});

test('exención: si el alta no se puede guardar (cupo, error), tampoco queda la exención', async () => {
  for (const codigo of ['CUPO_ALTAS_LLENO', 'ERROR'] as const) {
    const x = deps({ insertar: async () => ({ ok: false, codigo, mensaje: codigo }) });
    const r = await altaConMatriculaEximida(x.d, sesion('PROPIETARIO'), EXENCION);
    assert.equal(r.status, codigo === 'ERROR' ? 500 : 409, codigo);
    assert.equal(x.insertadas.length + x.auditadas.length, 0, codigo);
  }
});

test('exención: un reintento del mismo alta devuelve lo hecho (su exención ya consta con él)', async () => {
  const x = deps({
    insertar: async () => ({ ok: false, codigo: 'DUPLICADO', mensaje: 'dup' }),
    existente: { socio_id: 'soc-1', plan_id: 'plan-bono', es_cortesia: false },
  });
  const r = await altaConMatriculaEximida(x.d, sesion('PROPIETARIO'), EXENCION);
  assert.equal(r.status, 200);
  assert.equal(r.body.yaHecho, true);
  // El mismo id con una cortesía o con otra socia no se da por hecho.
  for (const existente of [{ socio_id: 'soc-1', plan_id: 'plan-bono', es_cortesia: true }, { socio_id: 'soc-2', plan_id: 'plan-bono', es_cortesia: false }]) {
    const y = deps({ insertar: async () => ({ ok: false, codigo: 'DUPLICADO', mensaje: 'dup' }), existente });
    assert.equal((await altaConMatriculaEximida(y.d, sesion('PROPIETARIO'), EXENCION)).status, 409);
  }
});

test('cortesía: si la auditoría no se escribe, tampoco queda la cortesía', async () => {
  const x = deps({ auditoriaFalla: true });
  const r = await asignarCortesia(x.d, sesion('PROPIETARIO'), CORTESIA);
  assert.equal(r.status, 500);
  assert.equal(x.insertadas.length + x.auditadas.length, 0);
});

test('transacción: alta y auditoría por una sola función de la base, solo para el servidor', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261219200000_suscripcion_con_auditoria.sql', import.meta.url), 'utf8');
  assert.match(sql, /insert into public\.suscripciones/);
  assert.match(sql, /insert into public\.auditoria_estudio/);
  assert.match(sql, /p_auditoria ->> 'fila_id' is distinct from p_suscripcion ->> 'id'/);
  assert.match(sql, /revoke all on function public\.insertar_suscripcion_con_auditoria\(jsonb, jsonb\) from authenticated;/);
  const depsReales = readFileSync(new URL('./cortesia-deps.ts', import.meta.url), 'utf8');
  assert.match(depsReales, /admin\.rpc\('insertar_suscripcion_con_auditoria'/);
  assert.doesNotMatch(depsReales, /from\('suscripciones'\)\.insert\(/, 'nada de insertar la fila por separado');
  assert.doesNotMatch(depsReales, /from\('auditoria_estudio'\)\.insert\(/, 'ni la auditoría por separado');
});

test('panel: la exención no se pide aparte; el alta con exención la hace el servidor, y si la respuesta se pierde se relee', () => {
  const ctx = readFileSync(new URL('../studio-context.tsx', import.meta.url), 'utf8');
  assert.match(ctx, /await altaConMatriculaEximidaServidor\(\{/);
  assert.match(ctx, /if \(!r\.ok && !guardada\) throw new Error\(r\.error\);/);
  assert.doesNotMatch(ctx, /eximirMatriculaServidor/);
  const ficha = readFileSync(new URL('../../components/clientas/ficha-clienta.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(ficha, /eximirMatriculaServidor/);
  assert.match(ficha, /asignado\.matriculaEximida \?/);
});
