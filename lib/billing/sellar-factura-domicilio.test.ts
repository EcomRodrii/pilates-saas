// Factura completa sin domicilio: no se emite (ni se rebaja a simplificada); completada la ficha, sale una sola vez.
// Datos sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sellarFacturaDeRecibo, sellarRectificativaDeFactura } from './sellar-factura-server.ts';
import { reintentarFacturasPendientesDeSellar } from './confirmar-cobro.ts';
import { generarFacturaHTML, type FacturaImprimible } from '../factura-pdf.ts';
import { faltaDomicilioReceptor } from '../facturas/receptor.ts';
import { nifValido } from '../nif.ts';

type Fila = Record<string, unknown>;
const NIF = '48273615L';
const DOMICILIO = 'Calle Inventada 1, 00000 Ciudad';

/** Base de mentira que aplica los `.eq()` de verdad: una consulta sin acotar vería la fila del otro estudio. */
function falsa(tablas: Record<string, Fila[]>, { verifactu = false, falla = '', antesDeNumerar = () => {} } = {}) {
  const reservas: Fila[] = [];
  let lecturasSocio = 0;
  const admin = {
    async rpcDatos(args: Fila) {
      reservas.push(args);
      const numero = `A-2027-${reservas.length}`;
      // Lo que pueda pasar con la ficha entre que el servidor la lee y la base numera.
      antesDeNumerar();
      tablas.facturas.push({
        id: args.p_factura_id, studio_id: args.p_studio_id, numero_completo: numero, recibo_id: args.p_recibo_id,
        receptor_nif: args.p_receptor_nif, receptor_domicilio: args.p_receptor_domicilio ?? null,
        verifactu_hash: null, verifactu_seq: verifactu ? reservas.length : null,
      });
      return { numero_completo: numero, verifactu_seq: verifactu ? reservas.length : null, verifactu_prev_hash: '' };
    },
    rpc(_n: string, args: Fila) { return { single: async () => ({ data: await this.rpcDatos(args), error: null }) }; },
    from(tabla: string) {
      if (tabla === 'socios') lecturasSocio++;
      const filtros: [string, unknown][] = [];
      let cambios: Fila | null = null;
      let columnas = '';
      const dentro: [string, unknown[]][] = [];
      const filas = () => (tablas[tabla] ?? []).filter(f => filtros.every(([k, v]) => f[k] === v) && dentro.every(([k, v]) => v.includes(f[k])));
      const una = async () => {
        if (tabla === falla) return { data: null, error: { message: 'corte' } };
        const f = filas()[0] ?? null;
        if (f && cambios) Object.assign(f, cambios);
        return { data: f, error: null };
      };
      const q = {
        select(c = '') { columnas = c; return q; }, limit() { return q; }, or() { return q; }, order() { return q; },
        in(k: string, v: unknown[]) { dentro.push([k, v]); return q; },
        eq(k: string, v: unknown) { filtros.push([k, v]); return q; },
        is(k: string, v: unknown) { filtros.push([k, v]); return q; },
        update(c: Fila) { cambios = c; return q; },
        maybeSingle: una,
        then(ok: (r: unknown) => unknown) {
          const vistas = filas();
          if (cambios) for (const f of vistas) Object.assign(f, cambios);
          const datos = tabla === 'recibos' && columnas.includes('socios!')
            ? vistas.map(r => ({ ...r, socios: (tablas.socios ?? []).find(s => s.id === r.socio_id && s.studio_id === r.studio_id) ?? null }))
            : vistas;
          return Promise.resolve({ data: datos, count: vistas.length, error: null }).then(ok);
        },
      };
      return q;
    },
  };
  return { admin: admin as unknown as SupabaseClient, reservas, lecturasSocio: () => lecturasSocio };
}

const datos = (socio: Fila, facturas: Fila[] = []) => ({
  studios: [{ id: 'e1', nif: '41725836X', iva_por_defecto: 21, modo_facturacion: 'facturas', nombre: 'Estudio' }],
  recibos: [{ id: 'rec-1', studio_id: 'e1', socio_id: 's1', importe: 45, concepto: 'Bono', fecha_cobro: '2027-01-01' }],
  socios: [
    { id: 's1', studio_id: 'e2', nombre: 'De otro estudio', apellidos: '', nif: NIF, direccion: 'Ajena 9', borrado_en: null },
    { id: 's1', studio_id: 'e1', nombre: 'Persona', apellidos: 'Inventada', borrado_en: null, ...socio },
  ],
  facturas,
});
const P = { studioId: 'e1', reciboId: 'rec-1', facturaId: 'fac-1' };
const imprimir = (f: unknown) => generarFacturaHTML({ tipoIVA: 21, ...(f as object) } as FacturaImprimible, { nombre: 'Estudio', nif: '41725836X', direccion: 'Calle Emisor 1' }, null, null);

