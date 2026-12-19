// `clientas_nuevas_por_origen` (migración 20261219015817), contra Postgres de
// verdad (job `calidad-rls`):
//
//  · agrupa las altas por `origen_lead` y cuenta primera reserva, primera
//    compra e ingreso NETO de devoluciones en sus primeros 30 días;
//  · una reserva anulada no cuenta como reserva, ni un recibo pendiente como
//    compra;
//  · MANAGER ve altas y reservas, pero compras e ingresos le llegan a NULL (no
//    lee `recibos`): nunca un «0» que diga que nadie compró;
//  · recepción e instructora no ven el agregado, otra propietaria no ve el de este estudio y
//    `anon` no puede ni llamarla.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearInstructora, crearSesion, crearSocia, crearStudioConPropietaria,
  limpiarFixtures, limpiarInstructora, sqlLocal, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';
import { normalizarOrigen } from '../../lib/reservar/origen-llegada.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
after(async () => { await sql.end(); });

// El día de Madrid, como la RPC: con la fecha UTC el test fallaría de 22-24 h UTC.
const hoy = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
const haceDias = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10);
let n = 0;
const id = (p: string) => `${p}-origen-${process.pid}-${Date.now()}-${++n}`;

interface Fila { origen: string | null; altas: number; con_reserva: number; con_compra: number | null; ingresos_30_dias: number | string | null }

async function socia(studioId: string, origen: string | null): Promise<string> {
  const socioId = await crearSocia(admin, studioId);
  const { error } = await admin.from('socios').update({ origen_lead: origen }).eq('id', socioId);
  assert.ok(!error, `origen_lead: ${error?.message}`);
  return socioId;
}

async function reserva(studioId: string, sesionId: string, socioId: string, estado: string) {
  const { error } = await admin.from('reservas').insert({ id: id('res'), studio_id: studioId, sesion_id: sesionId, socio_id: socioId, estado });
  assert.ok(!error, `reserva: ${error?.message}`);
}

async function recibo(studioId: string, socioId: string, estado: string, importe: number, extra: Record<string, unknown> = {}) {
  const { error } = await admin.from('recibos').insert({
    id: id('rec'), studio_id: studioId, socio_id: socioId, concepto: 'Bono', importe,
    fecha_vencimiento: hoy(), estado, ...extra,
  });
  assert.ok(!error, `recibo: ${error?.message}`);
}

