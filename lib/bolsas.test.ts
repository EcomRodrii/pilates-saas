import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esRechazoDeBonoCombinado, leerBolsas, porQueNoPaga, rechazoDeBonoCombinado } from './bolsas.ts';
import { bonoConsumible, bonoDevolvible, cicloInicialDe, seArreglaComprando, tieneEntitlementActivo } from './bono-logic.ts';
import { bonoActivo } from './bonos-portal.ts';
import { datosDeTarjeta } from './planes/cifras-paquetes.ts';
import { erroresPlan, formularioAPlan, planAFormulario, planVacio, resumenCondicionesPlan, type FormularioPlan } from './planes/formulario.ts';
import { saldoDeBolsas, textoReparto, textosCompartidas } from './planes/reparto-texto.ts';
import { coberturaDeClase, resolutorCobertura, textoCobertura } from './reservar/cobertura.ts';
import { bonoParaClase, porQueNoCubreSuBono, tieneBonoQueNoCubre } from './student/bono-cubre.ts';
import { comoVienes } from './student/como-vienes.ts';
import { bonoDeSuscripcion } from './student/mapeo.ts';
import { catalogoTienda, paraQueClases, renovacionDeCuota, resumenProducto, vigenciaDeCompra } from './student/tienda.ts';
import type { Bolsa, PlanTarifa, Suscripcion, TipoClase } from './types.ts';

// Bonos combinados: pago único con una bolsa de sesiones por actividad. Datos inventados; las reglas de la base se
// prueban aparte, contra Postgres (supabase/tests/bonos-combinados.test.ts).

const HOY = '2026-08-17';
const NOMBRES = new Map([['ref', 'Reformer'], ['yoga', 'Yoga'], ['fue', 'Pilates Fuerza'], ['bar', 'Barre']]);

/** 2 de Reformer y 2 a repartir entre Yoga y Pilates Fuerza. */
const COMPARTIDO = [{ id: 'g1', sesiones: 2, tipos: ['ref'] }, { id: 'g2', sesiones: 2, tipos: ['yoga', 'fue'] }];
/** 2 de Yoga y 2 de Pilates Fuerza, sin mezclar. */
const ESTRICTO = [{ id: 'g1', sesiones: 2, tipos: ['yoga'] }, { id: 'g2', sesiones: 2, tipos: ['fue'] }];

const bolsas = (reparto: typeof COMPARTIDO, ...restantes: number[]): Bolsa[] =>
  reparto.map((g, i) => ({ ...g, restantes: restantes[i] ?? g.sesiones }));

const plan = (o: Partial<PlanTarifa> = {}): PlanTarifa => ({
  id: 'p1', studioId: 's', nombre: 'Combinado 4', descripcion: null, precio: 69, tipo: 'BONO', sesiones: 4, validezDias: 30, activo: true,
  repartoSesiones: COMPARTIDO, tiposClaseIds: ['ref', 'yoga', 'fue'], ...o,
} as PlanTarifa);

const sus = (b: Bolsa[] | undefined, o: Partial<Suscripcion> = {}): Suscripcion => ({
  id: 'sus1', studioId: 's', socioId: 'ana', planId: 'p1', estado: 'ACTIVA', fechaInicio: '2026-08-10', fechaFin: '2026-09-09',
  sesionesRestantes: b ? b.reduce((n, x) => n + x.restantes, 0) : 4, stripeSubscriptionId: null, ...(b ? { bolsas: b } : {}), ...o,
} as Suscripcion);

// ── La regla ────────────────────────────────────────────────────────────────

test('cada actividad gasta solo de su bolsa, y la compartida es un único saldo', () => {
  const paga = (b: Bolsa[], tipoClaseId: string) => porQueNoPaga({ bolsas: b, fechaFin: '2026-09-09' }, { tipoClaseId, hoyISO: HOY });
  assert.equal(paga(bolsas(COMPARTIDO), 'ref'), null);
  assert.equal(paga(bolsas(COMPARTIDO, 0, 2), 'ref'), 'BOLSA_AGOTADA', 'las dos que quedan son de otra actividad');
  assert.equal(paga(bolsas(COMPARTIDO, 0, 1), 'fue'), null);
  assert.equal(paga(bolsas(COMPARTIDO, 2, 0), 'yoga'), 'BOLSA_AGOTADA');
  assert.equal(paga(bolsas(COMPARTIDO, 2, 0), 'fue'), 'BOLSA_AGOTADA');
  assert.equal(paga(bolsas(ESTRICTO, 0, 2), 'yoga'), 'BOLSA_AGOTADA', 'en el estricto, Yoga no toma las de Fuerza');
  assert.equal(paga(bolsas(COMPARTIDO), 'bar'), 'NO_CUBRE');
});

