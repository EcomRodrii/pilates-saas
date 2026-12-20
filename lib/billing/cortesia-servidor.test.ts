import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asignarCortesia, eximirMatricula, type DepsCortesia, type FilaCortesia, type PlanCortesia, type SuscripcionLeida } from './cortesia-servidor.ts';
import { puedeDarCortesia } from '../permisos-reglas.ts';
import { decidirMatricula, planesDePago } from './primer-plan.ts';
import { ACCIONES } from '../auditoria-estudio.ts';
import type { EntradaServidor } from '../auditoria/entrada-servidor.ts';

// Regresión de PERMISOS POR ROL ejecutando la lógica de las rutas
// `/api/suscripciones/cortesia` y `/eximir-matricula` (las dos solo enchufan
// estas funciones a Supabase). Datos ficticios.

const BONO: PlanCortesia = { id: 'plan-bono', nombre: 'Bono 10', tipo: 'BONO', activo: true, sesiones: 10, validezDias: 90, periodicidadMeses: null, matricula: 30 };
const CUOTA: PlanCortesia = { id: 'plan-cuota', nombre: 'Mensual', tipo: 'MENSUAL', activo: true, sesiones: null, validezDias: null, periodicidadMeses: 1, matricula: 30 };

// El alta de pago (de hoy) cuya matrícula se exime.
const ALTA: SuscripcionLeida = { socio_id: 'soc-1', plan_id: 'plan-bono', es_cortesia: false, estado: 'ACTIVA', fecha_inicio: '2026-12-19' };

function deps(o: { auditoriaFalla?: boolean; ajuste?: boolean | null; plan?: PlanCortesia | null; previos?: number | null; insertar?: DepsCortesia['insertarSuscripcion']; existente?: SuscripcionLeida | null | undefined; anotada?: boolean | null } = {}) {
  const insertadas: FilaCortesia[] = [];
  const auditadas: EntradaServidor[] = [];
  const excluidas: Array<string | undefined> = [];
  let leyoAjuste = 0;
  const d: DepsCortesia = {
    ajusteRecepcion: async () => { leyoAjuste++; return o.ajuste === undefined ? false : o.ajuste; },
    existeSocia: async (_s, id) => id === 'soc-1',
    leerPlan: async (_s, id) => (o.plan !== undefined ? o.plan : [BONO, CUOTA].find(p => p.id === id) ?? null),
    insertarSuscripcion: o.insertar ?? (async f => { insertadas.push(f); return { ok: true }; }),
    leerSuscripcion: async () => ('existente' in o ? o.existente : ALTA),
    planesDePago: async (_s, _c, excluirId) => { excluidas.push(excluirId); return o.previos === undefined ? 0 : o.previos; },
    exencionAnotada: async () => (o.anotada === undefined ? false : o.anotada),
    auditar: async e => { auditadas.push(e); },
    auditarObligatorio: async e => { if (o.auditoriaFalla) return false; auditadas.push(e); return true; },
    ahoraISO: () => '2026-12-19T10:00:00.000Z',
    hoy: () => '2026-12-19',
  };
  return { d, insertadas, auditadas, excluidas, leyoAjuste: () => leyoAjuste };
}

const sesion = (rol: string) => ({ userId: 'u-1', studioId: 'studio-1', rol });
const CORTESIA = { socioId: 'soc-1', planId: 'plan-bono', suscripcionId: 'sus-abc12345', motivo: 'Compensación por clase cancelada' };
const EXENCION = { socioId: 'soc-1', planId: 'plan-bono', suscripcionId: 'sus-alta12345', motivo: 'Vuelve tras lesión, acordado con dirección' };

