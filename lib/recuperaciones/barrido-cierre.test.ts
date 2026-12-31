import { test } from 'node:test';
import assert from 'node:assert/strict';
import { otorgarRecuperacionesSemanales, type DepsBarrido } from './otorgar-semanales.ts';
import { leerCompleto } from './lectura-completa.ts';

// El barrido REAL (`otorgarRecuperacionesSemanales`) contra un Supabase de mentira en memoria y datos ficticios.
// Lo que se fija es la causa POSITIVA: solo se compensa lo que el cierre del centro quitó de verdad, solo el hueco
// que se quedó sin usar, nada que el cierre ya hubiera entregado, y nada con la semana incompleta.

type Fila = Record<string, unknown>;
interface Mundo {
  studios: Fila[]; sesiones: Fila[]; reservas: Fila[]; suscripciones: Fila[]; planes_tarifa: Fila[];
  plan_tipos_clase: Fila[]; movimientos_derecho: Fila[];
}
interface Opciones {
  /** Tabla que devuelve error. */
  falla?: string;
  /** Tabla cuyas lecturas se truncan a N filas (tope de filas del proyecto) manteniendo el recuento real. */
  trunca?: { tabla: string; n: number };
  /** La RPC de concesión devuelve error. */
  rpcFalla?: boolean;
}

function fakeAdmin(mundo: Mundo, o: Opciones = {}) {
  const rpc: { args: Record<string, unknown> }[] = [];
  const origenes = new Set<string>();
  const from = (tabla: string) => {
    const filtros: ((f: Fila) => boolean)[] = [];
    let rango: [number, number] | null = null;
    let conCount = false;
    const q = {
      select(_c: string, opts?: { count?: string }) { conCount = opts?.count === 'exact'; return q; },
      eq(k: string, v: unknown) { filtros.push(f => f[k] === v); return q; },
      in(k: string, vs: unknown[]) { filtros.push(f => vs.includes(f[k])); return q; },
      gte(k: string, v: string) { filtros.push(f => new Date(String(f[k])).getTime() >= new Date(v).getTime()); return q; },
      lt(k: string, v: string) { filtros.push(f => new Date(String(f[k])).getTime() < new Date(v).getTime()); return q; },
      order() { return q; },
      range(d: number, h: number) { rango = [d, h]; return q; },
      then(res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) {
        let out: unknown;
        if (o.falla === tabla) out = { data: null, error: { message: 'boom' }, count: null };
        else {
          const todas = ((mundo as unknown as Record<string, Fila[]>)[tabla] ?? []).filter(f => filtros.every(fn => fn(f)));
          let pag = rango ? todas.slice(rango[0], rango[1] + 1) : todas;
          if (o.trunca?.tabla === tabla) pag = pag.slice(0, Math.max(0, Math.min(pag.length, o.trunca.n - (rango?.[0] ?? 0))));
          out = { data: pag, error: null, count: conCount ? todas.length : null };
        }
        return Promise.resolve(out).then(res, rej);
      },
    };
    return q;
  };
  const admin = {
    from,
    rpc: async (_n: string, args: Record<string, unknown>) => {
      rpc.push({ args });
      if (o.rpcFalla) return { data: null, error: { message: 'rpc caida' } };
      const origen = String(args.p_origen_reserva_id);
      if (origenes.has(origen)) return { data: 'YA_EXISTE' };
      origenes.add(origen);
      return { data: 'CREADA' };
    },
  };
  return { admin: admin as unknown as DepsBarrido['admin'], rpc };
}

// «Hoy» = lunes 21-dic-2026: la semana cerrada es lun 14 – dom 20.
const HOY = new Date('2026-12-21T04:15:00Z');
const STUDIO = 'studio-ficticio';
const MARTES = '2026-12-15T10:00:00.000Z';
const JUEVES = '2026-12-17T10:00:00.000Z';