test('la clase tiene que caer dentro de la caducidad; el último día vale entero', () => {
  const con = (diaClaseISO: string, hoyISO = HOY) =>
    porQueNoPaga({ bolsas: bolsas(COMPARTIDO), fechaFin: '2026-09-09' }, { tipoClaseId: 'ref', hoyISO, diaClaseISO });
  assert.equal(con('2026-09-09'), null);
  assert.equal(con('2026-09-10'), 'CADUCA_ANTES');
  assert.equal(con('2026-09-10', '2026-09-10'), 'CADUCADO');
});

test('lo que no son bolsas se lee como un bono de siempre, no como uno vacío', () => {
  for (const malo of [null, undefined, [], {}, 'x', [{ id: 'g1' }], [{ id: 'g1', sesiones: 1.5, tipos: [], restantes: 1 }]]) {
    assert.equal(leerBolsas(malo), null);
  }
  assert.equal(leerBolsas(bolsas(COMPARTIDO))?.length, 2);
});

// ── Lo que se le dice ───────────────────────────────────────────────────────

test('cada rechazo tiene su motivo, y ninguno se confunde con otro', () => {
  const motivo = (s: Suscripcion[], tipoClaseId: string, diaClaseISO = '2026-08-20') =>
    rechazoDeBonoCombinado('ana', s, { tipoClaseId, hoyISO: HOY, diaClaseISO });
  const agotada = motivo([sus(bolsas(COMPARTIDO, 0, 2))], 'ref');
  assert.equal(agotada?.codigo, 'bolsa-agotada');
  assert.equal(agotada?.error, 'Ya has usado las sesiones de tu bono para esta actividad. Las 2 que te quedan son para otras actividades');
  assert.match(agotada!.enPanel, /^Ya ha usado .* le quedan/);
  assert.equal(motivo([sus(bolsas(COMPARTIDO))], 'ref', '2026-09-20')?.error, 'Tu bono caduca el 9 de septiembre, antes de esta clase');
  assert.equal(motivo([sus(bolsas(COMPARTIDO), { fechaFin: '2026-08-16' })], 'ref')?.codigo, 'bono-caducado');
  assert.equal(motivo([sus(bolsas(COMPARTIDO))], 'bar'), null, 'no habla de esa actividad: vale el mensaje de siempre');
  assert.equal(motivo([sus(bolsas(COMPARTIDO))], 'ref'), null, 'la paga');
  assert.equal(motivo([sus(bolsas(COMPARTIDO, 0, 2)), sus(bolsas(COMPARTIDO), { id: 'sus2' })], 'ref'), null, 'la paga el otro bono');
  assert.equal(motivo([sus(bolsas(COMPARTIDO, 0, 2), { socioId: 'otra' })], 'ref'), null, 'el bono de otra persona no cuenta');
});

test('los tres rechazos se arreglan comprando otro bono', () => {
  for (const [s, dia] of [[sus(bolsas(COMPARTIDO, 0, 2)), '2026-08-20'], [sus(bolsas(COMPARTIDO)), '2026-09-20'], [sus(bolsas(COMPARTIDO), { fechaFin: '2026-08-16' }), '2026-08-20']] as const) {
    const r = rechazoDeBonoCombinado('ana', [s], { tipoClaseId: 'ref', hoyISO: HOY, diaClaseISO: dia })!;
    assert.ok(esRechazoDeBonoCombinado(r.error), r.error);
    assert.ok(seArreglaComprando(r.error), r.error);
  }
  assert.equal(esRechazoDeBonoCombinado('La clase está completa'), false);
});

// ── Elegir y devolver ───────────────────────────────────────────────────────

