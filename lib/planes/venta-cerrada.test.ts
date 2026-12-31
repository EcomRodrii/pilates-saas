import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { avisoVentaCerrada, conVentaCerrada, estadoDeVenta, publicable, retiraDeLaVenta, ventaCerrada } from './venta-cerrada.ts';
import { asignableEnPanel } from './asignable.ts';
import { catalogoTienda, hayALaVentaQueCubra, tarifaALaVista } from '../student/tienda.ts';
import { opcionesDeClase } from '../reservar/opciones-de-clase.ts';
import { planesComprablesParaReservar } from '../reserva-planes-comprables.ts';
import { cifrasPaquetes } from './cifras-paquetes.ts';
import { tarifasPublicas } from '../descubrir/ficha-google.ts';
import { exigePlanAlReservar } from '../bono-logic.ts';
import { proyectarClases } from '../student/mapeo.ts';
import type { PlanTarifa } from '../types.ts';

// Un bono combinado con la venta cerrada deja de ofrecerse en todas partes, sin tocar las tarifas normales ni lo ya comprado.
// Datos inventados; la base, simulada.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://example.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'dummy-anon-key-for-ci';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'dummy-service-role-key-for-ci';

const REPARTO = [{ id: 'g1', sesiones: 2, tipos: ['t1'] }, { id: 'g2', sesiones: 2, tipos: ['t2'] }];
const plan = (id: string, extra: Partial<PlanTarifa>): PlanTarifa => ({
  id, studioId: 'e1', nombre: id, descripcion: null, precio: 40, tipo: 'BONO', sesiones: 4, activo: true, ...extra,
});
const COMBINADO = plan('combinado', { repartoSesiones: REPARTO, tiposClaseIds: ['t1', 't2'] });
const NORMALES = [
  plan('bono', {}),
  plan('cuota', { tipo: 'MENSUAL', sesiones: null }),
  // Una cuota repartida también tiene reparto: no es de pago único y no se toca.
  plan('cuota-repartida', { tipo: 'MENSUAL', sesiones: null, repartoSesiones: REPARTO }),
  plan('suelta', { tipo: 'PUNTUAL', sesiones: 1 }),
];
const ids = (xs: readonly { id: string }[]) => xs.map((x) => x.id).sort();

test('solo cierra el bono combinado, y solo `true` lo abre', () => {
  for (const abierta of [false, null, undefined]) {
    const r = conVentaCerrada([COMBINADO, ...NORMALES], abierta);
    assert.deepEqual(r[0], { ...COMBINADO, activo: false, ventaCerrada: true }, 'conserva nombre, precio y reparto: quien lo compró lo sigue viendo');
    NORMALES.forEach((n, i) => assert.equal(r[i + 1], n, `${n.id} no se toca`));
  }
  assert.deepEqual(conVentaCerrada([COMBINADO, ...NORMALES], true), [COMBINADO, ...NORMALES]);
  // La fila de la base, sin mapear (WhatsApp, API, diagnóstico).
  assert.equal(ventaCerrada({ tipo: 'BONO', reparto_sesiones: REPARTO }, false), true);
  assert.equal(ventaCerrada({ tipo: 'BONO', reparto_sesiones: null }, false), false);
});

test('con la venta cerrada, uno nuevo se queda en borrador, y el estudio que no vende otra cosa sigue dejando reservar', () => {
  assert.equal(publicable(COMBINADO, false), false);
  assert.equal(publicable(COMBINADO, undefined), false, 'sin saber, tampoco');
  assert.equal(publicable(COMBINADO, true), true);
  for (const n of NORMALES) assert.equal(publicable(n, false), true, n.id);
  // Al editar: el que ya estaba publicado se queda como está. Un borrador, o una tarifa normal que pasa a combinada, no se publica.
  assert.equal(publicable(COMBINADO, false, COMBINADO), true);
  assert.equal(publicable(COMBINADO, false, { ...COMBINADO, activo: false }), false);
  assert.equal(publicable(COMBINADO, false, NORMALES[0]), false);
  // Por qué importa: publicado, el servidor exige un plan que nadie puede comprar.
  assert.equal(exigePlanAlReservar(true, [COMBINADO]), true);
  assert.equal(exigePlanAlReservar(true, [{ ...COMBINADO, activo: publicable(COMBINADO, false) }]), false);
});

