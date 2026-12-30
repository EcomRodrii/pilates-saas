// Datos sintéticos: ningún cliente, cuenta ni estudio existe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reintentarSupresionStripe, type DepsReintento } from './reintento-stripe.ts';
import { MOTIVO_EN_OTRA_FICHA, type TerceroPendiente } from './terceros-supresion.ts';

const p = (ref: string, extra: Partial<TerceroPendiente> = {}): TerceroPendiente =>
  ({ tercero: 'stripe_customer', ref, cuenta: 'acct_a', motivo: 'Stripe: red', en: '2027-01-01T00:00:00Z', ...extra });
const noExiste = { code: 'resource_missing' };
const sinAcceso = { code: 'account_invalid' };

function mundo(cambios: Partial<DepsReintento> = {}, pendientes = [p('cus_1'), p('compra:pi_1'), p('', { motivo: 'sin terminar' })]) {
  const estado = { pendientes, borrados: new Set<string>(), llamadasBorrar: 0, guardados: 0 };
  const deps: DepsReintento = {
    leer: async () => ({ studioId: 's', socioId: 'u', ejecutadaEn: '2027-01-01', fichaBorrada: true, pendientes: estado.pendientes, cuentas: ['acct_a', 'acct_b'] }),
    tieneCobrosVivos: async () => false,
    enOtraFicha: async () => false,
    cliente: async (id) => (estado.borrados.has(id) ? { borrado: true, socioId: null, studioId: null } : { borrado: false, socioId: 'u', studioId: 's' }),
    clienteConCobrosVivos: async () => false,
    anotarIntento: async () => true,
    borrar: async (id) => { estado.llamadasBorrar++; estado.borrados.add(id); },
    guardar: async (_antes, despues) => { estado.guardados++; estado.pendientes = despues; return true; },
    ...cambios,
  };
  return { deps, estado };
}
const resultados = async (deps: DepsReintento, ejecutar = true) => {
  const r = await reintentarSupresionStripe(deps, ejecutar);
  return r.valida ? r.lineas.map((l) => l.resultado) : [r.motivo];
};

test('el ensayo no borra ni escribe', async () => {
  const { deps, estado } = mundo();
  assert.deepEqual(await resultados(deps, false), ['borraria']);
  assert.equal(estado.llamadasBorrar + estado.guardados, 0);
});

test('borra, quita solo ese pendiente y repetir no vuelve a borrar', async () => {
  const { deps, estado } = mundo();
  assert.deepEqual(await resultados(deps), ['borrado']);
  assert.deepEqual(estado.pendientes.map((x) => x.ref), ['compra:pi_1', '']);
  assert.deepEqual(await resultados(deps), ['sin_pendientes']);
  assert.equal(estado.llamadasBorrar, 1);
});

test('si se cortó antes de guardar, la repetición lo ve borrado y no llama a borrar', async () => {
  const { deps, estado } = mundo();
  estado.borrados.add('cus_1');
  assert.deepEqual(await resultados(deps), ['ya_borrado']);
  assert.equal(estado.llamadasBorrar, 0);
  assert.equal(estado.guardados, 1);
});

test('nada se borra con un cobro vivo, cliente ajeno, otra ficha o marcado para una persona', async () => {
  const casos: [Partial<DepsReintento>, TerceroPendiente[] | undefined, string][] = [
    [{ tieneCobrosVivos: async () => true }, undefined, 'cobro_vivo'],
    [{ clienteConCobrosVivos: async () => true }, undefined, 'cobro_vivo'],
    [{ cliente: async () => ({ borrado: false, socioId: 'otra', studioId: 's' }) }, undefined, 'revision_manual'],
    [{ enOtraFicha: async () => true }, undefined, 'revision_manual'],
    [{}, [p('cus_1', { motivo: MOTIVO_EN_OTRA_FICHA })], 'revision_manual'],
    [{ clienteConCobrosVivos: async () => { throw new Error('red'); } }, undefined, 'error'],
  ];
  for (const [cambios, pendientes, esperado] of casos) {
    const { deps, estado } = mundo(cambios, pendientes);
    assert.deepEqual(await resultados(deps), [esperado]);
    assert.equal(estado.llamadasBorrar + estado.guardados, 0, esperado);
  }
});

