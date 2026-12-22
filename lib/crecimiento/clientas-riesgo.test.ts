import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  diasDe, diasSinPlan, ordenarRiesgo, registroDeAsistencia, riesgoDeClienta,
  type ClasePasada, type ContextoRiesgo, type EntradaRiesgo, type Riesgo,
} from './clientas-riesgo.ts';
import { masDias } from '../utils.ts';

const HOY = '2026-12-22';
const hace = (n: number) => masDias(HOY, -n);
const vino = (...dias: number[]): ClasePasada[] => dias.map(n => ({ dia: hace(n), comprobada: true }));
const ctx = (p: Partial<ContextoRiesgo> = {}): ContextoRiesgo => ({ hoy: HOY, registroDesde: hace(83), cerrados: new Set(), ...p });

/** Dos veces por semana en las 8 semanas de «antes»: 16 clases, unas 8 cada 4 semanas. */
const DOS_POR_SEMANA = Array.from({ length: 8 }, (_, i) => [30 + i * 7, 33 + i * 7]).flat();

function clienta(clases: ClasePasada[], p: Partial<EntradaRiesgo> = {}): EntradaRiesgo {
  const comprobadas = clases.filter(c => c.comprobada).map(c => c.dia).sort();
  return {
    estado: 'ACTIVA', ultimaAsistencia: comprobadas.at(-1) ?? null, primeraReserva: hace(200), primeraCompra: hace(200),
    clases, proximaClase: null, planes: [{ tipo: 'MENSUAL', fin: masDias(HOY, 20), bajaAlVencer: false }], enPausa: new Set(),
    historialPlanes: [{ inicio: hace(200), fin: null }], ...p,
  };
}

test('viene como siempre: no está en riesgo, ni aunque renueve mañana', () => {
  const e = clienta(vino(...DOS_POR_SEMANA, 1, 4, 8, 11, 15, 18, 22, 25), { planes: [{ tipo: 'MENSUAL', fin: masDias(HOY, 1), bajaAlVencer: false }] });
  assert.equal(riesgoDeClienta(e, ctx()), null);
});

test('ALTO a las 3 semanas justas sin venir; a los 20 días, todavía no', () => {
  assert.equal(riesgoDeClienta(clienta(vino(20)), ctx()), null);
  const r = riesgoDeClienta(clienta(vino(21)), ctx());
  assert.equal(r?.nivel, 'ALTO');
  assert.equal(r?.diasSinVenir, 21);
  assert.deepEqual(r?.porQue, ['Lleva 21 días sin venir. Su última clase fue el 1 dic.']);
});

test('MEDIO si viene menos de la mitad que antes; justo la mitad no', () => {
  const r = riesgoDeClienta(clienta(vino(...DOS_POR_SEMANA, 2, 9, 16)), ctx());
  assert.equal(r?.nivel, 'MEDIO');
  assert.deepEqual(r?.ritmo, { ahora: 3, antes: 8 });
  assert.deepEqual(r?.porQue, ['En las últimas 4 semanas ha venido 3 veces; a su ritmo de antes serían unas 8.']);
  assert.equal(riesgoDeClienta(clienta(vino(...DOS_POR_SEMANA, 2, 9, 16, 23)), ctx()), null);
});

test('la misma caída es ALTO si el plan vence en 7 días o menos, y no en 8', () => {
  const con = (dias: number, bajaAlVencer = false) =>
    riesgoDeClienta(clienta(vino(...DOS_POR_SEMANA, 2, 9), { planes: [{ tipo: 'MENSUAL', fin: masDias(HOY, dias), bajaAlVencer }] }), ctx());
  assert.equal(con(7)?.nivel, 'ALTO');
  assert.equal(con(7)?.vence, '2026-12-29');
  assert.match(con(7)!.porQue[1], /^Le toca renovar la cuota el 29 dic\.$/);
  assert.match(con(0, true)!.porQue[1], /^Su cuota vence el 22 dic y ya no se renueva\.$/);
  assert.equal(con(8)?.nivel, 'MEDIO');
});

test('si otro plan la deja seguir reservando, no vence nada', () => {
  const planes = [{ tipo: 'BONO', fin: masDias(HOY, 3), bajaAlVencer: false }];
  const r = (extra: EntradaRiesgo['planes']) => riesgoDeClienta(clienta(vino(...DOS_POR_SEMANA, 2), { planes: [...planes, ...extra] }), ctx());
  assert.match(r([])!.porQue[1], /^Su bono caduca el 25 dic\.$/);
  assert.match(r([{ tipo: 'PUNTUAL', fin: masDias(HOY, 5), bajaAlVencer: false }])!.porQue[1], /^Su clase suelta caduca el 27 dic\.$/);
  assert.equal(r([{ tipo: 'MENSUAL', fin: null, bajaAlVencer: false }])?.nivel, 'MEDIO');
  assert.equal(r([{ tipo: 'MENSUAL', fin: masDias(HOY, 30), bajaAlVencer: false }])?.nivel, 'MEDIO');
});