test('se gasta el que sirve para esa clase, con el saldo de su bolsa', () => {
  const elegido = (s: Suscripcion[], tipo: string, dia?: string) => bonoConsumible('ana', s, [plan()], HOY, tipo, dia);
  assert.equal(elegido([sus(bolsas(COMPARTIDO, 1, 2))], 'ref')?.sesionesRestantes, 1);
  assert.equal(elegido([sus(bolsas(COMPARTIDO, 0, 2))], 'ref'), null);
  assert.equal(elegido([sus(bolsas(COMPARTIDO))], 'ref', '2026-09-10'), null);
  assert.equal(elegido([sus(bolsas(COMPARTIDO)), sus(bolsas(COMPARTIDO), { id: 'sus0', fechaFin: '2026-08-30' })], 'ref')?.suscripcion.id, 'sus0', 'antes el que caduca antes');
  assert.equal(tieneEntitlementActivo('ana', [sus(bolsas(COMPARTIDO, 0, 2))], [plan()], HOY, 'ref'), false);
  assert.equal(tieneEntitlementActivo('ana', [sus(bolsas(COMPARTIDO, 0, 2))], [plan()], HOY, 'yoga'), true);
});

test('sin saber de qué bolsa salió, no se inventa una devolución', () => {
  assert.equal(bonoDevolvible('ana', [sus(bolsas(COMPARTIDO, 1, 2))], [plan()], HOY, 'ref'), null);
});

// ── Comprar ─────────────────────────────────────────────────────────────────

test('la caducidad son los días exactos desde la compra, en el día del estudio', () => {
  const fin = (validezDias: number, ahora: string) => cicloInicialDe({ tipo: 'BONO', sesiones: 4, validezDias }, ahora).fechaFin;
  assert.equal(fin(30, '2027-01-31T12:00:00Z'), '2027-03-02', 'febrero de 28 días');
  assert.equal(fin(30, '2028-01-31T12:00:00Z'), '2028-03-01', 'febrero de 29');
  assert.equal(fin(30, '2026-04-15T12:00:00Z'), '2026-05-15', 'mes de 30');
  assert.equal(fin(30, '2026-07-15T12:00:00Z'), '2026-08-14', 'mes de 31');
  assert.equal(fin(30, '2027-03-10T12:00:00Z'), '2027-04-09', 'con el cambio de hora de marzo por medio');
  assert.equal(fin(30, '2026-10-10T12:00:00Z'), '2026-11-09', 'con el de octubre');
  assert.equal(fin(30, '2026-08-16T22:30:00Z'), '2026-09-16', 'a las 00:30 de Madrid ya es el día siguiente');
});

// ── El editor ───────────────────────────────────────────────────────────────

const form = (o: Partial<FormularioPlan> = {}): FormularioPlan => ({
  ...planVacio(), nombre: 'Combinado 4', precio: '69', tipo: 'BONO', validezDias: '30',
  reparto: COMPARTIDO.map((g) => ({ ...g, sesiones: String(g.sesiones) })), ...o,
});

test('el editor guarda el bono combinado: el total es la suma, sin topes ni renovación', () => {
  assert.deepEqual(erroresPlan(form()), {});
  const d = formularioAPlan(form({ sesiones: '99', limiteSemanal: '3', limiteMensual: '8', esPrueba: true, plazaFijaConReparto: true }));
  assert.equal(d.sesiones, 4);
  assert.equal(d.validezDias, 30);
  assert.deepEqual(d.repartoSesiones, COMPARTIDO);
  assert.deepEqual(d.tiposClaseIds, ['ref', 'yoga', 'fue']);
  assert.deepEqual([d.limiteSemanal, d.limiteMensual, d.esPrueba, d.plazaFijaConReparto], [null, null, false, false]);
  assert.deepEqual(resumenCondicionesPlan(form()), ['4 sesiones', 'Válido durante 30 días desde la compra', 'Pago único: no se renueva']);
  const vuelta = planAFormulario({ ...d, id: 'p1', studioId: 's' } as PlanTarifa);
  assert.deepEqual(formularioAPlan(vuelta).repartoSesiones, COMPARTIDO);
});

test('el editor no redondea ni adivina: lo que no es un entero de 1 a 999 no se guarda', () => {
  const error = (sesiones: string) => erroresPlan(form({ reparto: [{ id: 'g1', sesiones, tipos: ['ref'] }] })).reparto;
  for (const malo of ['1,5', '1.5', '0', '-2', 'dos', '1000', '2e1']) assert.match(error(malo) ?? '', /número entero, de 1 a 999/, malo);
  assert.match(error('') ?? '', /cuántas sesiones/);
  assert.equal(error('2'), undefined);
  assert.match(erroresPlan(form({ reparto: [{ id: 'a', sesiones: '2', tipos: ['ref'] }, { id: 'b', sesiones: '2', tipos: ['ref'] }] })).reparto ?? '', /dos filas/);
  assert.match(erroresPlan(form({ validezDias: '' })).validezDias ?? '', /necesita caducidad/);
});