function mundoBase(): Mundo {
  return {
    studios: [{ id: STUDIO, recuperacion_auto_semanal: true, recuperacion_solo_en_la_semana: false }],
    // Martes: cerrada por el centro (festivo). Jueves: clase normal.
    sesiones: [
      { id: 'ses-martes', studio_id: STUDIO, tipo_clase_id: null, inicio: MARTES, cancelada: true, cancelada_motivo: 'cierre_centro' },
      { id: 'ses-jueves', studio_id: STUDIO, tipo_clase_id: null, inicio: JUEVES, cancelada: false, cancelada_motivo: null },
    ],
    reservas: [],
    // Cuota de 2 clases a la semana (plan con límite semanal).
    planes_tarifa: [{ id: 'plan-2', studio_id: STUDIO, nombre: 'Cuota 2/sem', precio: 60, tipo: 'MENSUAL', sesiones: null, limite_semanal: 2, activo: true }],
    suscripciones: [{ id: 'sus-ana', studio_id: STUDIO, socio_id: 'ana', plan_id: 'plan-2', estado: 'ACTIVA', fecha_inicio: '2026-01-01', fecha_fin: null }],
    plan_tipos_clase: [],
    movimientos_derecho: [],
  };
}

const reservaCierre = (id: string, extra: Fila = {}): Fila => ({
  id, studio_id: STUDIO, socio_id: 'ana', sesion_id: 'ses-martes', estado: 'CANCELADA',
  cancelada_tardia: false, cancelada_motivo: 'cierre_centro', creado_en: '2026-12-01T10:00:00Z',
  gasta_clase_cuota: null, bono_consumo_rastreado: null, bono_decidido_en: null, bono_devuelto_en: null, bono_suscripcion_id: null, ...extra,
});
const reservaJueves = (id: string, estado = 'CONFIRMADA'): Fila => ({
  id, studio_id: STUDIO, socio_id: 'ana', sesion_id: 'ses-jueves', estado,
  cancelada_tardia: null, cancelada_motivo: null, creado_en: '2026-12-02T10:00:00Z',
  gasta_clase_cuota: null, bono_consumo_rastreado: null, bono_decidido_en: null, bono_devuelto_en: null,
});

async function barrer(mundo: Mundo, o: Opciones = {}) {
  const { admin, rpc } = fakeAdmin(mundo, o);
  const avisos: string[] = [];
  const res = await otorgarRecuperacionesSemanales(HOY, { admin, avisar: async (_a, s) => { avisos.push(s); } });
  assert.ok(!('error' in res), 'el barrido no debe devolver error');
  return { res: res as Exclude<typeof res, { error: string }>, rpc, avisos };
}

test('positivo: el cierre le quitó el martes y solo usó el jueves → UNA recuperación', async () => {
  const m = mundoBase();
  m.reservas = [reservaCierre('r-martes'), reservaJueves('r-jueves')];
  const { res, rpc } = await barrer(m);
  assert.equal(res.otorgadas, 1);
  assert.equal(rpc.length, 1);
  assert.equal(rpc[0].args.p_origen_reserva_id, 'r-martes');
  assert.match(String(rpc[0].args.p_motivo), /cerró/);
});

test('clase reabierta después: lo que quitó el cierre se sigue compensando, una vez', async () => {
  const m = mundoBase();
  m.sesiones[0] = { ...m.sesiones[0], cancelada: false, cancelada_motivo: null };
  m.reservas = [reservaCierre('r-martes'), reservaJueves('r-jueves')];
  const { rpc } = await barrer(m);
  assert.equal(rpc.length, 1);
  assert.match(String(rpc[0].args.p_origen_reserva_id), /r-martes/);
  assert.match(String(rpc[0].args.p_motivo), /cerró/);
});