test('una clase en la que nadie pasó lista no es una falta', () => {
  const dudosa = (n: number): ClasePasada => ({ dia: hace(n), comprobada: false });
  // Última asistencia comprobada hace 40 días, pero tuvo clase sin comprobar hace 5.
  assert.equal(riesgoDeClienta(clienta([...vino(40), dudosa(5)]), ctx()), null);
  // Si aun así lleva 3 semanas, no se afirma que viniera aquel día.
  assert.deepEqual(riesgoDeClienta(clienta([...vino(73), dudosa(25)]), ctx())?.porQue, ['Lleva al menos 25 días sin venir. El 27 nov tenía clase y nadie pasó lista.']);
  // Y si aun contándolas a su favor cae, se dice «como mucho».
  const r = riesgoDeClienta(clienta([...vino(...DOS_POR_SEMANA, 9), dudosa(2)]), ctx());
  assert.match(r!.porQue[0], /ha venido como mucho 2 veces/);
});

test('los días de cierre no cuentan como ausencia ni como ritmo', () => {
  const cerrados = diasDe([{ desde: hace(10), hasta: hace(4) }, { desde: hace(5), hasta: hace(4) }], hace(400), HOY);
  assert.equal(cerrados.size, 7);
  assert.equal(riesgoDeClienta(clienta(vino(27)), ctx({ cerrados })), null, '27 días, 7 cerrados: 20');
  const r = riesgoDeClienta(clienta(vino(28)), ctx({ cerrados }));
  assert.equal(r?.diasSinVenir, 21);
  assert.match(r!.porQue[0], /^Lleva 21 días sin venir, sin contar los 7 días que cerró el estudio\./);
  // Tres semanas abiertas en vez de cuatro: a su ritmo serían 6, no 8; con 3 está en la mitad justa.
  assert.equal(riesgoDeClienta(clienta(vino(...DOS_POR_SEMANA, 2, 14, 20)), ctx({ cerrados })), null);
  // Con el estudio cerrado casi todo el mes no hay «ahora» que comparar.
  const mes = diasDe([{ desde: hace(20), hasta: HOY }], hace(400), HOY);
  assert.equal(riesgoDeClienta(clienta(vino(...DOS_POR_SEMANA, 24)), ctx({ cerrados: mes })), null);
});

test('los días con la cuota en pausa no cuentan: acaba de volver, no ha dejado de venir', () => {
  const pausa = (desde: number, hasta: number) => ({ enPausa: diasDe([{ desde: hace(desde), hasta: hace(hasta) }], hace(400), HOY) });
  assert.equal(riesgoDeClienta(clienta(vino(36), pausa(35, 1)), ctx()), null, '35 en pausa: lleva 1');
  const r = riesgoDeClienta(clienta(vino(36), pausa(35, 25)), ctx());
  assert.match(r!.porQue[0], /^Lleva 25 días sin venir, sin contar los 11 días que estuvo en pausa\./);
  const conCierre = riesgoDeClienta(clienta(vino(40), pausa(35, 25)), ctx({ cerrados: new Set([hace(3), hace(30)]) }));
  assert.match(conCierre!.porQue[0], /^Lleva 28 días sin venir, sin contar los 12 días en que estuvo en pausa o cerró el estudio\./);
});

test('quien vuelve tras meses sin plan no lleva todo ese tiempo sin venir', () => {
  const vuelve = (compra: number) => ({ historialPlanes: [{ inicio: hace(300), fin: hace(160) }, { inicio: hace(compra), fin: null }] });
  assert.equal(riesgoDeClienta(clienta(vino(165), vuelve(1)), ctx()), null, 'compró ayer');
  // Si después de comprar sigue sin venir, sí: 5 días con el plan viejo y 22 con el nuevo.
  const r = riesgoDeClienta(clienta(vino(165), vuelve(21)), ctx());
  assert.match(r!.porQue[0], /^Lleva 27 días sin venir, sin contar los 138 días que estuvo sin plan\./);
  // Tampoco «viene menos»: en el mes que estuvo fuera no había ritmo que comparar.
  const mes = { historialPlanes: [{ inicio: hace(300), fin: hace(30) }, { inicio: hace(2), fin: null }] };
  assert.equal(riesgoDeClienta(clienta(vino(...DOS_POR_SEMANA, 1), mes), ctx()), null);
});

test('a quien sigue sin plan, y a quien renovó sin parar, se les cuentan todos los días', () => {
  const sigueFuera = { estado: 'SIN_RENOVAR' as const, planes: [], historialPlanes: [{ inicio: hace(300), fin: hace(20) }] };
  assert.equal(riesgoDeClienta(clienta(vino(30), sigueFuera), ctx())?.diasSinVenir, 30);
  const renueva = { historialPlanes: [{ inicio: hace(60), fin: hace(31) }, { inicio: hace(30), fin: masDias(HOY, 1) }] };
  assert.equal(riesgoDeClienta(clienta(vino(40), renueva), ctx())?.diasSinVenir, 40);
});