test('los datos de la prueba son un NIF válido', () => assert.equal(nifValido(NIF), true));

test('NIF sin domicilio: no reserva número ni emite simplificada; no usa el domicilio de otro estudio', async () => {
  for (const verifactu of [false, true]) {
    for (const direccion of [null, '', '   ']) {
      const { admin, reservas } = falsa(datos({ nif: NIF, direccion }), { verifactu });
      const r = await sellarFacturaDeRecibo(admin, P);
      assert.deepEqual([r.ok, r.faltaDomicilio, reservas.length], [false, true, 0]);
    }
  }
});

test('completada la ficha, el reintento emite una sola completa y el PDF lleva el domicilio', async () => {
  for (const verifactu of [false, true]) {
    const tablas = datos({ nif: NIF, direccion: null });
    const { admin, reservas } = falsa(tablas, { verifactu });
    assert.equal((await sellarFacturaDeRecibo(admin, P)).faltaDomicilio, true);
    tablas.socios[1].direccion = DOMICILIO;
    const r = await sellarFacturaDeRecibo(admin, P);
    assert.equal(r.ok, true, r.error);
    assert.deepEqual([reservas.length, reservas[0].p_receptor_nif, r.factura?.receptorDomicilio], [1, NIF, DOMICILIO]);
    assert.match(imprimir(r.factura), /Calle Inventada 1/);
    // El registro Veri*Factu no cambia por el domicilio: con cadena hay huella, sin ella no.
    assert.equal(!!r.factura?.verifactuHash, verifactu);
  }
});

test('sin NIF es simplificada: se emite sin domicilio y sin pedirlo', async () => {
  for (const nif of [null, '', '  ']) {
    const { admin, reservas } = falsa(datos({ nif, direccion: null }));
    const r = await sellarFacturaDeRecibo(admin, P);
    assert.deepEqual([r.ok, reservas[0].p_receptor_nif, r.factura?.receptorDomicilio], [true, null, null]);
    assert.equal(faltaDomicilioReceptor({ nif, direccion: null }), false);
  }
});

const original = (extra: Fila = {}) => ({
  id: 'orig', studio_id: 'e1', recibo_id: 'rec-1', numero_completo: 'A-2026-1', verifactu_seq: null, verifactu_hash: null,
  receptor_nombre: 'Persona Inventada', receptor_nif: NIF, receptor_domicilio: null, fecha_emision: '2026-11-30', ...extra,
});
const rectificar = (admin: SupabaseClient) => sellarRectificativaDeFactura(admin, {
  studioId: 'e1', facturaOriginalId: 'orig', facturaRectificativaId: 'rect-1', tipoFactura: 'R1', tipoRectificativa: 'S',
  baseImponible: 37.19, cuotaIVA: 7.81, total: 45, importeRectificacion: 45,
});

test('rectificativa de una completa: pide el domicilio, salvo que lo traiga la original o la ficha esté borrada', async () => {
  const sin = falsa(datos({ nif: NIF, direccion: null }, [original()]));
  const r = await rectificar(sin.admin);
  assert.deepEqual([r.ok, r.faltaDomicilio, sin.reservas.length], [false, true, 0]);

  for (const [socio, orig] of [
    [{ direccion: DOMICILIO }, original()],
    [{ direccion: null }, original({ receptor_domicilio: DOMICILIO })],
    [{ direccion: null, borrado_en: '2027-01-01' }, original()],
  ] as const) {
    const { admin, reservas } = falsa(datos({ nif: NIF, ...socio }, [orig]));
    const ok = await rectificar(admin);
    assert.equal(ok.ok, true, ok.error);
    assert.equal(reservas.length, 1);
  }
});

test('si la ficha no se puede leer, no sale una simplificada en su lugar', async () => {
  const { admin, reservas } = falsa(datos({ nif: NIF, direccion: DOMICILIO }), { falla: 'socios' });
  assert.equal((await sellarFacturaDeRecibo(admin, P)).ok, false);
  const rect = falsa(datos({ nif: NIF, direccion: null }, [original()]), { falla: 'socios' });
  assert.equal((await rectificar(rect.admin)).ok, false);
  assert.deepEqual([reservas.length, rect.reservas.length], [0, 0]);
});

test('datos suprimidos con la factura pendiente: no se emite como simplificada', async () => {
  const tablas = datos({ nif: null, direccion: null, borrado_en: '2027-01-01' });
  (tablas.recibos[0] as Fila).factura_pendiente_sellar = true;
  const { admin, reservas } = falsa(tablas);
  const res = await sellarFacturaDeRecibo(admin, P);
  assert.deepEqual([res.ok, res.requiereResolucionHumana], [false, true]);
  assert.equal(reservas.length, 0);
});