test('ningún escaparate lo ofrece; con la venta abierta, todos', () => {
  for (const abierta of [false, true]) {
    const planes = conVentaCerrada([COMBINADO, ...NORMALES], abierta);
    const esperado = (base: string[]) => (abierta ? [...base, 'combinado'].sort() : base.sort());
    assert.deepEqual(ids(catalogoTienda(planes, [], [])), esperado(ids(NORMALES)), 'tienda de la app');
    assert.deepEqual(ids(planes.filter(tarifaALaVista)), esperado(ids(NORMALES)), 'precios de la app');
    assert.deepEqual(ids(planesComprablesParaReservar('t1', planes)), esperado(['bono', 'suelta']), 'web de reservas');
    assert.deepEqual(opcionesDeClase({ planes, tipoClaseId: 't1', precioPuntualSesion: null, conCuotas: true }).opciones.map((o) => o.planId).includes('combinado'), abierta, 'opciones de la clase');
    assert.equal(tarifasPublicas(planes).some((t) => t.nombre === 'combinado'), abierta, 'ficha pública y WhatsApp');
    // Si es lo único que cubre esa clase, la app no manda a comprar a una tienda donde no lo va a encontrar.
    assert.equal(hayALaVentaQueCubra(conVentaCerrada([COMBINADO], abierta), 't1'), abierta);
  }
});

test('panel: no se puede asignar con la venta cerrada, tampoco de venta interna; lo demás, igual', () => {
  const abierto = { bonosCombinadosVentaAbierta: true };
  assert.equal(asignableEnPanel(COMBINADO, abierto), true);
  for (const estudio of [{}, null, undefined]) {
    assert.equal(asignableEnPanel(COMBINADO, estudio), false);
    assert.equal(asignableEnPanel({ ...COMBINADO, activo: false, ventaInterna: true }, estudio), false);
    for (const n of NORMALES) assert.equal(asignableEnPanel(n, estudio), true, n.id);
  }
});

test('Membresías: el combinado cerrado no figura «A la venta» ni se cuenta; retirada, borrador y normales, como siempre', () => {
  const estados = (abierta: boolean | undefined) => [COMBINADO, { ...COMBINADO, activo: false }, { ...COMBINADO, activo: false, precio: 0 }, ...NORMALES].map((p) => estadoDeVenta(p, abierta));
  const normales = NORMALES.map(() => 'A_LA_VENTA');
  assert.deepEqual(estados(true), ['A_LA_VENTA', 'RETIRADA', 'BORRADOR', ...normales]);
  for (const cerrada of [false, undefined]) assert.deepEqual(estados(cerrada), ['VENTA_CERRADA', 'RETIRADA', 'BORRADOR', ...normales]);

  const suscripciones = [{ planId: 'combinado', socioId: 's1', estado: 'ACTIVA', fechaInicio: '2026-12-01', fechaFin: null }];
  const cifras = (abierta: boolean) => cifrasPaquetes({ planes: conVentaCerrada([COMBINADO, ...NORMALES], abierta), suscripciones, hoy: '2026-12-29' });
  assert.deepEqual([cifras(true).aLaVenta, cifras(false).aLaVenta, cifras(false).total], [5, 4, 5]);
  // Lo ya vendido se sigue contando igual.
  assert.deepEqual([cifras(false).bonosMes, cifras(false).clientasConPlan], [cifras(true).bonosMes, cifras(true).clientasConPlan]);
  assert.deepEqual([cifras(false).bonosMes, cifras(false).clientasConPlan], [1, 1]);
});

test('un estudio que solo tiene el combinado sigue exigiendo plan: la app no promete una reserva que el servidor rechaza', () => {
  const planes = conVentaCerrada([COMBINADO], false);
  assert.equal(exigePlanAlReservar(true, planes), exigePlanAlReservar(true, [COMBINADO]));
  assert.equal(exigePlanAlReservar(true, planes), true);
  // Una retirada, archivada o en borrador no cuenta, como siempre: pasar por la regla no la convierte en «venta cerrada».
  const retirada = { ...COMBINADO, activo: false };
  assert.equal(conVentaCerrada([retirada], false)[0], retirada);
  assert.equal(exigePlanAlReservar(true, conVentaCerrada([retirada], false)), false);
  const inicio = new Date(Date.now() + 86_400_000);
  const clases = proyectarClases({
    studio: { reservaExigirPlan: true }, planesTarifa: planes,
    tiposClase: [{ id: 't1', nombre: 'Uno' }], salas: [], instructores: [],
    sesiones: [{ id: 's1', tipoClaseId: 't1', salaId: 'x', instructorId: null, inicio: inicio.toISOString(), fin: new Date(+inicio + 3_600_000).toISOString(), aforoMaximo: 5, cancelada: false }],
  } as unknown as Parameters<typeof proyectarClases>[0]);
  assert.deepEqual(clases.map((c) => c.exigePlan), [true]);
});

