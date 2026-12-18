import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerEstadoTentareParaMigracion } from './migracion-plazas-fijas-lectura.ts';
import { simularMigracionGrupos, type GrupoMomence } from '../migracion/plazas-fijas-simulacion.ts';

// Cliente ficticio: cada tabla devuelve sus filas; se puede hacer fallar la lectura de reservas o la función de cierres.
const FECHA = new Date(Date.now() + 7 * 86_400_000);
FECHA.setUTCHours(10, 0, 0, 0);
function admin(falla: 'reservas' | 'fecha_en_cierre' | null) {
  const filas: Record<string, unknown[]> = {
    socios: [{ id: 'soc', email: 'ana@ejemplo.test' }], salas: [{ id: 'sala', nombre: 'Reformer' }],
    planes_tarifa: [{ id: 'p', nombre: 'Semanal', tipo: 'MENSUAL', limite_mensual: null }],
    suscripciones: [{ socio_id: 'soc', plan_id: 'p', sesiones_restantes: null, fecha_fin: null }],
    sesiones: [{ id: 's1', sala_id: 'sala', tipo_clase_id: 't', inicio: FECHA.toISOString(), cancelada: false, aforo_maximo: 4 }],
  };
  const lectura = (data: unknown[], error: { message: string } | null) => {
    const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: error ? null : data, error }).then(ok) };
    for (const m of ['select', 'eq', 'in', 'not', 'gt', 'lt', 'order', 'limit']) q[m] = () => q;
    return q;
  };
  return {
    from: (t: string) => lectura(filas[t] ?? [], falla === t ? { message: 'fallo' } : null),
    rpc: () => Promise.resolve(falla === 'fecha_en_cierre' ? { data: null, error: { message: 'fallo' } } : { data: false, error: null }),
  } as never;
}

const simular = async (falla: 'reservas' | 'fecha_en_cierre' | null) => {
  const estado = await leerEstadoTentareParaMigracion(admin(falla), 'studio');
  const hora = estado.sesiones[0].hora;
  const grupo: GrupoMomence = {
    id: 'g', nombre: 'G', diaSemana: new Date(`${estado.sesiones[0].fecha}T12:00:00Z`).getUTCDay(), hora, sala: 'Reformer',
    miembros: [{ clienteId: 'm', email: 'ana@ejemplo.test', tarifa: 'Semanal', saldoSesiones: null, renovacion: null, fechasReservadas: [] }],
  };
  return simularMigracionGrupos([grupo], estado).grupos[0].filas[0];
};

test('con las dos lecturas bien, la fecha se reservaría', async () => {
  assert.equal((await simular(null)).fechas[0].tentare, 'RESERVARIA');
});

test('si falla la lectura de reservas, el aforo no se da por libre: fila a revisión y fecha sin confirmar', async () => {
  const fila = await simular('reservas');
  assert.ok(fila.revision.includes('OCUPACION_NO_VERIFICABLE'));
  assert.equal(fila.fechas[0].tentare, 'SIN_PLAZA');
  assert.match(fila.fechas[0].motivo, /Pendiente de revisión/);
});

test('si falla fecha_en_cierre, el día no se da por abierto: fila a revisión y fecha sin confirmar', async () => {
  const fila = await simular('fecha_en_cierre');
  assert.ok(fila.revision.includes('CIERRE_NO_VERIFICABLE'));
  assert.equal(fila.fechas[0].tentare, 'SIN_PLAZA');
  assert.match(fila.fechas[0].motivo, /Pendiente de revisión/);
});
