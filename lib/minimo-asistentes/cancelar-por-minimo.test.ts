import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelarSesionesPorMinimoNoAlcanzado } from './cancelar-por-minimo.ts';

// El barrido de verdad contra una base de mentira que entiende los filtros que usa. Lo que se protege: una clase con su
// mínimo cubierto no se cancela porque a alguien ya le hayan pasado lista, ni porque una lectura haya fallado.

type Fila = Record<string, unknown>;

function base(tablas: Record<string, Fila[]>, falla?: string) {
  const admin = {
    from(tabla: string) {
      let filas = tablas[tabla] ?? [];
      const q = {
        select: () => q,
        order: () => q,
        eq: (c: string, v: unknown) => { filas = filas.filter((f) => f[c] === v); return q; },
        in: (c: string, v: unknown[]) => { filas = filas.filter((f) => v.includes(f[c])); return q; },
        gt: (c: string, v: string) => { filas = filas.filter((f) => String(f[c]) > v); return q; },
        lte: (c: string, v: string) => { filas = filas.filter((f) => String(f[c]) <= v); return q; },
        range: async (a: number, b: number) => (tabla === falla
          ? { data: null, error: { message: `no se pudo leer ${tabla}` } }
          : { data: filas.slice(a, b + 1), error: null }),
      };
      return q;
    },
  };
  return admin as unknown as NonNullable<Parameters<typeof cancelarSesionesPorMinimoNoAlcanzado>[0]>['admin'];
}

const enMin = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const reserva = (id: string, estado: string, sesion = 'c1') => ({ id, sesion_id: sesion, estado });
const escenario = (reservas: Fila[], extra: Record<string, Fila[]> = {}) => ({
  sesiones: [{ id: 'c1', studio_id: 's1', tipo_clase_id: 't1', inicio: enMin(30), cancelada: false }],
  studios: [{ id: 's1', minimo_asistentes_por_clase: 3 }],
  tipos_clase: [{ id: 't1', minimo_asistentes_por_clase: null }],
  reservas,
  ...extra,
});

async function barrer(tablas: Record<string, Fila[]>, falla?: string, alCancelar?: () => void) {
  const canceladas: string[] = [];
  const r = await cancelarSesionesPorMinimoNoAlcanzado({
    admin: base(tablas, falla), cancelar: async ({ sesionId }) => { canceladas.push(sesionId); alCancelar?.(); },
  });
  assert.equal(r.canceladas, canceladas.length);
  return canceladas;
}

test('mínimo 3, tres apuntadas y una ya marcada «Vino»: la clase se da', async () => {
  assert.deepEqual(await barrer(escenario([reserva('r1', 'ASISTIDA'), reserva('r2', 'CONFIRMADA'), reserva('r3', 'CONFIRMADA')])), []);
});

test('con todas marcadas «Vino» tampoco se cancela', async () => {
  assert.deepEqual(await barrer(escenario(['r1', 'r2', 'r3'].map((id) => reserva(id, 'ASISTIDA')))), []);
});

test('por debajo del mínimo se cancela: ni la espera, ni lo pendiente, ni lo cancelado cuentan', async () => {
  assert.deepEqual(await barrer(escenario([
    reserva('r1', 'CONFIRMADA'), reserva('r2', 'CONFIRMADA'), reserva('r3', 'LISTA_ESPERA'), reserva('r4', 'PENDIENTE_APROBACION'), reserva('r5', 'CANCELADA'),
  ])), ['c1']);
});

test('por debajo del mínimo, pero con alguien ya en la sala: no se cancela sola', async () => {
  // Se quedaría fuera, sin aviso y con la sesión gastada: su reserva seguiría «asistida» en una clase cancelada.
  assert.deepEqual(await barrer(escenario([reserva('r1', 'ASISTIDA'), reserva('r2', 'CONFIRMADA')])), []);
  // Y no protege a otra clase del mismo barrido.
  const dos = escenario([reserva('r1', 'ASISTIDA'), reserva('r2', 'CONFIRMADA', 'c2')]);
  dos.sesiones.push({ ...dos.sesiones[0], id: 'c2' });
  assert.deepEqual(await barrer(dos), ['c2']);
});

test('lo que cambia mientras se cancelan las anteriores se ve: «Vino» o la reserva que faltaba salvan la clase', async () => {
  for (const llega of [reserva('r9', 'ASISTIDA', 'c2'), reserva('r9', 'CONFIRMADA', 'c2')]) {
    const dos = escenario([reserva('r1', 'CONFIRMADA'), reserva('r2', 'CONFIRMADA', 'c2'), reserva('r3', 'CONFIRMADA', 'c2')]);
    dos.sesiones.push({ ...dos.sesiones[0], id: 'c2' });
    assert.deepEqual(await barrer(dos, undefined, () => { dos.reservas.push(llega); }), ['c1'], String(llega.estado));
  }
});

test('si no se pueden leer las reservas, no se cancela ninguna clase: falla y se reintenta en el siguiente barrido', async () => {
  const llenas = escenario(['r1', 'r2', 'r3'].map((id) => reserva(id, 'CONFIRMADA')));
  await assert.rejects(barrer(llenas, 'reservas'), /no se pudo leer reservas/);
});

test('un tipo exento no hereda el mínimo del estudio porque su lectura haya fallado', async () => {
  const exento = escenario([], { tipos_clase: [{ id: 't1', minimo_asistentes_por_clase: 0 }] });
  assert.deepEqual(await barrer(exento), []);
  await assert.rejects(barrer(exento, 'tipos_clase'), /no se pudo leer tipos_clase/);
});