test('puedeDarCortesia: dirección siempre; recepción solo con el ajuste; gerencia e instructora nunca', () => {
  for (const ajuste of [false, true]) {
    assert.equal(puedeDarCortesia('PROPIETARIO', ajuste), true);
    assert.equal(puedeDarCortesia('RECEPCION', ajuste), ajuste);
    assert.equal(puedeDarCortesia('MANAGER', ajuste), false);
    assert.equal(puedeDarCortesia('INSTRUCTOR', ajuste), false);
  }
  assert.equal(puedeDarCortesia('RECEPCION'), false, 'sin el dato, recepción NO');
});

for (const [nombre, fn, cuerpo] of [['cortesía', asignarCortesia, CORTESIA], ['exención de matrícula', eximirMatricula, EXENCION]] as const) {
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
    existente: { socio_id: 'soc-1', plan_id: 'plan-bono', es_cortesia: true, estado: 'ACTIVA', fecha_inicio: '2026-12-19' },
  });
  const r = await asignarCortesia(x.d, sesion('PROPIETARIO'), CORTESIA);
  assert.equal(r.status, 200);
  assert.equal(r.body.yaHecho, true);
  assert.equal(x.auditadas.length, 0);
  // El mismo id con otra fila (de otra socia): no se da por hecho.
  const y = deps({ insertar: async () => ({ ok: false, codigo: 'DUPLICADO', mensaje: 'dup' }), existente: { socio_id: 'soc-2', plan_id: 'plan-bono', es_cortesia: true, estado: 'ACTIVA', fecha_inicio: '2026-12-19' } });
  assert.equal((await asignarCortesia(y.d, sesion('PROPIETARIO'), CORTESIA)).status, 409);
});

test('cortesía: cupo de altas lleno → 409 y sin auditoría', async () => {
  const x = deps({ insertar: async () => ({ ok: false, codigo: 'CUPO_ALTAS_LLENO', mensaje: 'CUPO_ALTAS_LLENO' }) });
  const r = await asignarCortesia(x.d, sesion('PROPIETARIO'), CORTESIA);
  assert.equal(r.status, 409);
  assert.equal(x.auditadas.length, 0);
});

test('exención: solo si de verdad tocaba matrícula (primer plan de pago con matrícula)', async () => {
  assert.equal((await eximirMatricula(deps({ previos: 1 }).d, sesion('PROPIETARIO'), EXENCION)).status, 409);
  assert.equal((await eximirMatricula(deps({ plan: { ...BONO, matricula: 0 } }).d, sesion('PROPIETARIO'), EXENCION)).status, 409);
  assert.equal((await eximirMatricula(deps({ previos: null }).d, sesion('PROPIETARIO'), EXENCION)).status, 500);
});

test('exención: queda en la auditoría con importe y motivo', async () => {
  const x = deps({ ajuste: true });
  const r = await eximirMatricula(x.d, sesion('RECEPCION'), EXENCION);
  assert.equal(r.status, 200);
  assert.equal(r.body.importeEximido, 30);
  assert.equal(x.auditadas.length, 1);
  const e = x.auditadas[0];
  assert.equal(e.contexto.accion, 'MATRICULA_EXIMIDA');
  assert.equal(e.contexto.importe, 30);
  assert.equal(e.contexto.motivo_exencion, 'Vuelve tras lesión, acordado con dirección');
  // Ligada al alta, no a la socia en general; y «primer plan» sin contar esa alta.
  assert.equal(e.tabla, 'suscripciones');
  assert.equal(e.filaId, 'sus-alta12345');
  assert.equal(e.contexto.suscripcion_id, 'sus-alta12345');
  assert.deepEqual(x.excluidas, ['sus-alta12345']);
  assert.equal(e.sesion.rol, 'RECEPCION');
  assert.deepEqual([e.antes, e.despues], [{ matricula_a_cobrar: 30 }, { matricula_a_cobrar: 0 }]);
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
  const r = await eximirMatricula(x.d, sesion('PROPIETARIO'), EXENCION);
  assert.equal(r.status, 500);
  assert.equal(r.body.ok, undefined);
});