test('se explica cuáles comparten sesiones, y nunca «al mes»', () => {
  assert.deepEqual(textosCompartidas(COMPARTIDO, NOMBRES), ['Yoga y Pilates Fuerza comparten 2 sesiones en total']);
  assert.deepEqual(textosCompartidas(ESTRICTO, NOMBRES), []);
  assert.equal(textoReparto(COMPARTIDO, NOMBRES, { pagoUnico: true }), '2 de Reformer y 2 de Yoga o Pilates Fuerza');
  assert.equal(textoReparto(ESTRICTO, NOMBRES, { pagoUnico: true }), '2 de Yoga y 2 de Pilates Fuerza');
  assert.doesNotMatch(datosDeTarjeta(plan()).sesiones ?? '', /mes/);
});

// ── Web y widget ────────────────────────────────────────────────────────────

test('la web dice por qué no la cubre, y el saldo es el de esa actividad', () => {
  const con = (b: Bolsa[], tipoClaseId: string, diaClaseISO?: string) => coberturaDeClase({
    socioId: 'ana', suscripciones: [sus(b)], planesTarifa: [plan()], hoyISO: HOY, tipoClaseId, diaClaseISO, precioClaseSuelta: 20,
  });
  const cubre = con(bolsas(COMPARTIDO), 'ref');
  assert.deepEqual(cubre, { estado: 'BONO', planNombre: 'Combinado 4', sesionesRestantes: 2, porActividad: true });
  assert.match(textoCobertura(cubre), /te quedarán 1 para esta actividad/);
  const agotada = con(bolsas(COMPARTIDO, 0, 2), 'ref');
  assert.equal(agotada.estado, 'NO_CUBRE_ESTA_CLASE');
  assert.match(textoCobertura(agotada), /Ya has usado las sesiones de tu bono/);
  assert.match(textoCobertura(con(bolsas(COMPARTIDO), 'ref', '2026-09-20')), /caduca el 9 de septiembre, antes de esta clase/);
});

test('en un listado de varias semanas, cada clase se mira con su día', () => {
  const mirar = resolutorCobertura({ socioId: 'ana', suscripciones: [sus(bolsas(COMPARTIDO))], planesTarifa: [plan()], hoyISO: HOY, precioClaseSuelta: 20 });
  assert.equal(mirar('ref', '2026-09-09T20:00:00Z').estado, 'BONO');
  assert.equal(mirar('ref', '2026-09-09T22:30:00Z').estado, 'NO_CUBRE_ESTA_CLASE', 'en Madrid ya es el día 10');
});

test('«Mi cuenta» enseña lo que queda de cada actividad y no pide el saldo de una cuota', () => {
  const tipos = [...NOMBRES].map(([id, nombre]) => ({ id, studioId: 's', nombre }) as TipoClase);
  // La tarifa cambió después de comprar: manda lo comprado.
  const b = bonoActivo([sus(bolsas(COMPARTIDO, 0, 2))], [plan({ sesiones: 9, repartoSesiones: [{ id: 'z', sesiones: 9, tipos: ['bar'] }] })], tipos, 'ana')!.bonos[0];
  assert.deepEqual(b.porActividad, [
    { id: 'g1', actividades: 'Reformer', sesiones: 2, usadas: 2 },
    { id: 'g2', actividades: 'Yoga o Pilates Fuerza', sesiones: 2, usadas: 0 },
  ]);
  assert.equal(b.total, 4);
  assert.equal(b.repartoDe, undefined);
  assert.deepEqual(saldoDeBolsas(bolsas(ESTRICTO, 1, 2), NOMBRES).map((x) => [x.actividades, x.usadas]), [['Yoga', 1], ['Pilates Fuerza', 0]]);
});

// ── App de la alumna ────────────────────────────────────────────────────────

const enLaApp = (b: Bolsa[] | undefined, o: Partial<Suscripcion> = {}) =>
  bonoDeSuscripcion(sus(b, o), plan(), Date.parse(`${HOY}T10:00:00Z`), { nombresTipo: NOMBRES });

