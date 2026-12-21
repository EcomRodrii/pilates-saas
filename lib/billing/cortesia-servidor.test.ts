import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asignarPlan, type DepsCortesia, type PeticionTx, type PlanCortesia, type ReciboLeido, type ResultadoTx, type SuscripcionLeida } from './cortesia-servidor.ts';
import { puedeDarCortesia } from '../permisos-reglas.ts';
import { decidirMatricula, planesDePago } from './primer-plan.ts';
import { ACCIONES } from '../auditoria-estudio.ts';
import { cicloYCobroDeAlta } from './prorrateo.ts';

// Regresión de `/api/suscripciones/asignar` ejecutando su lógica de verdad (la ruta
// solo la enchufa a Supabase): permisos por rol, validaciones de dinero y que TODO
// va en una sola transacción (`asignarPlanTx`). Datos ficticios.

const BONO: PlanCortesia = { id: 'plan-bono', nombre: 'Bono 10', tipo: 'BONO', activo: true, precio: 120, sesiones: 10, validezDias: 90, periodicidadMeses: null, matricula: 30 };
const CUOTA: PlanCortesia = { id: 'plan-cuota', nombre: 'Mensual', tipo: 'MENSUAL', activo: true, precio: 69, sesiones: null, validezDias: null, periodicidadMeses: 1, matricula: 30 };
const HOY = '2026-12-19';

function deps(o: {
  ajuste?: boolean | null; plan?: PlanCortesia | null; tx?: ResultadoTx;
  existente?: SuscripcionLeida | null; recibos?: ReciboLeido[] | null;
  proporcional?: boolean | null; accionGuardada?: string | null;
  contexto?: Awaited<ReturnType<DepsCortesia['contextoProrrateo']>>;
} = {}) {
  const peticiones: PeticionTx[] = [];
  let leyoAjuste = 0;
  const d: DepsCortesia = {
    ajusteRecepcion: async () => { leyoAjuste++; return o.ajuste === undefined ? false : o.ajuste; },
    cobroProporcional: async () => (o.proporcional === null ? null : { activo: o.proporcional === true, diasMinimos: 3 }),
    contextoProrrateo: async () => (o.contexto === undefined ? { sustituyeCuotaActiva: false, periodoAnterior: null } : o.contexto),
    existeSocia: async (_s, id) => id === 'soc-1',
    leerPlan: async (_s, id) => (o.plan !== undefined ? o.plan : [BONO, CUOTA].find(p => p.id === id) ?? null),
    asignarPlanTx: async p => { peticiones.push(p); return o.tx ?? { ok: true, importeMatricula: 0, reciboMatriculaId: null }; },
    leerSuscripcion: async () => o.existente ?? null,
    leerAccionAlta: async () => (o.accionGuardada === undefined ? 'PLAN_ASIGNADO' : o.accionGuardada),
    leerRecibos: async () => (o.recibos === undefined ? [] : o.recibos),
    ahoraISO: () => '2026-12-19T10:00:00.000Z',
    hoy: () => HOY,
  };
  return { d, peticiones, leyoAjuste: () => leyoAjuste };
}

const sesion = (rol: string) => ({ userId: 'u-1', studioId: 'studio-1', rol });
const SUS = { id: 'sus-abc12345', fechaInicio: HOY, fechaFin: '2027-03-19', sesionesRestantes: 10 };
const RECIBO = { id: 'rec-alta12345', concepto: 'Bono 10', importe: 120, fechaVencimiento: HOY };
const NORMAL = { socioId: 'soc-1', planId: 'plan-bono', modo: 'NORMAL', suscripcion: SUS, reciboCuota: RECIBO, matriculaReciboId: 'rec-mat12345', cancelar: [] as string[] };
const CORTESIA = { ...NORMAL, modo: 'CORTESIA', reciboCuota: null, motivo: 'Compensación por clase cancelada' };
const EXENCION = { ...NORMAL, modo: 'EXIMIR', motivo: 'Vuelve tras lesión, acordado con dirección' };

test('puedeDarCortesia: dirección siempre; recepción solo con el ajuste; gerencia e instructora nunca', () => {
  for (const ajuste of [false, true]) {
    assert.equal(puedeDarCortesia('PROPIETARIO', ajuste), true);
    assert.equal(puedeDarCortesia('RECEPCION', ajuste), ajuste);
    assert.equal(puedeDarCortesia('MANAGER', ajuste), false);
    assert.equal(puedeDarCortesia('INSTRUCTOR', ajuste), false);
  }
  assert.equal(puedeDarCortesia('RECEPCION'), false, 'sin el dato, recepción NO');
});