test('una cortesía no pasa a ser de pago: ni la alumna la renueva desde la app, ni el panel le quita la baja o la reactiva', () => {
  const ruta = readFileSync(new URL('../../app/api/public/renovar-plan/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /if \(sus\.es_cortesia === true\)/);
  assert.ok(ruta.indexOf('sus.es_cortesia === true') < ruta.indexOf('renovacionPorLaAlumna('), 'se rechaza antes de ofrecer el cobro');
  const sql = readFileSync(new URL('../../supabase/migrations/20261219180000_cortesia_permiso_y_matricula.sql', import.meta.url), 'utf8');
  assert.match(sql, /CORTESIA_NO_SE_RENUEVA/);
  assert.match(sql, /before insert or update of es_cortesia, baja_al_vencer, estado on public\.suscripciones/);
});

// Revisión 20-dic: la exención no puede quedar anotada si el alta no se guardó.
test('exención: si el alta no existe (falló), no se anota ninguna exención', async () => {
  const x = deps({ existente: null });
  const r = await eximirMatricula(x.d, sesion('PROPIETARIO'), EXENCION);
  assert.equal(r.status, 409);
  assert.equal(r.body.codigo, 'ALTA_NO_ENCONTRADA');
  assert.equal(x.auditadas.length, 0);
});

test('exención: sin id de alta en la petición → 400 y sin auditoría', async () => {
  const x = deps();
  const { suscripcionId: _fuera, ...sinAlta } = EXENCION;
  assert.equal((await eximirMatricula(x.d, sesion('PROPIETARIO'), sinAlta)).status, 400);
  assert.equal(x.auditadas.length, 0);
});

test('exención: el alta tiene que ser de esta socia, de este plan, de pago, activa y de hoy', async () => {
  for (const cambio of [
    { socio_id: 'soc-2' }, { plan_id: 'plan-cuota' }, { es_cortesia: true }, { estado: 'CANCELADA' }, { fecha_inicio: '2026-11-01' },
  ]) {
    const x = deps({ existente: { ...ALTA, ...cambio } });
    const r = await eximirMatricula(x.d, sesion('PROPIETARIO'), EXENCION);
    assert.equal(r.status, 409, JSON.stringify(cambio));
    assert.equal(x.auditadas.length, 0, JSON.stringify(cambio));
  }
});

test('exención: si no se puede leer el alta o si ya consta, no se anota otra vez', async () => {
  const sinLeer = deps({ existente: undefined });
  assert.equal((await eximirMatricula(sinLeer.d, sesion('PROPIETARIO'), EXENCION)).status, 500);
  assert.equal(sinLeer.auditadas.length, 0);
  const noSeSabe = deps({ anotada: null });
  assert.equal((await eximirMatricula(noSeSabe.d, sesion('PROPIETARIO'), EXENCION)).status, 500);
  assert.equal(noSeSabe.auditadas.length, 0);
  const repetida = deps({ anotada: true });
  const r = await eximirMatricula(repetida.d, sesion('PROPIETARIO'), EXENCION);
  assert.equal(r.status, 200);
  assert.equal(r.body.yaHecho, true);
  assert.equal(repetida.auditadas.length, 0);
});

test('panel: la exención se pide al servidor DESPUÉS de guardar el alta y, si no sale, se cobra la matrícula', () => {
  const ctx = readFileSync(new URL('../studio-context.tsx', import.meta.url), 'utf8');
  const alta = ctx.indexOf('const res = await dbInsertSuscripcion(nueva);');
  const exencion = ctx.indexOf('await eximirMatriculaServidor({ socioId, planId: plan.id, suscripcionId: nueva.id');
  assert.ok(alta > 0 && exencion > alta, 'la exención va después del alta');
  assert.match(ctx.slice(exencion, exencion + 600), /if \(!r\.ok\) \{\s*importeMatricula = await dbReservarMatricula/);
  const ficha = readFileSync(new URL('../../components/clientas/ficha-clienta.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(ficha, /eximirMatriculaServidor/, 'la ficha ya no exime antes de asignar');
});
