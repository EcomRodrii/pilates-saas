import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estadoReapertura, type ClaseParaReabrir } from './reabrir-clase.ts';
import { reabrirClase, type CancelarPorCierre } from './reabrir-clase-servidor.ts';

const sinCarrera: CancelarPorCierre = async () => { throw new Error('no debía volver a cancelar'); };

const AHORA = Date.parse('2026-12-31T10:00:00Z');
const INICIO = '2027-01-04T08:30:00Z';
const base: ClaseParaReabrir = { cancelada: true, motivo: 'cierre_centro', inicioMs: Date.parse(INICIO), diaCerrado: false, reservasVivas: 0 };

test('solo se reabre la que canceló un cierre ya retirado y aún no ha empezado', () => {
  assert.equal(estadoReapertura(base, AHORA), 'se_puede');
  assert.equal(estadoReapertura({ ...base, motivo: null }, AHORA), 'manual');
  assert.equal(estadoReapertura({ ...base, motivo: 'minimo_no_alcanzado' }, AHORA), 'otro_motivo');
  assert.equal(estadoReapertura({ ...base, diaCerrado: true }, AHORA), 'sigue_cerrado');
  assert.equal(estadoReapertura({ ...base, inicioMs: AHORA }, AHORA), 'empezada');
  assert.equal(estadoReapertura({ ...base, reservasVivas: 1 }, AHORA), 'reservas_vivas');
  assert.equal(estadoReapertura({ ...base, cancelada: false }, AHORA), 'abierta');
});

type Fila = Record<string, unknown>;
/** Doble de la base: filtra de verdad y apunta qué tablas se escriben. */
function base_(tablas: Record<string, Fila[]>, errorAlEscribir?: { code: string }, alAbrir?: () => void) {
  const escritas: { tabla: string; ids: unknown[] }[] = [];
  const from = (tabla: string) => {
    const filtros: ((f: Fila) => boolean)[] = [];
    let cambio: Fila | null = null;
    const q = {
      select: () => q,
      update: (c: Fila) => { cambio = c; return q; },
      is: (k: string, v: unknown) => { filtros.push(f => (f[k] ?? null) === v); return q; },
      eq: (k: string, v: unknown) => { filtros.push(f => f[k] === v); return q; },
      in: (k: string, v: unknown[]) => { filtros.push(f => v.includes(f[k])); return q; },
      lte: (k: string, v: string) => { filtros.push(f => String(f[k]) <= v); return q; },
      gte: (k: string, v: string) => { filtros.push(f => String(f[k]) >= v); return q; },
      lt: (k: string, v: string) => { filtros.push(f => String(f[k]) < v); return q; },
      like: (k: string, v: string) => { filtros.push(f => String(f[k]).startsWith(v.slice(0, -1))); return q; },
      gt: (k: string, v: string) => { filtros.push(f => String(f[k]) > v); return q; },
      limit: () => q,
      maybeSingle: async () => ({ data: (tablas[tabla] ?? []).filter(f => filtros.every(p => p(f)))[0] ?? null, error: null }),
      then(ok: (r: unknown) => unknown) {
        const filas = (tablas[tabla] ?? []).filter(f => filtros.every(p => p(f)));
        if (cambio && errorAlEscribir && tabla === 'sesiones') return Promise.resolve({ data: null, error: errorAlEscribir }).then(ok);
        if (cambio) {
          filas.forEach(f => Object.assign(f, cambio));
          escritas.push({ tabla, ids: filas.map(f => f.id) });
          if (tabla === 'sesiones') alAbrir?.();
        }
        return Promise.resolve({ data: filas, error: null }).then(ok);
      },
    };
    return q;
  };
  return { admin: { from } as never, escritas };
}

const clase = (id: string, extra: Fila = {}): Fila => ({ id, studio_id: 'e1', inicio: INICIO, cancelada: true, cancelada_motivo: 'cierre_centro', ...extra });
const reservaCancelada: Fila = { id: 'r1', studio_id: 'e1', sesion_id: 's1', estado: 'CANCELADA', cancelada_motivo: null, cancelada_tardia: false };

test('reabre SOLO la clase elegida: la reserva sigue cancelada y no se tocan bonos ni recibos', async () => {
  const tablas = { sesiones: [clase('s1'), clase('s2')], cierres_estudio: [], reservas: [{ ...reservaCancelada }] };
  const { admin, escritas } = base_(tablas);
  assert.deepEqual(await reabrirClase(admin, 'e1', 's1', sinCarrera, AHORA), { ok: true });
  assert.deepEqual(escritas.filter(e => e.ids.length), [{ tabla: 'sesiones', ids: ['s1'] }]);
  assert.equal(tablas.reservas[0].cancelada_tardia, false);
  assert.equal(tablas.sesiones[0].cancelada, false);
  assert.equal(tablas.sesiones[1].cancelada, true);
  assert.equal(tablas.reservas[0].estado, 'CANCELADA');
});