test('alta normal: solo quien puede mover dinero; sin permiso no se escribe nada', async () => {
  for (const [rol, esperado] of [['PROPIETARIO', 200], ['RECEPCION', 200], ['MANAGER', 403], ['INSTRUCTOR', 403], ['CLIENTA', 403]] as const) {
    const x = deps();
    const r = await asignarPlan(x.d, sesion(rol), NORMAL);
    assert.equal(r.status, esperado, rol);
    if (esperado === 403) assert.equal(x.peticiones.length, 0, `${rol}: escribió sin permiso`);
  }
});

for (const [nombre, cuerpo] of [['cortesía', CORTESIA], ['matrícula eximida', EXENCION]] as const) {
  test(`${nombre}: matriz de roles ejecutada (y sin permiso no se escribe nada)`, async () => {
    const casos: Array<[string, boolean | null, number]> = [
      ['PROPIETARIO', false, 200], ['RECEPCION', true, 200], ['RECEPCION', false, 403],
      ['MANAGER', true, 403], ['INSTRUCTOR', true, 403], ['CLIENTA', true, 403],
    ];
    for (const [rol, ajuste, esperado] of casos) {
      const x = deps({ ajuste });
      const r = await asignarPlan(x.d, sesion(rol), cuerpo);
      assert.equal(r.status, esperado, `${rol} con ajuste=${ajuste}`);
      if (esperado === 403) assert.equal(x.peticiones.length, 0, `${rol}: escribió sin permiso`);
    }
  });

  test(`${nombre}: si no se puede leer el ajuste, recepción no pasa (500, no 200)`, async () => {
    const x = deps({ ajuste: null });
    assert.equal((await asignarPlan(x.d, sesion('RECEPCION'), cuerpo)).status, 500);
    assert.equal(x.peticiones.length, 0);
  });

  test(`${nombre}: el motivo se valida en el SERVIDOR`, async () => {
    for (const motivo of [undefined, '', '  a ', 'x'.repeat(201)]) {
      const x = deps();
      const r = await asignarPlan(x.d, sesion('PROPIETARIO'), { ...cuerpo, motivo });
      assert.equal(r.status, 400, JSON.stringify(motivo));
      assert.equal(r.body.codigo, 'MOTIVO_NO_VALIDO');
      assert.equal(x.peticiones.length, 0);
    }
  });
}

test('cortesía: la propietaria no depende del ajuste (ni se lee)', async () => {
  const x = deps({ ajuste: false });
  assert.equal((await asignarPlan(x.d, sesion('PROPIETARIO'), CORTESIA)).status, 200);
  assert.equal(x.leyoAjuste(), 0);
});

test('cortesía: marca es_cortesia, sin recibo aunque se mande, no cobra ni gasta matrícula, y la auditoría lleva el motivo', async () => {
  const x = deps();
  const r = await asignarPlan(x.d, sesion('PROPIETARIO'), { ...CORTESIA, reciboCuota: RECIBO });
  assert.equal(r.status, 200);
  const p = x.peticiones[0];
  assert.equal(p.suscripcion.es_cortesia, true);
  assert.equal(p.suscripcion.studio_id, 'studio-1', 'el estudio sale de la sesión');
  assert.equal(p.suscripcion.sesiones_restantes, 10, 'el ciclo lo calcula el servidor');
  assert.equal(p.suscripcion.baja_al_vencer, false, 'un bono no se renueva: nada que cortar');
  assert.equal(p.reciboCuota, null);
  assert.equal(p.matricula, 'NO');
  assert.equal(p.auditoria.contexto.accion, 'CORTESIA_ASIGNADA');
  assert.equal(p.auditoria.contexto.motivo_cortesia, 'Compensación por clase cancelada');
  assert.equal(p.auditoria.sesion.rol, 'PROPIETARIO');
});

test('cortesía de una cuota: un ciclo y no se renueva sola (la renovación cobraría sin contrato ni matrícula)', async () => {
  const x = deps();
  await asignarPlan(x.d, sesion('PROPIETARIO'), { ...CORTESIA, planId: 'plan-cuota' });
  assert.equal(x.peticiones[0].suscripcion.baja_al_vencer, true);
  assert.equal(x.peticiones[0].suscripcion.fecha_fin, '2027-01-19');
});