test('la app: cada clase ve el saldo de su actividad, no la suma', () => {
  const b = enLaApp(bolsas(COMPARTIDO, 1, 2));
  assert.equal(b.reparto, undefined, 'no es una cuota repartida');
  assert.deepEqual(b.bolsas?.map((x) => [x.actividades, x.restantes]), [['Reformer', 1], ['Yoga o Pilates Fuerza', 2]]);
  assert.equal(b.creditosTotales - b.creditosUsados, 3);
  const ref = bonoParaClase([b], 'ref', '2026-08-20')!;
  assert.equal(ref.creditosTotales - ref.creditosUsados, 1);
  assert.equal(ref.id, 'sus1');
  assert.equal(bonoParaClase([b], 'bar', '2026-08-20'), null);
  assert.equal(bonoParaClase([b], null, '2026-08-20'), null, 'sin actividad no hay bolsa que la pague');
  assert.equal(bonoParaClase([b], 'ref', '2026-09-10'), null);
});

test('la app: el motivo exacto antes de reservar', () => {
  const gastado = enLaApp(bolsas(COMPARTIDO, 0, 2));
  const porque = (b: typeof gastado, tipoClaseId: string, dia = '2026-08-20') => porQueNoCubreSuBono([b], { tipoClaseId, dia }, HOY);
  assert.match(porque(gastado, 'ref')!, /^Ya has usado las sesiones de tu bono para esta actividad/);
  assert.equal(porque(gastado, 'yoga'), null);
  assert.equal(porque(gastado, 'bar'), 'Tu bono no incluye este tipo de clase');
  assert.match(porque(enLaApp(bolsas(COMPARTIDO)), 'ref', '2026-09-20')!, /antes de esta clase/);
  assert.match(porque(enLaApp(bolsas(COMPARTIDO), { fechaFin: '2026-08-16' }), 'ref')!, /caducó el 16 de agosto/);
  assert.equal(tieneBonoQueNoCubre([gastado], 'ref', '2026-08-20'), true);
  const v = comoVienes({
    clase: { id: 'c1', tipo: 'Reformer', tipoClaseId: 'ref', precioSuelto: 20, sinPrecioSuelto: false, fecha: '2026-08-20' },
    bonos: [gastado], disp: 'disponible', reservas: [], yaNoSeReserva: false, planesTarifa: [], nombresTipo: {}, hoy: HOY,
  })!;
  assert.equal(v.caso, 'bono-no-cubre');
  assert.match(v.titulo, /^Ya has usado las sesiones/);
});

test('la app: un bono combinado gastado del todo está agotado, y el que vence hoy aún vale', () => {
  assert.equal(enLaApp(bolsas(COMPARTIDO, 0, 0)).estado, 'agotado');
  assert.equal(enLaApp(bolsas(COMPARTIDO), { fechaFin: HOY }).estado, 'activo');
});

test('la tienda dice qué incluye, hasta cuándo vale y que no se renueva', () => {
  const [p] = catalogoTienda([plan()], [], []);
  assert.equal(resumenProducto(p, NOMBRES), '2 de Reformer y 2 de Yoga o Pilates Fuerza');
  assert.equal(vigenciaDeCompra(p, new Date('2026-08-17T10:00:00Z')), 'Vale 30 días: si lo compras hoy, hasta el 16 de septiembre');
  assert.equal(renovacionDeCuota(p), 'Pago único: no se renueva.');
  assert.equal(paraQueClases(p, NOMBRES), 'Yoga y Pilates Fuerza comparten 2 sesiones en total');
});

test('un bono de siempre no cambia: ni bolsas, ni «por actividad», ni aviso de renovación', () => {
  const simple = plan({ repartoSesiones: null, tiposClaseIds: ['ref'] });
  const b = bonoDeSuscripcion(sus(undefined), simple, Date.parse(`${HOY}T10:00:00Z`));
  assert.equal(b.bolsas, undefined);
  assert.equal(bonoParaClase([b], 'ref', '2027-01-01'), b, 'el de siempre no mira el día de la clase');
  const [p] = catalogoTienda([simple], [], []);
  assert.equal(resumenProducto(p, NOMBRES), '4 clases');
  assert.equal(renovacionDeCuota(p), null);
});
