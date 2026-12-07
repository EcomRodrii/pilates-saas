// Pausas de membresía (migración `pausas_membresia`) contra Postgres de verdad (job `calidad-rls`).
// Lo que importa: no se cobra dos veces, la pausa no deja reservar, no se pierde nada y nadie de fuera la toca.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSesion, crearSocia, crearStudioConPropietaria, crearSuscripcion, limpiarFixtures, sqlLocal,
  type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const sql = sqlLocal();
let n = 0;
const idPausa = () => `pau-test-${process.pid}-${Date.now()}-${n++}`;

const dia = async (mas: number): Promise<string> => {
  const [r] = await sql<{ d: string }[]>`select (public.hoy_estudio() + ${mas}::int)::text as d`;
  return r.d;
};

async function conSocia(prueba: (c: { studio: StudioFixture; socio: string; sus: string }) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const socio = await crearSocia(admin, studio.studioId);
    const sus = await crearSuscripcion(admin, studio.studioId, socio);
    const { error } = await admin.from('suscripciones').update({ estado: 'ACTIVA', fecha_fin: '2030-01-01', sesiones_restantes: 7 }).eq('id', sus);
    assert.ok(!error, error?.message);
    await prueba({ studio, socio, sus });
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

async function crear(studioId: string, socio: string, p: { desde?: string; vuelve?: string | null; cuota?: number | null; auto?: boolean; id?: string } = {}) {
  const id = p.id ?? idPausa();
  const { error } = await admin.rpc('crear_pausa_membresia', {
    p_id: id, p_studio_id: studioId, p_socio_id: socio, p_desde: p.desde ?? await dia(0), p_vuelve_el: p.vuelve ?? null,
    p_cuota: p.cuota ?? null, p_cobro_automatico: p.auto ?? false, p_actor: null,
  });
  return { id, error };
}

const procesar = async () => { const { error } = await admin.rpc('procesar_pausas_membresia'); assert.ok(!error, error?.message); };

async function recibos(socio: string) {
  const { data, error } = await admin.from('recibos')
    .select('id, importe, estado, suscripcion_id, es_renovacion, proximo_reintento, fecha_vencimiento').eq('socio_id', socio).order('fecha_vencimiento');
  assert.ok(!error, error?.message);
  return data ?? [];
}
async function plan(sus: string) {
  const { data } = await admin.from('suscripciones').select('estado, fecha_fin, sesiones_restantes').eq('id', sus).single();
  return data as { estado: string; fecha_fin: string; sesiones_restantes: number };
}
async function pausa(id: string) {
  const { data } = await admin.from('pausas_membresia').select('estado, finalizada_el').eq('id', id).single();
  return data as { estado: string; finalizada_el: string | null };
}
/** ¿Qué dice la elegibilidad para una clase dentro de `mas` días? */
async function codigoAlReservar(studioId: string, socio: string, mas: number): Promise<string | null> {
  const sesion = await crearSesion(admin, studioId);
  await sql`update public.sesiones set inicio = now() + make_interval(days => ${mas}::int), fin = now() + make_interval(days => ${mas}::int, mins => 50) where id = ${sesion}`;
  const { data, error } = await admin.rpc('evaluar_reserva', { p_studio_id: studioId, p_sesion_id: sesion, p_socio_id: socio, p_opciones: {} });
  assert.ok(!error, error?.message);
  return (data as { codigo?: string | null }).codigo ?? null;
}

test('sin cobro: congela el plan sin tocar su saldo, no deja reservar y no genera recibos', async () => {
  await conSocia(async ({ studio, socio, sus }) => {
    const r = await crear(studio.studioId, socio);
    assert.ok(!r.error, r.error?.message);
    assert.deepEqual(await plan(sus), { estado: 'PAUSADA', fecha_fin: '2030-01-01', sesiones_restantes: 7 });
    assert.equal((await recibos(socio)).length, 0);
    assert.equal(await codigoAlReservar(studio.studioId, socio, 3), 'en-pausa');
    // El plan no se reanuda suelto: se termina la pausa.
    const suelto = await studio.comoPropietaria.rpc('descongelar_suscripcion', { p_suscripcion_id: sus, p_studio_id: studio.studioId });
    assert.match(suelto.error?.message ?? '', /EN_PAUSA_DE_MEMBRESIA/);
    // Sigue dada de alta, con su historial.
    const { data } = await admin.from('socios').select('activo, borrado_en').eq('id', socio).single();
    assert.deepEqual(data, { activo: true, borrado_en: null });
  });
});

test('con cuota: un solo recibo por periodo, sin plan colgando, aunque se repita todo', async () => {
  await conSocia(async ({ studio, socio }) => {
    const r = await crear(studio.studioId, socio, { cuota: 20, auto: true });
    assert.ok(!r.error, r.error?.message);
    const repetido = await crear(studio.studioId, socio, { cuota: 20, auto: true, id: r.id });
    assert.ok(!repetido.error, 'el mismo clic dos veces no es un error');
    await procesar();
    await procesar();
    const [recibo, ...mas] = await recibos(socio);
    assert.equal(mas.length, 0);
    assert.equal(Number(recibo.importe), 20);
    assert.equal(recibo.suscripcion_id, null);
    assert.equal(recibo.es_renovacion, false);
    assert.equal(recibo.estado, 'PENDIENTE');
    assert.equal(recibo.proximo_reintento, null, 'sin tarjeta ni cuenta guardada no se arma ningún cobro');
    assert.match((await crear(studio.studioId, socio)).error?.message ?? '', /YA_EN_PAUSA/);
  });
});

test('con método guardado y cobro automático el recibo queda armado; al quitarlo, se desarma', async () => {
  await conSocia(async ({ studio, socio }) => {
    await sql`update public.socios set stripe_payment_method_id = 'pm_test' where id = ${socio}`;
    const r = await crear(studio.studioId, socio, { cuota: 25, auto: true });
    assert.ok(!r.error, r.error?.message);
    assert.ok((await recibos(socio))[0].proximo_reintento);
    const cambio = await admin.rpc('modificar_pausa_membresia', {
      p_id: r.id, p_studio_id: studio.studioId, p_vuelve_el: null, p_cuota: 25, p_cobro_automatico: false, p_actor: null,
    });
    assert.ok(!cambio.error, cambio.error?.message);
    assert.equal((await recibos(socio))[0].proximo_reintento, null);
  });
});

test('sin fecha de vuelta sigue en pausa y cobra el periodo siguiente, solo el que corre', async () => {
  await conSocia(async ({ studio, socio }) => {
    const { id } = await crear(studio.studioId, socio, { cuota: 20 });
    // Como si hubieran pasado tres meses sin que corriera nada.
    await sql`update public.pausas_membresia set desde = public.hoy_estudio() - 95, cobrar_desde = public.hoy_estudio() - 95 where id = ${id}`;
    await procesar();
    await procesar();
    assert.equal((await pausa(id)).estado, 'ACTIVA');
    assert.equal((await recibos(socio)).length, 2, 'el de hoy y el del periodo en curso; los atrasados no se acumulan');
  });
});

test('con fecha de vuelta termina sola, alarga el plan lo que duró y no cobra de más', async () => {
  await conSocia(async ({ studio, socio, sus }) => {
    const { id } = await crear(studio.studioId, socio, { vuelve: await dia(30) });
    await sql`update public.pausas_membresia set desde = public.hoy_estudio() - 10, vuelve_el = public.hoy_estudio() where id = ${id}`;
    await sql`update public.congelaciones set desde = public.hoy_estudio() - 10 where pausa_id = ${id}`;
    await procesar();
    assert.equal((await pausa(id)).estado, 'FINALIZADA');
    assert.deepEqual(await plan(sus), { estado: 'ACTIVA', fecha_fin: '2030-01-11', sesiones_restantes: 7 });
    assert.notEqual(await codigoAlReservar(studio.studioId, socio, 3), 'en-pausa');
    await procesar();
    assert.equal((await plan(sus)).fecha_fin, '2030-01-11', 'procesar dos veces no alarga dos veces');
  });
});

test('programada: hasta que empieza su plan sigue activo; solo se bloquean las clases de dentro', async () => {
  await conSocia(async ({ studio, socio, sus }) => {
    const { id } = await crear(studio.studioId, socio, { desde: await dia(10), vuelve: await dia(20), cuota: 20 });
    assert.equal((await pausa(id)).estado, 'PROGRAMADA');
    assert.equal((await plan(sus)).estado, 'ACTIVA');
    assert.equal((await recibos(socio)).length, 0);
    assert.notEqual(await codigoAlReservar(studio.studioId, socio, 3), 'en-pausa');
    assert.equal(await codigoAlReservar(studio.studioId, socio, 15), 'en-pausa');
    assert.notEqual(await codigoAlReservar(studio.studioId, socio, 25), 'en-pausa');
  });
});

test('terminar antes anula lo que no se ha intentado cobrar; lo cobrado se queda y no se cobra otro mes', async () => {
  await conSocia(async ({ studio, socio }) => {
    const primera = await crear(studio.studioId, socio, { cuota: 20 });
    const fin = () => admin.rpc('finalizar_pausa_membresia', { p_id: primera.id, p_studio_id: studio.studioId, p_actor: null });
    assert.ok(!(await fin()).error);
    assert.ok(!(await fin()).error, 'terminarla dos veces no falla');
    assert.deepEqual((await recibos(socio)).map(r => r.estado), ['ANULADO']);

    const segunda = await crear(studio.studioId, socio, { cuota: 20 });
    assert.ok(!segunda.error, segunda.error?.message);
    const vivo = (await recibos(socio)).find(r => r.estado === 'PENDIENTE')!;
    const { error } = await admin.from('recibos').update({ estado: 'COBRADO', fecha_cobro: new Date().toISOString() }).eq('id', vivo.id);
    assert.ok(!error, error?.message);
    await admin.rpc('finalizar_pausa_membresia', { p_id: segunda.id, p_studio_id: studio.studioId, p_actor: null });
    await crear(studio.studioId, socio, { cuota: 20 });
    await procesar();
    assert.deepEqual((await recibos(socio)).map(r => r.estado).sort(), ['ANULADO', 'COBRADO'], 'el mes pagado sigue corriendo');
  });
});

test('un cobro fallido no duplica el recibo ni toca el plan', async () => {
  await conSocia(async ({ studio, socio, sus }) => {
    await crear(studio.studioId, socio, { cuota: 20 });
    const [recibo] = await recibos(socio);
    await admin.from('recibos').update({ estado: 'FALLIDO' }).eq('id', recibo.id);
    await procesar();
    assert.deepEqual((await recibos(socio)).map(r => r.estado), ['FALLIDO']);
    assert.equal((await plan(sus)).estado, 'PAUSADA', 'la pausa sigue: ni se cancela ni se reactiva');
  });
});

test('dar de baja termina la pausa', async () => {
  await conSocia(async ({ studio, socio }) => {
    const { id } = await crear(studio.studioId, socio, { cuota: 20 });
    const { error } = await admin.from('socios').update({ activo: false }).eq('id', socio);
    assert.ok(!error, error?.message);
    assert.equal((await pausa(id)).estado, 'FINALIZADA');
  });
});

test('ni otro estudio ni el navegador pueden verla de más o escribirla', async () => {
  await conSocia(async ({ studio, socio }) => {
    const ajeno = await crearStudioConPropietaria(admin);
    try {
      const { id } = await crear(studio.studioId, socio);
      assert.equal((await studio.comoPropietaria.from('pausas_membresia').select('id')).data?.length, 1);
      assert.equal((await ajeno.comoPropietaria.from('pausas_membresia').select('id')).data?.length, 0);
      assert.match((await crear(ajeno.studioId, socio)).error?.message ?? '', /SOCIA_NO_DISPONIBLE/);
      const finAjeno = await admin.rpc('finalizar_pausa_membresia', { p_id: id, p_studio_id: ajeno.studioId, p_actor: null });
      assert.match(finAjeno.error?.message ?? '', /PAUSA_NO_ENCONTRADA/);
      for (const cliente of [studio.comoPropietaria, ajeno.comoPropietaria]) {
        assert.ok((await cliente.rpc('finalizar_pausa_membresia', { p_id: id, p_studio_id: studio.studioId, p_actor: null })).error);
        assert.ok((await cliente.from('pausas_membresia').update({ cuota_mensual: 1 }).eq('id', id)).error);
        assert.ok((await cliente.from('pausas_membresia').delete().eq('id', id)).error);
      }
      assert.equal((await pausa(id)).estado, 'ACTIVA');
    } finally {
      await limpiarFixtures(admin, [ajeno]);
    }
  });
});

test.after(async () => { await sql.end(); });