test('alta normal: todo va en UNA petición a la transacción, con su auditoría y la matrícula a decidir por la base', async () => {
  const x = deps({ tx: { ok: true, importeMatricula: 30, reciboMatriculaId: 'rec-mat12345' } });
  const r = await asignarPlan(x.d, sesion('RECEPCION'), { ...NORMAL, cancelar: ['sus-viejo1234'] });
  assert.equal(r.status, 200);
  assert.equal(x.peticiones.length, 1);
  const p = x.peticiones[0];
  assert.equal(p.matricula, 'COBRAR_SI_TOCA');
  assert.deepEqual(p.cancelar, ['sus-viejo1234']);
  assert.equal(p.reciboCuota?.suscripcion_id, 'sus-abc12345');
  assert.equal(p.reciboCuota?.estado, 'PENDIENTE');
  assert.equal(p.reciboCuota?.importe, 120);
  assert.equal(p.auditoria.contexto.accion, 'PLAN_ASIGNADO');
  assert.equal(p.auditoria.filaId, 'sus-abc12345');
  assert.deepEqual(r.body.reciboMatricula, { id: 'rec-mat12345', suscripcionId: null, concepto: 'Matrícula — Bono 10', importe: 30, fechaVencimiento: HOY });
  assert.equal((r.body.reciboCuota as { importe: number }).importe, 120);
});

test('alta normal: el recibo de la cuota nunca supera el precio del plan, nace hoy y no comparte id con la matrícula', async () => {
  for (const [malo, esperado] of [
    [{ ...RECIBO, importe: 120.01 }, 409], [{ ...RECIBO, importe: 0 }, 409], [{ ...RECIBO, importe: -5 }, 409], [{ ...RECIBO, importe: '120' }, 409],
    [{ ...RECIBO, fechaVencimiento: '2026-12-01' }, 400], [{ ...RECIBO, id: 'rec-mat12345' }, 400], [{ ...RECIBO, id: 'malo' }, 400], [{ ...RECIBO, concepto: '' }, 400],
  ] as const) {
    const x = deps();
    assert.equal((await asignarPlan(x.d, sesion('PROPIETARIO'), { ...NORMAL, reciboCuota: malo })).status, esperado, JSON.stringify(malo));
    assert.equal(x.peticiones.length, 0);
  }
  // Un bono no se prorratea: aunque el estudio cobre la parte proporcional, se cobra entero.
  for (const proporcional of [true, false]) {
    const r = await asignarPlan(deps({ proporcional }).d, sesion('PROPIETARIO'), { ...NORMAL, reciboCuota: { ...RECIBO, importe: 47.33 } });
    assert.equal(r.status, 409, String(proporcional));
    assert.equal(r.body.codigo, 'ALTA_CAMBIADA');
  }
});

// La cuota mensual con «Cobrar la parte proporcional» el 19-dic: lo que calcula la pantalla.
const cicloCuota = (prorrateo: boolean, anterior: Parameters<typeof cicloYCobroDeAlta>[5] = null) =>
  cicloYCobroDeAlta({ tipo: 'MENSUAL', sesiones: null, validezDias: null, precio: 69, periodicidadMeses: 1 }, '2026-12-19T10:00:00.000Z', HOY, prorrateo, 3, anterior);
const altaCuota = (c: ReturnType<typeof cicloCuota>, extra: Record<string, unknown> = {}) => ({
  ...NORMAL, planId: 'plan-cuota',
  suscripcion: { ...SUS, fechaFin: c.fechaFin, sesionesRestantes: c.sesionesRestantes },
  reciboCuota: c.importe > 0 ? { ...RECIBO, id: `${c.prefijoRecibo}alta12345`, concepto: 'Mensual', importe: c.importe } : null,
  ...extra,
});