test('el barrido conserva la marca suprimida y sigue intentando otros pendientes', async () => {
  const tablas = datos({ nif: null, direccion: null, borrado_en: '2027-01-01' });
  Object.assign(tablas.recibos[0], { estado: 'COBRADO', factura_pendiente_sellar: true, metodo_cobro: 'TARJETA' });
  const { admin, reservas, lecturasSocio } = falsa(tablas);
  assert.equal(await reintentarFacturasPendientesDeSellar(admin, 72), 0);
  assert.equal(await reintentarFacturasPendientesDeSellar(admin, 72), 0);
  assert.deepEqual([reservas.length, lecturasSocio(), tablas.recibos[0].factura_pendiente_sellar], [0, 0, true]);

  // Una ficha activa incompleta sigue pasando por el sellador en cada barrido.
  Object.assign(tablas.socios[1], { borrado_en: null, nif: NIF, direccion: null });
  assert.equal(await reintentarFacturasPendientesDeSellar(admin, 72), 0);
  assert.equal(await reintentarFacturasPendientesDeSellar(admin, 72), 0);
  assert.deepEqual([reservas.length, lecturasSocio(), tablas.recibos[0].factura_pendiente_sellar], [0, 2, true]);
});

test('retorno de un pendiente: el barrido la deja marcada sin domicilio, la emite una vez al completarlo y no repite', async () => {
  const tablas = datos({ nif: NIF, direccion: null });
  Object.assign(tablas.recibos[0], { estado: 'COBRADO', factura_pendiente_sellar: true, metodo_cobro: 'TARJETA' });
  const { admin, reservas } = falsa(tablas);

  assert.equal(await reintentarFacturasPendientesDeSellar(admin, 72), 0);
  assert.deepEqual([reservas.length, tablas.recibos[0].factura_pendiente_sellar], [0, true]);

  tablas.socios[1].direccion = DOMICILIO;
  assert.equal(await reintentarFacturasPendientesDeSellar(admin, 72), 1);
  assert.deepEqual([reservas.length, tablas.recibos[0].factura_pendiente_sellar], [1, false]);

  assert.equal(await reintentarFacturasPendientesDeSellar(admin, 72), 0);
  assert.equal(reservas.length, 1);
});

test('la ficha cambia o se vacía entre la lectura y la numeración: la fila y el PDF llevan lo validado', async () => {
  for (const verifactu of [false, true]) {
    for (const despues of ['Otra calle 2', null]) {
      const tablas = datos({ nif: NIF, direccion: DOMICILIO });
      const { admin } = falsa(tablas, { verifactu, antesDeNumerar: () => { tablas.socios[1].direccion = despues; } });
      const r = await sellarFacturaDeRecibo(admin, P);
      assert.equal(r.ok, true, r.error);
      assert.equal((tablas.facturas[0] as Fila).receptor_domicilio, DOMICILIO);
      assert.equal(r.factura?.receptorDomicilio, DOMICILIO);
      assert.match(imprimir(r.factura), /Calle Inventada 1/);
    }
  }
});

test('rectificativa: numera con el domicilio decidido; con otro NIF en la ficha conserva el de la original', async () => {
  for (const [socio, orig, esperado] of [
    [{ direccion: 'Corregida 3' }, original({ receptor_domicilio: DOMICILIO }), 'Corregida 3'],
    [{ nif: '00000000T', direccion: 'De la empresa 4' }, original({ receptor_domicilio: DOMICILIO }), DOMICILIO],
    [{ direccion: null }, original({ receptor_domicilio: DOMICILIO }), DOMICILIO],
  ] as const) {
    const tablas = datos({ nif: NIF, ...socio }, [orig]);
    const { admin, reservas } = falsa(tablas, { antesDeNumerar: () => { tablas.socios[1].direccion = null; } });
    assert.equal((await rectificar(admin)).ok, true);
    assert.equal(reservas[0].p_receptor_domicilio, esperado);
    assert.equal((tablas.facturas.at(-1) as Fila).receptor_domicilio, esperado);
  }
});

test('rectificativa: si la ficha ya es de otro NIF y la original no tenía dirección, espera sin consumir número', async () => {
  const otra = falsa(datos({ nif: '00000000T', direccion: 'De la empresa 4' }, [original()]));
  const r = await rectificar(otra.admin);
  assert.deepEqual([r.ok, r.faltaDomicilio, otra.reservas.length], [false, true, 0]);
  // El mismo NIF escrito con guion, o una ficha sin NIF, sí valen.
  for (const nif of [`${NIF.slice(0, 8)}-${NIF[8].toLowerCase()}`, null]) {
    const { admin, reservas } = falsa(datos({ nif, direccion: 'Corregida 3' }, [original({ receptor_domicilio: DOMICILIO })]));
    assert.equal((await rectificar(admin)).ok, true);
    assert.equal(reservas[0].p_receptor_domicilio, 'Corregida 3');
  }
});