// ── El catálogo público de verdad (`fetchPublicStudioData`), con la base simulada ──
const USUARIA = '11111111-1111-4111-8111-111111111111';
let estudioId = '';
let abierta: boolean | null = false;
const filaPlan = (p: PlanTarifa, extra: object = {}) => ({
  id: p.id, studio_id: estudioId, nombre: p.nombre, descripcion: null, precio: p.precio, tipo: p.tipo, sesiones: p.sesiones,
  activo: p.activo, reparto_sesiones: p.repartoSesiones ?? null, archivado_en: null, es_prueba: false, ...extra,
});
/** Lo que han comprado las demás: el combinado, el que más. */
const VENDIDAS = [...Array(9).fill('combinado'), ...Array(6).fill('bono'), ...Array(3).fill('suelta')].map((plan_id) => ({ plan_id }));
globalThis.fetch = (async (entrada: unknown, init: RequestInit = {}) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
  const tabla = url.pathname.replace('/rest/v1/', '');
  const uno = new Headers(init.headers).get('accept')?.includes('pgrst.object');
  const filas: Record<string, unknown[]> = {
    studios: [{ id: estudioId, nombre: 'Prueba', slug: estudioId, subscription_status: 'active', plan: 'ESTUDIO', bonos_combinados_activo: true, bonos_combinados_venta_abierta: abierta }],
    planes_tarifa: [COMBINADO, ...NORMALES].map((p) => filaPlan(p)).filter((p) => !url.searchParams.get('id')?.startsWith('in.') || url.searchParams.get('id')!.includes(p.id)),
    socios: [{ id: 's1', studio_id: estudioId, auth_user_id: USUARIA, email: 'alguien@example.test', nombre: 'Prueba', activo: true }],
    suscripciones: url.searchParams.get('socio_id') ? [{ id: 'c1', studio_id: estudioId, socio_id: 's1', plan_id: 'combinado', estado: 'ACTIVA', fecha_inicio: '2026-12-01', sesiones_restantes: 4, bolsas: REPARTO.map((g) => ({ ...g, restantes: 2 })) }] : VENDIDAS,
  };
  const f = filas[tabla] ?? [];
  return new Response(JSON.stringify(uno ? f[0] ?? null : f), { status: 200, headers: { 'content-type': 'application/json', 'content-range': `0-${Math.max(0, f.length - 1)}/${f.length}` } });
}) as typeof fetch;

test('catálogo público: cerrada llega sin poder comprarse, a cualquiera y a quien ya lo tiene; las normales, a la venta', async () => {
  const { fetchPublicStudioData } = await import('../db/supabase-data-admin.ts');
  let n = 0, elegidos = 0;
  for (const estado of [false, null, true]) {
    for (const liviano of [true, false]) {
      for (const usuario of [undefined, { authUserId: USUARIA, email: 'alguien@example.test' }]) {
        // Un estudio por caso: el catálogo se guarda un minuto por estudio.
        estudioId = `e-${n++}`; abierta = estado;
        const d = await fetchPublicStudioData(estudioId, usuario, { liviano }) as unknown as { studio: Record<string, unknown>; planesTarifa: PlanTarifa[]; socia: { suscripciones: { planId: string }[] } | null; planMasElegidoId?: string | null };
        const caso = `venta=${estado} liviano=${liviano} ${usuario ? 'con su bono' : 'sin sesión'}`;
        assert.equal(d.planesTarifa.length, 5, `${caso}: ni falta ni se repite ninguna`);
        assert.deepEqual(ids(d.planesTarifa.filter((p) => p.activo)), estado === true ? ids([COMBINADO, ...NORMALES]) : ids(NORMALES), caso);
        assert.deepEqual(ids(catalogoTienda(d.planesTarifa, [], [])), estado === true ? ids([COMBINADO, ...NORMALES]) : ids(NORMALES), caso);
        if (d.planMasElegidoId) assert.equal(d.planMasElegidoId, estado === true ? 'combinado' : 'bono', `${caso}: «El más elegido» se puede comprar`);
        elegidos += d.planMasElegidoId ? 1 : 0;
        if (usuario) {
          assert.deepEqual(d.socia?.suscripciones.map((s) => s.planId), ['combinado'], `${caso}: su bono sigue ahí`);
          const suyo = d.planesTarifa.find((p) => p.id === 'combinado')!;
          assert.deepEqual([suyo.nombre, suyo.repartoSesiones], ['combinado', REPARTO], `${caso}: con su nombre y lo que cubre`);
        }
        assert.doesNotMatch(JSON.stringify(d.studio), /combinado/i, `${caso}: el ajuste del estudio no viaja`);
      }
    }
  }
  assert.equal(elegidos, n, 'todos los casos enseñan «El más elegido»');
});