test('alta con prorrateo: el servidor calcula el ciclo y el importe; lo que no coincide no se guarda', async () => {
  const pr = cicloCuota(true);
  assert.ok(pr.importe > 0 && pr.importe < 69 && pr.fechaFin === '2026-12-31', JSON.stringify(pr));
  const ok = deps({ proporcional: true });
  assert.equal((await asignarPlan(ok.d, sesion('RECEPCION'), altaCuota(pr))).status, 200);
  assert.equal(ok.peticiones[0].reciboCuota?.importe, pr.importe);
  assert.equal(ok.peticiones[0].suscripcion.fecha_fin, '2026-12-31');

  // ALTO de la revisión: con el prorrateo activo, ni gratis, ni más barato, ni sin recibo.
  for (const malo of [
    altaCuota(pr, { reciboCuota: null }),
    altaCuota(pr, { reciboCuota: { ...RECIBO, id: `${pr.prefijoRecibo}alta12345`, importe: 0.5 } }),
    altaCuota(pr, { reciboCuota: { ...RECIBO, id: `${pr.prefijoRecibo}alta12345`, importe: pr.importe - 0.01 } }),
    altaCuota(pr, { suscripcion: { ...SUS, fechaFin: '2027-01-18', sesionesRestantes: null } }),
    altaCuota(pr, { suscripcion: { ...SUS, fechaFin: '2026-12-20', sesionesRestantes: null } }),
  ]) {
    const x = deps({ proporcional: true });
    const r = await asignarPlan(x.d, sesion('RECEPCION'), malo);
    assert.equal(r.status, 409, JSON.stringify(malo.reciboCuota ?? malo.suscripcion));
    assert.equal(x.peticiones.length, 0);
  }
  // El recibo parcial, y solo él, lleva el prefijo del prorrateo.
  const sinPrefijo = altaCuota(pr, { reciboCuota: { ...RECIBO, concepto: 'Mensual', importe: pr.importe } });
  assert.equal((await asignarPlan(deps({ proporcional: true }).d, sesion('RECEPCION'), sinPrefijo)).status, 400);
  const entera = cicloCuota(false);
  const conPrefijo = altaCuota(entera, { reciboCuota: { ...RECIBO, id: 'rec-prorrateo-alta12345', concepto: 'Mensual', importe: 69 } });
  assert.equal((await asignarPlan(deps().d, sesion('RECEPCION'), conPrefijo)).status, 400);
});

test('alta con prorrateo: un CAMBIO de cuota (lo que se da de baja es mensual) se cobra entero; lo decide la base, no la pantalla', async () => {
  const cambio = { contexto: { sustituyeCuotaActiva: true, periodoAnterior: null }, proporcional: true };
  const entera = cicloCuota(false);
  const x = deps(cambio);
  assert.equal((await asignarPlan(x.d, sesion('PROPIETARIO'), altaCuota(entera, { cancelar: ['sus-viejo1234'] }))).status, 200);
  assert.equal(x.peticiones[0].reciboCuota?.importe, 69);
  // La pantalla no puede ahorrarse el cambio diciendo que es un alta.
  assert.equal((await asignarPlan(deps(cambio).d, sesion('PROPIETARIO'), altaCuota(cicloCuota(true), { cancelar: ['sus-viejo1234'] }))).status, 409);
});

test('alta con prorrateo: el periodo que ya tenía cobrado no se cobra otra vez, y no se puede inventar', async () => {
  const anterior = { fechaFin: '2027-01-05', estado: 'pagado' as const };
  const heredada = cicloCuota(true, anterior);
  assert.equal(heredada.importe, 0);
  const x = deps({ proporcional: true, contexto: { sustituyeCuotaActiva: false, periodoAnterior: anterior } });
  assert.equal((await asignarPlan(x.d, sesion('PROPIETARIO'), altaCuota(heredada))).status, 200);
  assert.equal(x.peticiones[0].reciboCuota, null);
  // Sin periodo anterior en la base, decir que lo tenía (sin recibo y hasta el 5-ene) no cuela.
  assert.equal((await asignarPlan(deps({ proporcional: true }).d, sesion('PROPIETARIO'), altaCuota(heredada))).status, 409);
  const sinLeer = deps({ proporcional: true, contexto: null });
  assert.equal((await asignarPlan(sinLeer.d, sesion('PROPIETARIO'), altaCuota(cicloCuota(true)))).status, 500);
});

test('alta normal sin prorrateo: un plan con precio se cobra entero; ni sin recibo (eso es una cortesía) ni por menos', async () => {
  for (const reciboCuota of [null, { ...RECIBO, importe: 119.99 }]) {
    const x = deps();
    assert.equal((await asignarPlan(x.d, sesion('RECEPCION'), { ...NORMAL, reciboCuota })).status, 409);
    assert.equal(x.peticiones.length, 0);
  }
  const cuota = altaCuota(cicloCuota(true));
  assert.equal((await asignarPlan(deps({ proporcional: null }).d, sesion('RECEPCION'), cuota)).status, 500, 'sin saber el ajuste no se adivina');
});

test('alta normal: el ciclo es exactamente el del plan; ni más sesiones ni más ni menos días', async () => {
  for (const [proporcional, suscripcion, esperado] of [
    [false, { ...SUS, sesionesRestantes: 11 }, 409], [false, { ...SUS, sesionesRestantes: 9 }, 409],
    [false, { ...SUS, fechaFin: '2027-03-20' }, 409], [false, { ...SUS, fechaFin: '2027-03-18' }, 409],
    [false, { ...SUS, fechaFin: null }, 409], [true, { ...SUS, fechaFin: '2027-03-20' }, 409],
    [true, { ...SUS, fechaFin: '2027-01-31' }, 409], [false, SUS, 200], [true, SUS, 200],
  ] as const) {
    const x = deps({ proporcional });
    assert.equal((await asignarPlan(x.d, sesion('PROPIETARIO'), { ...NORMAL, suscripcion })).status, esperado, JSON.stringify([proporcional, suscripcion]));
  }
});

