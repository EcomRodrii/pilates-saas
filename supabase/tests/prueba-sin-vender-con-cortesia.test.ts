// El recorrido para probar una tarifa sin ponerla a la venta: oculta y «Asignable desde el panel», dada de cortesía con la
// misma lógica de servidor que usa la ficha, y reservas de verdad contra sus dos bolsas. Datos ficticios, base local.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { asignarPlan } from '../../lib/billing/cortesia-servidor.ts';
import { depsCortesiaSupabase } from '../../lib/billing/cortesia-deps.ts';

const admin = clienteAdminLocal();
let n = 0;
const sufijo = () => `${process.pid}${Date.now()}${++n}`;
const id = (p: string) => `${p}-psv${sufijo()}`;
const dia = (mas: number) => new Date(Date.now() + mas * 86_400_000).toISOString().slice(0, 10);

test('tarifa oculta asignada de cortesía: sin recibo, con sus bolsas, cancelación y lista de espera', async () => {
  const studio = await crearStudioConPropietaria(admin);
  const studioId = studio.studioId;
  const meter = async (tabla: string, fila: Record<string, unknown>) => {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `${tabla}: ${error?.message}`);
  };
  try {
    await admin.from('studios').update({ cancelacion_ventana_horas: 2 }).eq('id', studioId);
    const tipos = { reformer: id('tc'), yoga: id('tc'), fuerza: id('tc') };
    for (const [nombre, tc] of Object.entries(tipos)) await meter('tipos_clase', { id: tc, studio_id: studioId, nombre });

    const plan = id('plan');
    await meter('planes_tarifa', {
      id: plan, studio_id: studioId, nombre: 'Mix 4', precio: 69, tipo: 'MENSUAL', activo: false, matricula: 0,
      reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipos.reformer] }, { id: 'g2', sesiones: 2, tipos: [tipos.yoga, tipos.fuerza] }],
    });
    for (const tc of Object.values(tipos)) await meter('plan_tipos_clase', { studio_id: studioId, plan_id: plan, tipo_clase_id: tc });

    const darDeCortesia = async (socioId: string) => asignarPlan(
      depsCortesiaSupabase(admin), { userId: studio.authUserId, studioId, rol: 'PROPIETARIO' },
      { socioId, planId: plan, modo: 'CORTESIA', motivo: 'Prueba', suscripcion: { id: `sus-psv${sufijo()}` }, reciboCuota: null, matriculaReciboId: `rec-m-psv${sufijo()}`, cancelar: [] },
    );
    const clienta = await crearSocia(admin, studioId);
    assert.equal((await darDeCortesia(clienta)).status, 409, 'oculta y sin marcar: no se asigna');
    await admin.from('planes_tarifa').update({ venta_interna: true }).eq('id', plan);
    const alta = await darDeCortesia(clienta);
    assert.equal(alta.status, 200, JSON.stringify(alta.body));
    const { data: recibos } = await admin.from('recibos').select('id').eq('studio_id', studioId);
    assert.equal(recibos?.length, 0, 'la cortesía no genera ningún cobro');

    let hora = 6;
    const clase = async (tipo: keyof typeof tipos, mas: number, aforo = 10) => {
      const ses = id('ses');
      const h = String(hora++ % 14 + 6).padStart(2, '0');
      await meter('sesiones', { id: ses, studio_id: studioId, tipo_clase_id: tipos[tipo], aforo_maximo: aforo, inicio: `${dia(mas)}T${h}:00:00Z`, fin: `${dia(mas)}T${h}:50:00Z` });
      return ses;
    };
    const reservar = async (ses: string, socioId = clienta) => {
      const res = id('res');
      const { error } = await admin.rpc('reservar_plaza', { p_studio_id: studioId, p_sesion_id: ses, p_socio_id: socioId, p_reserva_id: res, p_spot_id: null });
      const { data } = await admin.from('reservas').select('estado').eq('id', res).maybeSingle();
      return { id: res, error: error?.message ?? null, estado: (data?.estado ?? null) as string | null };
    };
    const cancelar = async (res: string) => {
      const { error } = await admin.rpc('cancelar_reserva_plaza', { p_studio_id: studioId, p_reserva_id: res, p_socio_id: null, p_omitir_penalizacion: false });
      assert.ok(!error, error?.message);
    };

    // Las dos bolsas, por separado.
    const primera = await reservar(await clase('reformer', 3));
    assert.equal(primera.error, null);
    assert.equal((await reservar(await clase('reformer', 4))).error, null);
    assert.match((await reservar(await clase('reformer', 5))).error ?? 'entró', /LIMITE_MENSUAL/);
    assert.equal((await reservar(await clase('yoga', 6))).error, null);
    assert.equal((await reservar(await clase('fuerza', 7))).error, null);
    assert.match((await reservar(await clase('yoga', 8))).error ?? 'entró', /LIMITE_MENSUAL/);

    // Cancelar a tiempo devuelve la sesión a su bolsa.
    await cancelar(primera.id);
    const llena = await clase('reformer', 9, 1);
    const otra = await crearSocia(admin, studioId);
    assert.equal((await darDeCortesia(otra)).status, 200);
    const deOtra = await reservar(llena, otra);
    assert.equal(deOtra.error, null);

    // Clase llena: lista de espera, y al quedar libre entra.
    const espera = await reservar(llena);
    assert.equal(espera.error, null);
    assert.equal(espera.estado, 'LISTA_ESPERA');
    await cancelar(deOtra.id);
    const { error } = await admin.rpc('promocionar_siguiente_espera', { p_studio_id: studioId, p_sesion_id: llena, p_plazo_minutos: 0 });
    assert.ok(!error, error?.message);
    const { data: tras } = await admin.from('reservas').select('estado').eq('id', espera.id).single();
    assert.equal(tras?.estado, 'CONFIRMADA');
  } finally {
    for (const t of ['reservas', 'sesiones', 'recibos', 'suscripciones', 'planes_tarifa']) await admin.from(t).delete().eq('studio_id', studioId);
    await limpiarFixtures(admin, [studio]);
  }
});
