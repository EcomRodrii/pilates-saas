// Aviso antes de apagar «Permitir clase fija»: lo que cuenta la ruta es lo que la base soltaría después.
// Contra una base de datos real. Los lunes de enero de 2028: 3, 10, 17, 24 y 31.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_LOCAL_URL;
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = process.env.SUPABASE_LOCAL_ANON_KEY;
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;

const admin = clienteAdminLocal();
let ruta: typeof import('../../app/api/planes/apagar-clase-fija/route.ts');
before(async () => { ruta = await import('../../app/api/planes/apagar-clase-fija/route.ts'); });

let n = 0;
const id = (p: string) => `${p}-apagar-${process.pid}-${Date.now()}-${n++}`;
async function meter(tabla: string, fila: Record<string, unknown>) {
  const { error } = await admin.from(tabla).insert(fila);
  assert.ok(!error, `${tabla}: ${error?.message}`);
}

test('cuenta lo que la base soltaría, no escribe y revalida antes de guardar', async () => {
  const studio = await crearStudioConPropietaria(admin);
  const s = studio.studioId;
  try {
    const [tipo, sala, mixta, libre] = ['tc', 'sala', 'mixta', 'libre'].map(id);
    await meter('tipos_clase', { id: tipo, studio_id: s, nombre: 'Reformer' });
    await meter('salas', { id: sala, studio_id: s, nombre: 'Sala', capacidad: 10 });
    await meter('planes_tarifa', { id: mixta, studio_id: s, nombre: 'Mixta', tipo: 'MENSUAL', precio: 60, plaza_fija_con_reparto: true,
      reparto_sesiones: [{ id: 'g1', sesiones: 2, tipos: [tipo] }] });
    await meter('planes_tarifa', { id: libre, studio_id: s, nombre: 'Libre', tipo: 'MENSUAL', precio: 80 });
    for (const dia of [3, 10, 17, 24, 31]) {
      const inicio = new Date(Date.UTC(2028, 0, dia, 12));
      await meter('sesiones', { id: id('ses'), studio_id: s, tipo_clase_id: tipo, sala_id: sala, aforo_maximo: 10,
        inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 50 * 60_000).toISOString() });
    }
    // Una solo con la repartida (pierde sus fechas) y otra que además tiene una cuota que cubre (no pierde nada).
    const socias = [await crearSocia(admin, s), await crearSocia(admin, s)];
    for (const socio of socias)
      await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socio, plan_id: mixta, estado: 'ACTIVA', fecha_inicio: '2028-01-01' });
    await meter('suscripciones', { id: id('sus'), studio_id: s, socio_id: socias[1], plan_id: libre, estado: 'ACTIVA', fecha_inicio: '2028-01-01' });
    for (const socio of socias) {
      const pf = id('pf');
      await meter('plazas_fijas', { id: pf, studio_id: s, socio_id: socio, sala_id: sala, tipo_clase_id: tipo, dia_semana: 1, hora_inicio: '13:00', vigencia_desde: '2028-01-01', estado: 'ACTIVA' });
      const { error } = await admin.rpc('materializar_plazas_fijas', { p_horizonte_dias: 3000, p_plaza_id: pf });
      assert.ok(!error, error?.message);
    }
    const politica = await admin.from('studios').update({ plaza_fija_sin_cuota: 'LIBERAR' }).eq('id', s);
    assert.ok(!politica.error, politica.error?.message);
    const sueltas = async () => {
      const { data, error } = await admin.rpc('reservas_plaza_fija_sin_cuota', { p_studio_id: s });
      assert.ok(!error, error?.message);
      return (data ?? []).length;
    };
    assert.equal(await sueltas(), 0);

    const token = (await studio.comoPropietaria.auth.getSession()).data.session!.access_token;
    const pedir = async (huella?: string) => {
      const r = await ruta.POST(new NextRequest('http://localhost/api/planes/apagar-clase-fija', {
        method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ planId: mixta, huella }),
      }));
      return { estado: r.status, d: await r.json() as { reservas: number; clientas: number; huella: string; confirmada: boolean } };
    };
    const contado = await pedir();
    assert.equal(contado.estado, 200);
    assert.ok(contado.d.reservas > 0);
    assert.equal(contado.d.clientas, 1);
    assert.equal(await sueltas(), 0, 'contar no cambia nada');
    assert.equal((await pedir('otra')).estado, 409);
    assert.equal((await pedir(contado.d.huella)).d.confirmada, true);
    assert.equal(await sueltas(), 0, 'la ruta no escribe');
    // El guardado de siempre: con la sesión del estudio y su RLS.
    const guardado = await studio.comoPropietaria.from('planes_tarifa').update({ plaza_fija_con_reparto: false }).eq('id', mixta).select('id');
    assert.ok(!guardado.error && guardado.data?.length, guardado.error?.message);
    assert.equal(await sueltas(), contado.d.reservas);
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