test('alta: fechas, sesiones e ids se validan antes de escribir', async () => {
  for (const cambio of [
    { suscripcion: { ...SUS, fechaInicio: '2026-11-01' } }, { suscripcion: { ...SUS, fechaFin: '2026-12-01' } },
    { suscripcion: { ...SUS, fechaFin: 'mañana' } }, { suscripcion: { ...SUS, sesionesRestantes: -1 } },
    { suscripcion: { ...SUS, sesionesRestantes: 2.5 } }, { suscripcion: { ...SUS, id: 'x' } },
    { matriculaReciboId: 'x' }, { cancelar: 'sus-viejo1234' }, { cancelar: ['mal o'] }, { cancelar: [''] },
    { cancelar: ['sus-viejo1234', 'sus-viejo1234'] }, { cancelar: ['sus-abc12345'] },
    { cancelar: Array.from({ length: 51 }, (_, i) => `sus-viejo${1000 + i}`) }, { modo: 'OTRO' },
  ]) {
    const x = deps();
    assert.equal((await asignarPlan(x.d, sesion('PROPIETARIO'), { ...NORMAL, ...cambio })).status, 400, JSON.stringify(cambio).slice(0, 80));
    assert.equal(x.peticiones.length, 0);
  }
});

test('alta: lo que se da de baja puede tener ids importados o encadenados (la base exige todas sus activas)', async () => {
  for (const id of ['imp_12345', `sus-camb-${'sus-renov-'.repeat(8)}abc123`]) {
    const x = deps();
    assert.equal((await asignarPlan(x.d, sesion('PROPIETARIO'), { ...NORMAL, cancelar: [id] })).status, 200, id);
    assert.deepEqual(x.peticiones[0].cancelar, [id]);
  }
});

test('alta: con una cuota pausada, la base no deja asignar otra mensual y se explica', async () => {
  const r = await asignarPlan(deps({ tx: { ok: false, codigo: 'CUOTA_PAUSADA', mensaje: 'x' } }).d, sesion('PROPIETARIO'), NORMAL);
  assert.equal(r.status, 409);
  assert.match(String(r.body.error), /pausada/);
});

test('alta: el estudio del cuerpo se ignora; socia o plan de otro estudio → 404; plan desactivado → 409', async () => {
  const x = deps();
  await asignarPlan(x.d, sesion('PROPIETARIO'), { ...NORMAL, studioId: 'otro' });
  assert.equal(x.peticiones[0].studioId, 'studio-1');
  assert.equal(x.peticiones[0].auditoria.sesion.studioId, 'studio-1');
  assert.equal((await asignarPlan(deps().d, sesion('PROPIETARIO'), { ...NORMAL, socioId: 'soc-ajena' })).status, 404);
  assert.equal((await asignarPlan(deps({ plan: null }).d, sesion('PROPIETARIO'), NORMAL)).status, 404);
  assert.equal((await asignarPlan(deps({ plan: { ...BONO, activo: false } }).d, sesion('PROPIETARIO'), NORMAL)).status, 409);
});

test('matrícula eximida: va en la misma transacción que el alta, con su auditoría (importe y motivo)', async () => {
  const x = deps({ ajuste: true });
  const r = await asignarPlan(x.d, sesion('RECEPCION'), EXENCION);
  assert.equal(r.status, 200);
  assert.equal(r.body.matriculaEximida, true);
  const p = x.peticiones[0];
  assert.equal(p.matricula, 'EXIMIR');
  assert.equal(p.suscripcion.es_cortesia, false);
  assert.ok(p.reciboCuota, 'el plan se cobra; solo se perdona la matrícula');
  assert.equal(p.auditoria.contexto.accion, 'MATRICULA_EXIMIDA');
  assert.equal(p.auditoria.contexto.importe, 30);
  assert.equal(p.auditoria.contexto.motivo_exencion, 'Vuelve tras lesión, acordado con dirección');
  assert.deepEqual(p.auditoria.antes, { matricula_a_cobrar: 30 });
});