test('cerrar la venta se nota en la petición siguiente, sin esperar al minuto del catálogo; abrirla, también', async () => {
  const { fetchPublicStudioData } = await import('../db/supabase-data-admin.ts');
  for (const liviano of [true, false]) {
    estudioId = `e-minuto-${liviano}`; // El mismo estudio en las tres: la segunda y la tercera salen del catálogo guardado.
    for (const estado of [true, false, true]) {
      abierta = estado;
      const d = await fetchPublicStudioData(estudioId, undefined, { liviano }) as unknown as { planesTarifa: PlanTarifa[] };
      assert.deepEqual(ids(catalogoTienda(d.planesTarifa, [], [])), estado ? ids([COMBINADO, ...NORMALES]) : ids(NORMALES), `venta=${estado} liviano=${liviano}`);
    }
  }
});

test('todo el que ofrece tarifas desde la base pasa por la misma regla', () => {
  const leer = (f: string) => readFileSync(join(process.cwd(), f), 'utf8');
  for (const f of ['app/api/pos/catalogo/route.ts', 'app/api/public/opciones-clase/route.ts', 'app/api/v1/tarifas/route.ts', 'lib/onboarding/puede-reservar-servidor.ts',
    'lib/whatsapp-chat/servidor.ts', 'lib/whatsapp-chat/reservas-servidor.ts']) {
    assert.match(leer(f), /conVentaCerrada\([\s\S]*?bonos_combinados_venta_abierta\)/, f);
    assert.match(leer(f), /from\('studios'\)\s*\.select\('[^']*bonos_combinados_venta_abierta[^']*'\)/, `${f}: lee el interruptor`);
  }
  // Sin la columna del reparto la regla no reconoce el combinado y lo dejaría a la venta.
  for (const f of ['app/api/pos/catalogo/route.ts', 'app/api/v1/tarifas/route.ts', 'lib/onboarding/puede-reservar-servidor.ts', 'lib/whatsapp-chat/servidor.ts', 'lib/whatsapp-chat/reservas-servidor.ts']) {
    assert.match(leer(f), /from\('planes_tarifa'\)\s*\.select\(['`][^'`]*reparto_sesiones[^'`]*['`]\)/, f);
  }
  for (const f of ['app/(dashboard)/clientas/page.tsx', 'components/clientas/nuevo-cliente.tsx', 'components/membresias/gestion-membresia.tsx']) {
    assert.doesNotMatch(leer(f), /filter\(asignableEnPanel\)/, `${f}: sin el estudio, el combinado no saldría nunca`);
  }
});

test('con la venta cerrada el aviso no dice que ya está a la venta', () => {
  assert.doesNotMatch(avisoVentaCerrada('Mixto'), /ya está a la venta/);
  assert.match(avisoVentaCerrada('Mixto'), /cerrada/);
});

test('con la venta cerrada, lo que hoy se vende no se convierte en combinado: quedaría oculto sin pedirlo', () => {
  const [bono, , cuotaRepartida] = NORMALES;
  assert.equal(retiraDeLaVenta(COMBINADO, false, bono), true);
  assert.equal(retiraDeLaVenta(COMBINADO, undefined, bono), true, 'sin saber, tampoco');
  assert.equal(retiraDeLaVenta(COMBINADO, false, cuotaRepartida), true);
  assert.equal(retiraDeLaVenta(COMBINADO, false, { ...bono, activo: false, ventaInterna: true }), true, 'el equipo lo asigna desde el panel');
  // No retira nada: venta abierta, uno nuevo, uno ya retirado, el que ya era combinado o un cambio que no lo convierte.
  assert.equal(retiraDeLaVenta(COMBINADO, true, bono), false);
  assert.equal(retiraDeLaVenta(COMBINADO, false, null), false);
  assert.equal(retiraDeLaVenta(COMBINADO, false, { ...bono, activo: false }), false);
  assert.equal(retiraDeLaVenta(COMBINADO, false, COMBINADO), false);
  assert.equal(retiraDeLaVenta(bono, false, bono), false);
});