test('con el festivo puesto, cancelada a mano, de otro estudio o repetida no escribe nada', async () => {
  const cierre = { id: 'c', studio_id: 'e1', desde: '2027-01-04', hasta: '2027-01-04' };
  const casos: [Record<string, Fila[]>, string, number, RegExp][] = [
    [{ sesiones: [clase('s1')], cierres_estudio: [cierre], reservas: [] }, 'e1', 409, /sigue marcado como cerrado/],
    [{ sesiones: [clase('s1', { cancelada_motivo: null })], cierres_estudio: [], reservas: [] }, 'e1', 409, /a mano/],
    [{ sesiones: [clase('s1')], cierres_estudio: [], reservas: [] }, 'e2', 404, /no existe/],
    [{ sesiones: [clase('s1', { cancelada: false, cancelada_motivo: null })], cierres_estudio: [], reservas: [] }, 'e1', 409, /ya está abierta/],
  ];
  for (const [tablas, estudio, status, texto] of casos) {
    const { admin, escritas } = base_(tablas);
    const r = await reabrirClase(admin, estudio, 's1', sinCarrera, AHORA);
    assert.ok(!r.ok && r.status === status && texto.test(r.error), JSON.stringify(r));
    assert.equal(escritas.length, 0);
  }
});

test('si la sala o la instructora ya tienen otra clase a esa hora, se dice y no se abre', async () => {
  const { admin } = base_({ sesiones: [clase('s1')], cierres_estudio: [], reservas: [] }, { code: '23P01' });
  const r = await reabrirClase(admin, 'e1', 's1', sinCarrera, AHORA);
  assert.ok(!r.ok && r.status === 409 && /otra clase a esa hora/.test(r.error));
});

test('no toca el histórico de reservas y deja avisar otra vez si se vuelve a cancelar', async () => {
  const tablas = {
    sesiones: [clase('s1')], cierres_estudio: [],
    reservas: [{ ...reservaCancelada, cancelada_motivo: 'cierre_centro', cancelada_tardia: true }],
    notification: [{ id: 'n1', studio_id: 'e1', dedup_key: 'clase-cancelada:s1:u1' }, { id: 'n2', studio_id: 'e1', dedup_key: 'clase-cancelada:s2:u1' }],
  };
  const antes = JSON.stringify(tablas.reservas);
  const { admin, escritas } = base_(tablas);
  assert.deepEqual(await reabrirClase(admin, 'e1', 's1', sinCarrera, AHORA), { ok: true });
  assert.equal(JSON.stringify(tablas.reservas), antes);
  assert.ok(escritas.every(e => e.tabla !== 'reservas'));
  assert.deepEqual(tablas.notification.map(x => x.dedup_key), ['reabierta:n1:clase-cancelada:s1:u1', 'clase-cancelada:s2:u1']);
});

test('si el festivo vuelve mientras se reabre, la clase no queda abierta (ni con alguien ya apuntado)', async () => {
  const tablas = {
    sesiones: [clase('s1')], cierres_estudio: [] as Fila[], reservas: [] as Fila[],
    // La fila del cierre aparece justo al escribir la sesión, y ya hay quien ha reservado.
  };
  const { admin } = base_(tablas, undefined, () => {
    tablas.cierres_estudio.push({ id: 'c', studio_id: 'e1', desde: '2027-01-04', hasta: '2027-01-04' });
    tablas.reservas.push({ id: 'r9', studio_id: 'e1', sesion_id: 's1', estado: 'CONFIRMADA' });
  });
  const pedidas: unknown[] = [];
  const cancelar: CancelarPorCierre = async p => { pedidas.push(p); Object.assign(tablas.sesiones[0], { cancelada: true }); return { ok: true }; };
  const r = await reabrirClase(admin, 'e1', 's1', cancelar, AHORA);
  assert.ok(!r.ok && r.status === 409 && /sigue marcado como cerrado/.test(r.error));
  assert.deepEqual(pedidas, [{ studioId: 'e1', sesionId: 's1', motivo: 'cierre_centro' }]);
  assert.equal(tablas.sesiones[0].cancelada, true);

  // La cancelación dice que sí pero la clase sigue abierta: no se da por cerrada.
  Object.assign(tablas.sesiones[0], { cancelada: true, cancelada_motivo: 'cierre_centro' });
  tablas.cierres_estudio.length = 0;
  tablas.reservas.length = 0;
  const falla = await reabrirClase(admin, 'e1', 's1', async () => ({ ok: true }), AHORA);
  assert.ok(!falla.ok && falla.status === 500 && /no ha quedado bien cancelada/.test(falla.error));
});

test('con una cita 1:1 de quien la da a esa hora no se abre', async () => {
  const { admin, escritas } = base_({
    sesiones: [clase('s1', { instructor_id: 'i1', fin: '2027-01-04T09:25:00Z' })], cierres_estudio: [], reservas: [],
    citas: [{ id: 'c1', studio_id: 'e1', instructor_id: 'i1', estado: 'CONFIRMADA', inicio: '2027-01-04T09:00:00Z', fin: '2027-01-04T10:00:00Z' }],
  });
  const res = await reabrirClase(admin, 'e1', 's1', sinCarrera, AHORA);
  assert.ok(!res.ok && /cita a esa hora/.test(res.error));
  assert.equal(escritas.filter(e => e.tabla === 'sesiones').length, 0);
});