test('si la transacción no se completa, la respuesta lo dice y no hay nada guardado a medias', async () => {
  const casos: Array<[ResultadoTx, number, string | undefined]> = [
    [{ ok: false, codigo: 'NADA_QUE_EXIMIR', mensaje: 'x' }, 409, 'NADA_QUE_EXIMIR'],
    [{ ok: false, codigo: 'CUPO_ALTAS_LLENO', mensaje: 'x' }, 409, 'CUPO_ALTAS_LLENO'],
    [{ ok: false, codigo: 'SALDO_EN_PLAN_ANTERIOR', mensaje: 'x' }, 409, 'SALDO_EN_PLAN_ANTERIOR'],
    [{ ok: false, codigo: 'PLAN_ANTERIOR_CAMBIADO', mensaje: 'x' }, 409, 'PLAN_ANTERIOR_CAMBIADO'],
    [{ ok: false, codigo: 'PLAN_NO_VALIDO', mensaje: 'x' }, 409, 'PLAN_NO_VALIDO'],
    [{ ok: false, codigo: 'SOCIA_NO_ENCONTRADA', mensaje: 'x' }, 404, 'SOCIA_NO_ENCONTRADA'],
    [{ ok: false, codigo: 'ERROR', mensaje: 'x' }, 500, undefined],
  ];
  for (const [tx, status, codigo] of casos) {
    const r = await asignarPlan(deps({ tx }).d, sesion('PROPIETARIO'), EXENCION);
    assert.equal(r.status, status, tx.ok ? '' : tx.codigo);
    assert.equal(r.body.codigo, codigo);
    assert.equal(r.body.ok, undefined);
  }
});

test('reintento de la MISMA alta: devuelve lo hecho con sus recibos (todo se guardó junto); otra fila con ese id → 409', async () => {
  const recibos: ReciboLeido[] = [
    { id: 'rec-alta12345', suscripcion_id: 'sus-abc12345', concepto: 'Bono 10', importe: 120, fecha_vencimiento: HOY },
    { id: 'rec-mat12345', suscripcion_id: null, concepto: 'Matrícula — Bono 10', importe: 30, fecha_vencimiento: HOY },
  ];
  const dup: ResultadoTx = { ok: false, codigo: 'DUPLICADO', mensaje: 'dup' };
  const guardada = { estado: 'ACTIVA', fecha_inicio: '2026-12-18', fecha_fin: '2027-03-18', sesiones_restantes: 9, baja_al_vencer: false };
  const ex = (o: Partial<SuscripcionLeida>): SuscripcionLeida => ({ socio_id: 'soc-1', plan_id: 'plan-bono', es_cortesia: false, ...guardada, ...o });
  const x = deps({ tx: dup, existente: ex({}), recibos });
  const r = await asignarPlan(x.d, sesion('PROPIETARIO'), NORMAL);
  assert.equal(r.status, 200);
  assert.equal(r.body.yaHecho, true);
  // Devuelve lo GUARDADO (el primer intento), no lo que pide este reintento.
  assert.deepEqual(
    (({ fecha_inicio, fecha_fin, sesiones_restantes }) => ({ fecha_inicio, fecha_fin, sesiones_restantes }))(r.body.suscripcion as SuscripcionLeida),
    { fecha_inicio: '2026-12-18', fecha_fin: '2027-03-18', sesiones_restantes: 9 });
  assert.equal((r.body.reciboMatricula as { importe: number }).importe, 30);
  for (const existente of [ex({ socio_id: 'soc-2' }), ex({ es_cortesia: true })]) {
    assert.equal((await asignarPlan(deps({ tx: dup, existente }).d, sesion('PROPIETARIO'), NORMAL)).status, 409);
  }
  // Guardada como otra cosa (p. ej. sin exención) → no se anuncia lo que no se hizo.
  for (const accionGuardada of ['MATRICULA_EXIMIDA', null]) {
    const otra = deps({ tx: dup, existente: ex({}), recibos, accionGuardada });
    assert.equal((await asignarPlan(otra.d, sesion('PROPIETARIO'), NORMAL)).status, 409, String(accionGuardada));
  }
  const sinLeer = deps({ tx: dup, existente: ex({}), recibos: null });
  assert.equal((await asignarPlan(sinLeer.d, sesion('PROPIETARIO'), NORMAL)).status, 500);
});

test('las acciones existen en la pantalla de auditoría', () => {
  for (const a of ['PLAN_ASIGNADO', 'CORTESIA_ASIGNADA', 'MATRICULA_EXIMIDA']) assert.ok(a in ACCIONES, a);
});

// ── La transacción (SQL) y su enchufe ───────────────────────────────────────