test('clase reabierta con reserva antigua sin marca (queda «no se sabe») → no se concede', async () => {
  const m = mundoBase();
  m.sesiones[0] = { ...m.sesiones[0], cancelada: false, cancelada_motivo: null };
  m.reservas = [reservaCierre('r-antigua', { cancelada_motivo: null, cancelada_tardia: null }), reservaJueves('r-jueves')];
  const { rpc } = await barrer(m);
  assert.equal(rpc.length, 0);
});

test('el hueco que dejó el cierre ya lo usó esa semana → ninguna (no se regala una clase por festivo)', async () => {
  const m = mundoBase();
  m.reservas = [reservaCierre('r-martes'), reservaJueves('r-jueves'), reservaJueves('r-jueves-2', 'ASISTIDA')];
  const { rpc } = await barrer(m);
  assert.equal(rpc.length, 0);
});

test('CASO 1: cancelación tardía de la alumna ANTES del cierre (reserva sin marca) → no se concede', async () => {
  const m = mundoBase();
  // La soltó ella tarde y luego el centro cerró ese día: la reserva ya estaba CANCELADA, el trigger no la marca.
  m.reservas = [reservaCierre('r-tardia', { cancelada_tardia: true, cancelada_motivo: null }), reservaJueves('r-jueves')];
  const { rpc } = await barrer(m);
  assert.equal(rpc.length, 0);
});

test('ambigua: CANCELADA en clase cerrada sin marca (anterior a la migración) → no se concede', async () => {
  const m = mundoBase();
  m.reservas = [reservaCierre('r-antigua', { cancelada_motivo: null, cancelada_tardia: false }), reservaJueves('r-jueves')];
  const { rpc } = await barrer(m);
  assert.equal(rpc.length, 0);
});

test('CASO 2: reserva pagada con una recuperación que el cierre ya restituyó → no se concede otra', async () => {
  const m = mundoBase();
  m.reservas = [reservaCierre('r-con-recup'), reservaJueves('r-jueves')];
  // El rastro que deja `liberar_derecho` → trigger del ledger: la recuperación vuelve, con la reserva como referencia.
  m.movimientos_derecho = [{ id: 'mov-1', studio_id: STUDIO, reserva_id: 'r-con-recup', tipo: 'RESTITUCION_RECUPERACION' }];
  const { rpc } = await barrer(m);
  assert.equal(rpc.length, 0);
});

test('reserva pagada con bono que el cierre ya devolvió → no se concede otra', async () => {
  for (const variante of ['columna', 'ledger'] as const) {
    const m = mundoBase();
    m.reservas = [reservaCierre('r-bono', variante === 'columna' ? { bono_devuelto_en: '2026-12-10T10:00:00Z' } : {}), reservaJueves('r-jueves')];
    if (variante === 'ledger') m.movimientos_derecho = [{ id: 'mov-2', studio_id: STUDIO, reserva_id: 'r-bono', tipo: 'DEVOLUCION_BONO' }];
    const { rpc } = await barrer(m);
    assert.equal(rpc.length, 0, variante);
  }
});

test('reserva pagada con un bono y el estudio NO devuelve (sin rastro de devolución) → no se concede: es su política', async () => {
  const m = mundoBase();
  m.reservas = [reservaCierre('r-bono-sin-devolver', { bono_suscripcion_id: 'sus-bono', bono_consumo_rastreado: true, bono_decidido_en: '2026-12-02T10:00:00Z' }), reservaJueves('r-jueves')];
  const { rpc } = await barrer(m);
  assert.equal(rpc.length, 0);
});

test('un error de la RPC de concesión no se cuenta como «saltada»: queda como fallida', async () => {
  const m = mundoBase();
  m.reservas = [reservaCierre('r-martes'), reservaJueves('r-jueves')];
  const { res } = await barrer(m, { rpcFalla: true });
  assert.equal(res.otorgadas, 0);
  assert.equal(res.saltadas, 0);
  assert.equal(res.fallidas, 1);
});

