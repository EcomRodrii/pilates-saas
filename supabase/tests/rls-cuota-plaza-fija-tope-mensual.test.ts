// «Su clase fija se para al llegar al máximo del mes» (`planes_tarifa.plaza_fija_respeta_limite_mensual`), contra una
// base de datos real. Enero de 2028 tiene cinco lunes (3, 10, 17, 24 y 31) y febrero, cuatro.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures, type StudioFixture,
} from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let contador = 0;
const idUnico = (prefijo: string) => `${prefijo}-quinta-${process.pid}-${Date.now()}-${contador++}`;
/** 12:00 UTC = 13:00 en Madrid en enero y febrero. */
const dia = (mes: 1 | 2, d: number) => new Date(Date.UTC(2028, mes - 1, d, 12));
const LUNES_ENE = [3, 10, 17, 24, 31];
const LUNES_FEB = [7, 14, 21, 28];

async function escenario(plan: { respeta: boolean; limite: number | null }, prueba: (e: {
  materializar: () => Promise<void>;
  confirmadas: () => Promise<string[]>;
  reservaSuelta: (d: number) => Promise<void>;
  llenar: (d: number) => Promise<void>;
  avisos: () => Promise<string[]>;
}) => Promise<void>) {
  const studio: StudioFixture = await crearStudioConPropietaria(admin);
  const studioId = studio.studioId;
  const meter = async (tabla: string, fila: Record<string, unknown>) => {
    const { error } = await admin.from(tabla).insert(fila);
    assert.ok(!error, `${tabla}: ${error?.message}`);
  };
  try {
    const sala = idUnico('sala');
    const tipo = idUnico('tc');
    await meter('salas', { id: sala, studio_id: studioId, nombre: 'Sala', capacidad: 10 });
    await meter('tipos_clase', { id: tipo, studio_id: studioId, nombre: 'Reformer' });
    const clases = [...LUNES_ENE.map(d => dia(1, d)), ...LUNES_FEB.map(d => dia(2, d))];
    for (const inicio of clases) {
      await meter('sesiones', {
        id: idUnico('ses'), studio_id: studioId, sala_id: sala, tipo_clase_id: tipo, inicio: inicio.toISOString(),
        fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(), aforo_maximo: 10,
      });
    }
    const socio = await crearSocia(admin, studioId);
    const planId = idUnico('plan');
    await meter('planes_tarifa', {
      id: planId, studio_id: studioId, nombre: 'Plan', precio: 10, tipo: 'MENSUAL', limite_mensual: plan.limite,
      ...(plan.respeta ? { plaza_fija_respeta_limite_mensual: true } : {}),
    });
    await meter('suscripciones', {
      id: idUnico('sus'), studio_id: studioId, socio_id: socio, plan_id: planId, estado: 'ACTIVA',
      fecha_inicio: new Date().toISOString().slice(0, 10), sesiones_restantes: null,
    });
    await meter('plazas_fijas', {
      id: idUnico('pf'), studio_id: studioId, socio_id: socio, dia_semana: 1, hora_inicio: '13:00', sala_id: sala,
      tipo_clase_id: tipo, vigencia_desde: '2027-12-01', estado: 'ACTIVA',
    });

    await prueba({
      materializar: async () => {
        const { error } = await admin.rpc('materializar_plazas_fijas_interno', { p_horizonte_dias: null, p_plaza_id: null, p_sesion_ids: null });
        assert.ok(!error, `materializar: ${error?.message}`);
      },
      confirmadas: async () => {
        const { data, error } = await admin.from('reservas').select('sesiones!inner(inicio)')
          .eq('studio_id', studioId).eq('socio_id', socio).eq('estado', 'CONFIRMADA');
        assert.ok(!error, `leer reservas: ${error?.message}`);
        return ((data ?? []) as unknown as { sesiones: { inicio: string } }[])
          .map(r => new Date(r.sesiones.inicio).toISOString().slice(0, 10)).sort();
      },
      llenar: async (d: number) => {
        const { data, error } = await admin.from('sesiones').update({ aforo_maximo: 1 })
          .eq('studio_id', studioId).eq('inicio', dia(1, d).toISOString()).select('id').single();
        assert.ok(!error, `llenar: ${error?.message}`);
        await meter('reservas', {
          id: idUnico('res'), studio_id: studioId, sesion_id: (data as { id: string }).id,
          socio_id: await crearSocia(admin, studioId), estado: 'CONFIRMADA',
        });
      },
      avisos: async () => {
        const { data, error } = await admin.rpc('plazas_fijas_sin_materializar', { p_horizonte_dias: 800 });
        assert.ok(!error, `avisos: ${error?.message}`);
        return ((data ?? []) as { socio_id: string; motivo: string }[]).filter(f => f.socio_id === socio).map(f => f.motivo);
      },
      reservaSuelta: async (d: number) => {
        const inicio = dia(1, d);
        const id = idUnico('ses');
        await meter('sesiones', {
          id, studio_id: studioId, tipo_clase_id: tipo, inicio: inicio.toISOString(),
          fin: new Date(inicio.getTime() + 50 * 60_000).toISOString(), aforo_maximo: 10,
        });
        await meter('reservas', { id: idUnico('res'), studio_id: studioId, sesion_id: id, socio_id: socio, estado: 'CONFIRMADA' });
      },
    });
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
}

const ene = (dias: number[]) => dias.map(d => `2028-01-${String(d).padStart(2, '0')}`);
const feb = (dias: number[]) => dias.map(d => `2028-02-${String(d).padStart(2, '0')}`);

test('de serie, la clase fija se le reserva las cinco semanas aunque su cuota diga 4 al mes', async () => {
  await escenario({ respeta: false, limite: 4 }, async e => {
    await e.materializar();
    assert.deepEqual(await e.confirmadas(), [...ene(LUNES_ENE), ...feb(LUNES_FEB)]);
  });
});

test('con el ajuste, se le reservan las cuatro primeras de enero y febrero entero', async () => {
  await escenario({ respeta: true, limite: 4 }, async e => {
    await e.materializar();
    assert.deepEqual(await e.confirmadas(), [...ene([3, 10, 17, 24]), ...feb(LUNES_FEB)]);
  });
});

test('volver a pasar el motor no le añade la quinta', async () => {
  await escenario({ respeta: true, limite: 4 }, async e => {
    await e.materializar();
    await e.materializar();
    assert.equal((await e.confirmadas()).length, 8);
  });
});

test('lo que ya tiene reservado ese mes por su cuenta cuenta para el máximo', async () => {
  await escenario({ respeta: true, limite: 4 }, async e => {
    await e.reservaSuelta(5);
    await e.materializar();
    assert.deepEqual((await e.confirmadas()).filter(d => d.startsWith('2028-01')), ene([3, 5, 10, 17]));
  });
});

test('el máximo es el de su tarifa: con 2 al mes, dos por mes', async () => {
  await escenario({ respeta: true, limite: 2 }, async e => {
    await e.materializar();
    assert.deepEqual(await e.confirmadas(), [...ene([3, 10]), ...feb([7, 14])]);
  });
});

test('con el ajuste pero sin máximo al mes, no cambia nada', async () => {
  await escenario({ respeta: true, limite: null }, async e => {
    await e.materializar();
    assert.equal((await e.confirmadas()).length, 9);
  });
});

test('si la primera semana está llena, esa no le gasta el máximo: viene las otras cuatro', async () => {
  await escenario({ respeta: true, limite: 4 }, async e => {
    await e.llenar(3);
    await e.materializar();
    assert.deepEqual((await e.confirmadas()).filter(d => d.startsWith('2028-01')), ene([10, 17, 24, 31]));
  });
});

test('llegada a su máximo, no se le avisa de que la quinta «está completa»', async () => {
  await escenario({ respeta: true, limite: 4 }, async e => {
    await e.materializar();
    await e.llenar(31);
    assert.deepEqual(await e.avisos(), []);
  });
});

test('control: sin el ajuste, si le falta sitio una semana sí se le avisa', async () => {
  await escenario({ respeta: false, limite: 4 }, async e => {
    await e.llenar(31);
    await e.materializar();
    assert.deepEqual(await e.avisos(), ['sin_aforo']);
  });
});