test('transacción: una sola función guarda alta, recibos, matrícula, bajas y auditoría; solo el servidor la llama', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261220203152_membresias_altas_y_bajas_en_servidor.sql', import.meta.url), 'utf8');
  for (const parte of [
    /insert into public\.suscripciones/, /insert into public\.recibos/, /insert into public\.auditoria_estudio/,
    /update public\.suscripciones set estado = 'CANCELADA'/, /public\.reservar_matricula\(v_plan\.id, p_studio_id\)/,
    // Candado sobre la clienta: la matrícula se cobra una vez aunque haya dos altas a la vez.
    /from public\.socios where id = p_socio_id and studio_id = p_studio_id for update/,
    // Primer plan de pago: la MISMA condición que el TPV.
    /pt\.id is null or \(not pt\.es_prueba and pt\.tipo <> 'PUNTUAL' and not s\.es_cortesia\)/,
    /raise exception 'NADA_QUE_EXIMIR'/, /perform public\.tarifa_altas_exigir\(v_plan\.id, p_studio_id\)/,
    // Lo que se da de baja lo decide la base (nunca dos cuotas activas) y no toca Stripe.
    /if v_esperadas is distinct from/, /raise exception 'CUOTA_STRIPE'/,
    // Candados: clienta, estudio y después lo demás (sin cruces con la lista de espera).
    /for update;\s+if not found then\s+raise exception 'SOCIA_NO_ENCONTRADA' using errcode = 'P0002';\s+end if;\s+-- [^\n]*\n\s+perform pg_advisory_xact_lock\(hashtextextended\('capacidad:' \|\| p_studio_id, 0\)\)/,
    // La matrícula 'NO' es solo de una cortesía.
    /\(p_matricula = 'NO'\) is distinct from coalesce\(\(p_suscripcion ->> 'es_cortesia'\)::boolean, false\)/,
    /perform public\.capacidad_exigir\(v_plan\.id, p_studio_id, null, false\)/,
    /if v_estudio_existente = p_studio_id then\s+raise exception 'DUPLICADO' using errcode = '23505'/,
    /'recibos_anulados', v_anulados/,
    /raise exception 'SALDO_EN_PLAN_ANTERIOR'/, /raise exception 'PLAN_ANTERIOR_CAMBIADO'/,
    /if p_auditoria is null or \(/,
    /p_recibo_cuota ->> 'suscripcion_id' is distinct from v_sus_id/,
    /revoke all on function public\.asignar_plan_completo\(text, text, jsonb, jsonb, text, text, text\[\], jsonb\) from authenticated;/,
  ]) assert.match(sql, parte);
  assert.doesNotMatch(sql, /current_date/, 'el día lo pone el servidor (día del estudio)');
  const depsReales = readFileSync(new URL('./cortesia-deps.ts', import.meta.url), 'utf8');
  assert.match(depsReales, /admin\.rpc\('asignar_plan_completo'/);
  assert.doesNotMatch(depsReales, /\.insert\(/, 'nada de escrituras sueltas');
  const ruta = readFileSync(new URL('../../app/api/suscripciones/asignar/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /verificarSesionStaff\(req\)/);
  assert.match(ruta, /asignarPlan\(depsCortesiaSupabase\(admin\), sesion, cuerpo\)/);
});

test('panel: la ficha no exime aparte y solo anuncia «eximida» si lo confirmó el servidor', () => {
  // El alta vive en el hook compartido por la ficha y «Contratadas» (Membresías).
  const ficha = readFileSync(new URL('../../components/clientas/ficha-clienta.tsx', import.meta.url), 'utf8');
  const gestion = readFileSync(new URL('../../components/membresias/gestion-membresia.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(ficha, /eximirMatriculaServidor|asignarCortesiaServidor/);
  assert.doesNotMatch(gestion, /eximirMatriculaServidor|asignarCortesiaServidor/);
  assert.match(ficha, /useGestionMembresia\(/);
  assert.match(gestion, /asignado\.matriculaEximida \?/);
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
  assert.deepEqual(decidirMatricula({ matriculaCatalogo: 30, planesPrevios: null, esCortesia: false, eximida: false }), { cobrar: false, motivo: 'NO_SE_SABE' });
});

test('matrícula: el TPV descuenta las cortesías con la misma regla', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261220140000_cortesia_permiso_y_matricula.sql', import.meta.url), 'utf8');
  assert.match(sql, /NOT pt\.es_prueba AND pt\.tipo <> 'PUNTUAL' AND NOT s\.es_cortesia/);
  assert.match(sql, /CORTESIA_SOLO_SERVIDOR/);
});

test('matrícula: el aviso de promoción usa la misma condición que reservar_matricula', async () => {
  const { promocionMatriculaVigente } = await import('./primer-plan.ts');
  assert.equal(promocionMatriculaVigente({}, HOY), false, 'sin promoción');
  assert.equal(promocionMatriculaVigente({ matriculaGratisHasta: HOY }, HOY), true, 'el último día cuenta');
  assert.equal(promocionMatriculaVigente({ matriculaGratisHasta: '2026-12-18' }, HOY), false);
  assert.equal(promocionMatriculaVigente({ matriculaGratisCupos: 4, matriculaGratisUsados: 3 }, HOY), true);
  assert.equal(promocionMatriculaVigente({ matriculaGratisCupos: 4, matriculaGratisUsados: 4 }, HOY), false);
});

test('una cortesía no pasa a ser de pago: ni la alumna la renueva desde la app, ni el panel le quita la baja o la reactiva', () => {
  const ruta = readFileSync(new URL('../../app/api/public/renovar-plan/route.ts', import.meta.url), 'utf8');
  assert.match(ruta, /if \(sus\.es_cortesia === true\)/);
  assert.ok(ruta.indexOf('sus.es_cortesia === true') < ruta.indexOf('renovacionPorLaAlumna('), 'se rechaza antes de ofrecer el cobro');
  const sql = readFileSync(new URL('../../supabase/migrations/20261220203152_membresias_altas_y_bajas_en_servidor.sql', import.meta.url), 'utf8');
  assert.match(sql, /CORTESIA_NO_SE_RENUEVA/);
  assert.match(sql, /before insert or update of es_cortesia, baja_al_vencer, estado, plan_id, fecha_fin on public\.suscripciones/);
  // Ni se alarga ni se cambia de plan desde el navegador; y el personal no inserta suscripciones.
  assert.match(sql, /or new\.plan_id is distinct from old\.plan_id\s+or \(new\.fecha_fin is distinct from old\.fecha_fin/);
  // Y el panel no cambia de clienta/plan/Stripe ni regala sesiones o fechas a ninguna suscripción.
  assert.match(sql, /create trigger trg_suscripciones_panel_limites\s+before update on public\.suscripciones/);
  assert.match(sql, /raise exception 'CUOTA_DUPLICADA'/);
  // La matrícula cuenta también una venta de la Caja aún sin entregar.
  assert.match(sql, /l\.tipo = 'PLAN' and l\.suscripcion_id is null/);
  assert.match(sql, /drop policy if exists suscripciones_escritura_insert on public\.suscripciones;/);
  // El TPV, con el mismo candado sobre la clienta que el alta del panel.
  assert.match(sql, /PERFORM 1 FROM public\.socios WHERE id = p_socio_id AND studio_id = p_studio_id FOR UPDATE/);
  assert.match(sql, /la cuota es una cortesía/);
});

test('alta con prorrateo: el periodo heredado que usó el servidor viaja a la base para comprobarlo dentro de la transacción', async () => {
  const periodo = { fechaFin: '2026-12-31', estado: 'pagado' as const };
  const { d, peticiones } = deps({ proporcional: true, plan: CUOTA, contexto: { sustituyeCuotaActiva: false, periodoAnterior: periodo } });
  const esperado = cicloYCobroDeAlta(CUOTA, '2026-12-19T10:00:00.000Z', HOY, true, 3, periodo);
  const r = await asignarPlan(d, sesion('PROPIETARIO'), {
    ...NORMAL, planId: 'plan-cuota', suscripcion: { ...SUS, fechaFin: esperado.fechaFin, sesionesRestantes: null }, reciboCuota: null,
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(
    { a: peticiones[0].auditoria.contexto.prorrateo_aplicable, p: peticiones[0].auditoria.contexto.periodo_heredado },
    { a: true, p: { fecha_fin: '2026-12-31', estado: 'pagado' } },
  );
  const { d: d2, peticiones: p2 } = deps();
  await asignarPlan(d2, sesion('PROPIETARIO'), NORMAL);
  assert.equal(p2[0].auditoria.contexto.prorrateo_aplicable, false, 'sin prorrateo la base no lo recalcula');

  const sql = readFileSync(new URL('../../supabase/migrations/20261220203152_membresias_altas_y_bajas_en_servidor.sql', import.meta.url), 'utf8');
  assert.match(sql, /create or replace function public\.periodo_cuota_anterior\(/);
  assert.match(sql, /for share;/);
  assert.match(sql, /raise exception 'PERIODO_CAMBIADO'/);
  // Stripe: solo otra cuota mensual la sustituye.
  assert.match(sql, /and not \(v_plan\.tipo <> 'MENSUAL' and \(coalesce\(pt\.tipo = 'MENSUAL', false\) or s\.stripe_subscription_id is not null\)\)/);
  // La diferencia respeta el cupo y la capacidad.
  assert.match(sql, /Cupo y capacidad como el alta/);
});