test('cuenta: solo las del estudio; sin acceso o sin respuesta no cuenta como borrado', async () => {
  const casos: [Partial<DepsReintento>, TerceroPendiente[] | undefined, string][] = [
    [{}, [p('cus_1', { cuenta: 'acct_ajena' })], 'sin_acceso'],
    [{ cliente: async () => { throw sinAcceso; } }, undefined, 'sin_acceso'],
    [{ cliente: async () => { throw noExiste; } }, undefined, 'sin_confirmar'],
    [{ borrar: async () => {} }, undefined, 'sin_confirmar'],
  ];
  for (const [cambios, pendientes, esperado] of casos) {
    const { deps, estado } = mundo(cambios, pendientes);
    assert.deepEqual(await resultados(deps), [esperado]);
    assert.equal(estado.guardados, 0, esperado);
  }
});

test('sin cuenta anotada se busca en las del estudio', async () => {
  const { deps } = mundo({
    cliente: async (_id, cuenta) => { if (cuenta === 'acct_a') throw noExiste; return { borrado: true, socioId: null, studioId: null }; },
  }, [p('cus_1', { cuenta: null })]);
  assert.deepEqual(await resultados(deps), ['ya_borrado']);
});

test('solo solicitudes válidas', async () => {
  const base = { studioId: 's', socioId: 'u', ejecutadaEn: '2027-01-01', fichaBorrada: true, pendientes: [p('cus_1')], cuentas: ['acct_a'] };
  for (const [fila, motivo] of [
    [null, 'no_existe'], [{ ...base, ejecutadaEn: null }, 'no_ejecutada'], [{ ...base, fichaBorrada: false }, 'ficha_no_borrada'],
  ] as const) {
    const { deps, estado } = mundo({ leer: async () => fila });
    assert.deepEqual(await resultados(deps), [motivo]);
    assert.equal(estado.llamadasBorrar, 0);
  }
});

test('pedido el borrado, un fallo posterior es incierto y no se da por hecho', async () => {
  const red = () => { throw new Error('red'); };
  for (const cambios of [{ borrar: async () => red() }, (() => {
    let borrado = false;
    return { borrar: async () => { borrado = true; }, cliente: async () => (borrado ? red() : { borrado: false, socioId: 'u', studioId: 's' }) };
  })()] as Partial<DepsReintento>[]) {
    const { deps, estado } = mundo(cambios);
    assert.deepEqual(await resultados(deps), ['incierto']);
    assert.equal(estado.guardados, 0);
  }
  const { deps } = mundo({ guardar: async () => red() });
  const r = await reintentarSupresionStripe(deps, true);
  assert.ok(r.valida && !r.guardado && r.lineas[0].resultado === 'borrado');
});

test('lo que cambia entre mirar y borrar detiene el borrado', async () => {
  const alSegundo = <T,>(antes: T, despues: T) => { let n = 0; return async () => (n++ ? despues : antes); };
  const suyo = { borrado: false, socioId: 'u', studioId: 's' };
  const casos: [Partial<DepsReintento>, string][] = [
    [{ clienteConCobrosVivos: alSegundo(false, true) }, 'cobro_vivo'],
    [{ tieneCobrosVivos: alSegundo(false, true) }, 'cobro_vivo'],
    [{ cliente: alSegundo(suyo, { ...suyo, socioId: 'otra' }) }, 'revision_manual'],
    [{ enOtraFicha: alSegundo(false, true) }, 'revision_manual'],
  ];
  for (const [cambios, esperado] of casos) {
    const { deps, estado } = mundo(cambios);
    assert.deepEqual(await resultados(deps), [esperado]);
    assert.equal(estado.llamadasBorrar, 0);
  }
});

test('solo se quita el pendiente de la misma cuenta y cliente', async () => {
  const { deps, estado } = mundo({}, [p('cus_1'), p('cus_1', { cuenta: 'acct_ajena' })]);
  assert.deepEqual(await resultados(deps), ['borrado', 'sin_acceso']);
  assert.deepEqual(estado.pendientes.map((x) => x.cuenta), ['acct_ajena']);
});

test('sin la constancia guardada no se pide el borrado', async () => {
  for (const anotarIntento of [async () => false, async () => { throw new Error('red'); }]) {
    const { deps, estado } = mundo({ anotarIntento });
    assert.deepEqual(await resultados(deps), ['sin_auditoria']);
    assert.equal(estado.llamadasBorrar + estado.guardados, 0);
  }
});