test('diasSinPlan: el hueco empieza en su última clase si siguió viniendo, y los planes solapados no dejan hueco', () => {
  const p = (inicio: number, fin: number | null) => ({ inicio: hace(inicio), fin: fin === null ? null : hace(fin) });
  assert.deepEqual([...diasSinPlan([p(100, 40), p(30, null)], [hace(33)], HOY)], [hace(32), hace(31)]);
  assert.equal([...diasSinPlan([p(100, 10), p(90, 60), p(30, null)], [hace(101)], HOY)].length, 0);
});

test('una recién llegada sin un «antes» no cae, pero sí puede dejar de venir', () => {
  const nueva = { primeraReserva: hace(40), primeraCompra: hace(40) };
  assert.equal(riesgoDeClienta(clienta(vino(40, 38, 36, 34, 31, 10), nueva), ctx()), null);
  assert.equal(riesgoDeClienta(clienta(vino(40, 38, 36, 34, 31), nueva), ctx())?.nivel, 'ALTO');
});

test('compró y no ha venido nunca: cuenta desde la compra, nunca desde antes de que el estudio pasara lista', () => {
  const p = { ultimaAsistencia: null, primeraReserva: null };
  const r = riesgoDeClienta(clienta([], { ...p, primeraCompra: hace(26) }), ctx());
  assert.deepEqual(r?.porQue, ['No consta ninguna asistencia desde el 26 nov: 26 días.']);
  // Importada con una cuota de hace un año en un estudio que lleva 10 días en Tentare.
  assert.equal(riesgoDeClienta(clienta([], { ...p, primeraCompra: hace(365) }), ctx({ registroDesde: hace(10) })), null);
  // Con su primera clase ya reservada todavía no ha empezado.
  assert.equal(riesgoDeClienta(clienta([], { ...p, primeraCompra: hace(26), proximaClase: masDias(HOY, 3) }), ctx()), null);
  // Con plaza fija y faltando a todas, la clase de la semana que viene no la esconde.
  const falta = { ...p, primeraCompra: hace(61), proximaClase: masDias(HOY, 7) };
  assert.equal(riesgoDeClienta(clienta([], { ...falta, primeraReserva: hace(56) }), ctx())?.nivel, 'ALTO');
  assert.equal(riesgoDeClienta(clienta([], { ...falta, primeraReserva: HOY }), ctx()), null);
  // Una compra con fecha futura no es ausencia.
  assert.equal(riesgoDeClienta(clienta([], { ...p, primeraCompra: masDias(HOY, 5) }), ctx()), null);
});

test('solo activas y sin renovar; las demás no están en riesgo', () => {
  for (const estado of ['DE_BAJA', 'PAUSADA', 'DE_PRUEBA', 'INACTIVA', 'INTERESADA'] as const) {
    assert.equal(riesgoDeClienta(clienta(vino(30), { estado }), ctx()), null, estado);
  }
  const r = riesgoDeClienta(clienta(vino(30), { estado: 'SIN_RENOVAR', planes: [] }), ctx());
  assert.equal(r?.nivel, 'ALTO');
  assert.equal(r?.porQue.at(-1), 'Ahora no tiene ningún plan con el que reservar.');
});

test('una clase reservada no la saca de la lista, pero se dice', () => {
  const r = riesgoDeClienta(clienta(vino(30), { proximaClase: '2027-01-08' }), ctx());
  assert.equal(r?.porQue.at(-1), 'Tiene una clase reservada el 8 ene 2027.');
});

test('sin asistencias registradas en 3 semanas abiertas, el estudio no está pasando lista', () => {
  assert.equal(registroDeAsistencia([], HOY, new Set()), null);
  assert.equal(registroDeAsistencia([hace(60), hace(21)], HOY, new Set()), null);
  assert.equal(registroDeAsistencia([hace(60), hace(20), masDias(HOY, 2)], HOY, new Set()), hace(60));
  // Dos semanas de vacaciones no son dejar de pasar lista.
  const vacaciones = diasDe([{ desde: hace(14), hasta: hace(1) }], hace(90), HOY);
  assert.equal(registroDeAsistencia([hace(60), hace(30)], HOY, vacaciones), hace(60));
});

test('orden: ALTO primero, lo que vence antes, y quien lleva menos sin venir', () => {
  const r = (socioId: string, riesgo: Partial<Riesgo>) => ({ socioId, riesgo: { nivel: 'ALTO', porQue: [], diasSinVenir: null, ritmo: null, vence: null, ...riesgo } as Riesgo });
  const lista = [r('e', { nivel: 'MEDIO', diasSinVenir: 2 }), r('d', { diasSinVenir: 50 }), r('c', { diasSinVenir: 22 }), r('b', { vence: '2026-12-28' }), r('a', { vence: '2026-12-24' })];
  assert.deepEqual(ordenarRiesgo(lista).map(x => x.socioId), ['a', 'b', 'c', 'd', 'e']);
});