test('lista de espera cancelada por el cierre: no llegó a ocupar plaza → no se concede', async () => {
  const m = mundoBase();
  m.reservas = [reservaCierre('r-espera', { bono_consumo_rastreado: true, bono_decidido_en: null }), reservaJueves('r-jueves')];
  const { rpc } = await barrer(m);
  assert.equal(rpc.length, 0);
});

test('idempotente: un segundo barrido no concede de nuevo', async () => {
  const m = mundoBase();
  m.reservas = [reservaCierre('r-martes'), reservaJueves('r-jueves')];
  const { admin, rpc } = fakeAdmin(m);
  const deps: DepsBarrido = { admin, avisar: async () => {} };
  await otorgarRecuperacionesSemanales(HOY, deps);
  const segundo = await otorgarRecuperacionesSemanales(HOY, deps);
  assert.equal(rpc.length, 2, 'la RPC se vuelve a llamar, pero dedupe por origen');
  assert.equal((segundo as { otorgadas: number }).otorgadas, 0);
});

test('lectura TRUNCADA (el tope del proyecto corta las reservas) → no se concede nada con la semana incompleta', async () => {
  const m = mundoBase();
  // El jueves usado queda fuera de la lectura truncada: sin el recuento exacto parecería un hueco sin usar.
  m.reservas = [reservaCierre('r-martes'), reservaJueves('r-jueves')];
  const { res, rpc } = await barrer(m, { trunca: { tabla: 'reservas', n: 1 } });
  assert.equal(rpc.length, 0);
  assert.equal(res.incompletos, 1);
});

test('lectura FALLIDA de cualquier tabla del cálculo → no se concede nada', async () => {
  for (const tabla of ['sesiones', 'reservas', 'suscripciones', 'planes_tarifa', 'movimientos_derecho']) {
    const m = mundoBase();
    m.reservas = [reservaCierre('r-martes'), reservaJueves('r-jueves')];
    const { res, rpc } = await barrer(m, { falla: tabla });
    assert.equal(rpc.length, 0, tabla);
    assert.equal(res.incompletos, 1, tabla);
  }
});

test('un estudio incompleto no frena a los demás', async () => {
  const m = mundoBase();
  m.studios.push({ id: 'otro', recuperacion_auto_semanal: true, recuperacion_solo_en_la_semana: false });
  m.reservas = [reservaCierre('r-martes'), reservaJueves('r-jueves')];
  // `otro` no tiene sesiones → sale vacío, y el primero se procesa.
  const { res, rpc } = await barrer(m);
  assert.equal(rpc.length, 1);
  assert.equal(res.incompletos, 0);
});

test('leerCompleto: pagina hasta el recuento exacto y falla cerrado si no cuadra', async () => {
  const filas = Array.from({ length: 2500 }, (_, i) => ({ i }));
  const ok = await leerCompleto<{ i: number }>(async (d, h) => ({ data: filas.slice(d, h + 1), error: null, count: filas.length }));
  assert.ok(ok.ok && ok.filas.length === 2500);
  // Tope del proyecto por debajo de la página (400): la siguiente empieza donde acabó la anterior y se lee todo.
  const topado = await leerCompleto<{ i: number }>(async (d, h) => ({ data: filas.slice(d, Math.min(h + 1, d + 400)), error: null, count: filas.length }));
  assert.ok(topado.ok && topado.filas.length === 2500);
  // Un recuento que no cuadra con lo que llega (filas que desaparecen) falla cerrado.
  const roto = await leerCompleto<{ i: number }>(async (d) => ({ data: d === 0 ? filas.slice(0, 1000) : [], error: null, count: filas.length }));
  assert.equal(roto.ok, false);
  assert.equal((await leerCompleto(async () => ({ data: [], error: { message: 'x' }, count: 0 }))).ok, false);
  assert.equal((await leerCompleto(async () => ({ data: [], error: null, count: null }))).ok, false);
  assert.equal((await leerCompleto(async () => ({ data: null, error: null, count: 0 }))).ok, false);
});