test('clientas_nuevas_por_origen: cuenta por origen, neto y solo para quien ve el negocio', async () => {
  const a: StudioFixture = await crearStudioConPropietaria(admin);
  const b: StudioFixture = await crearStudioConPropietaria(admin);
  const recepcion = await crearInstructora(admin, a.studioId, 'RECEPCION');
  const manager = await crearInstructora(admin, a.studioId, 'MANAGER');
  const instructora = await crearInstructora(admin, a.studioId, 'INSTRUCTOR');
  try {
    const sesion = await crearSesion(admin, a.studioId);

    // Instagram: una reservó y pagó 50 € con 10 € devueltos; otra solo reservó y anuló.
    const ig1 = await socia(a.studioId, 'instagram');
    await reserva(a.studioId, sesion, ig1, 'CONFIRMADA');
    await recibo(a.studioId, ig1, 'COBRADO', 50, { fecha_cobro: hoy(), importe_devuelto: 10 });
    const ig2 = await socia(a.studioId, 'instagram');
    await reserva(a.studioId, sesion, ig2, 'CANCELADA');
    await recibo(a.studioId, ig2, 'PENDIENTE', 30);

    // Sin origen (mostrador): ni reserva ni compra.
    await socia(a.studioId, null);

    const { data, error } = await a.comoPropietaria.rpc('clientas_nuevas_por_origen', { p_desde: haceDias(1) });
    assert.ok(!error, `rpc propietaria: ${error?.message}`);
    const filas = data as Fila[];
    const ig = filas.find(f => f.origen === 'instagram');
    assert.ok(ig, 'falta la fila de instagram');
    assert.equal(Number(ig.altas), 2);
    assert.equal(Number(ig.con_reserva), 1);
    assert.equal(Number(ig.con_compra), 1);
    assert.equal(Number(ig.ingresos_30_dias), 40);
    const sin = filas.find(f => f.origen === null);
    assert.ok(sin, 'falta la fila sin origen');
    assert.equal(Number(sin.altas), 1);
    assert.equal(Number(sin.con_reserva), 0);
    assert.equal(Number(sin.ingresos_30_dias), 0);

    // Altas anteriores a `p_desde` no entran.
    const { data: futuro } = await a.comoPropietaria.rpc('clientas_nuevas_por_origen', { p_desde: '2999-01-01' });
    assert.deepEqual(futuro, []);

    // MANAGER: altas y reservas sí; compras e ingresos, NULL (no lee recibos).
    const { data: deManager, error: errManager } = await manager.comoInstructora.rpc('clientas_nuevas_por_origen', { p_desde: haceDias(1) });
    assert.ok(!errManager, `rpc manager: ${errManager?.message}`);
    const igManager = (deManager as Fila[]).find(f => f.origen === 'instagram');
    assert.ok(igManager, 'manager: falta la fila de instagram');
    assert.equal(Number(igManager.altas), 2);
    assert.equal(Number(igManager.con_reserva), 1);
    assert.equal(igManager.con_compra, null);
    assert.equal(igManager.ingresos_30_dias, null);

    // Recepción ve fichas, pero no el agregado del negocio.
    const { data: deRecepcion, error: errRecepcion } = await recepcion.comoInstructora.rpc('clientas_nuevas_por_origen', { p_desde: haceDias(1) });
    assert.ok(!errRecepcion, `rpc recepción: ${errRecepcion?.message}`);
    assert.deepEqual(deRecepcion, []);

    // Instructora, tampoco.
    const { data: deInstructora } = await instructora.comoInstructora.rpc('clientas_nuevas_por_origen', { p_desde: haceDias(1) });
    assert.deepEqual(deInstructora, []);

    // Otra propietaria no ve las de este estudio.
    const { data: deOtra } = await b.comoPropietaria.rpc('clientas_nuevas_por_origen', { p_desde: haceDias(1) });
    assert.deepEqual(deOtra, []);

    // `anon` no puede ni ejecutarla.
    const [priv] = await sql`
      select has_function_privilege('anon', 'public.clientas_nuevas_por_origen(date)', 'execute') as anon,
             has_function_privilege('authenticated', 'public.clientas_nuevas_por_origen(date)', 'execute') as auth`;
    assert.equal(priv.anon, false);
    assert.equal(priv.auth, true);
  } finally {
    await limpiarInstructora(admin, recepcion);
    await limpiarInstructora(admin, manager);
    await limpiarInstructora(admin, instructora);
    await limpiarFixtures(admin, [a, b]);
  }
});

// La limpieza de la migración usa la misma regla que `normalizarOrigen`: se
// comprueba que el SQL vigente vacía lo que la regla nueva rechaza y respeta
// las etiquetas normales.
test('la regla de limpieza de orígenes antiguos coincide con normalizarOrigen', async () => {
  const casos = ['ana@example.com', 'ana\uFF20example.com', '+34612345678', '612 34 56 78', 'web-horario', 'flyer-2026', '12345678', 'soc-1734567890123'];
  for (const v of casos) {
    const [r] = await sql`
      select (o like '%@%' or o like '%＠%'
              or (o ~ '^[0-9[:space:]().+-]+$' and length(regexp_replace(o, '[^0-9]', '', 'g')) >= 9)) as vaciar
      from (select ${v}::text as o) as x`;
    assert.equal(r.vaciar, normalizarOrigen(v) === null, v);
  }
});
