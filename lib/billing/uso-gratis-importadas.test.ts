import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reservasQueCuentan } from './uso-gratis-servidor.ts';

type Reserva = { id: string; studio_id: string; sesion_id: string; socio_id: string; sesiones: { inicio: string } };
type Lote = { id: string; studio_id: string; creado_en: string; deshecho: boolean; origen: [string, string, string][] };

// Un cliente de mentira: filtra por estudio, pagina por id y, como PostgREST, corta en `tope` filas.
type Fila = Record<string, unknown>;
function falso(reservas: Reserva[], lotes: Lote[], tope = 2, duenos: Record<string, string> = { A: 'd1', B: 'd2' }, vinculos: Fila[] = [], rota = '') {
  const consultas: string[] = [];
  const estudios = Object.entries(duenos).map(([id, owner]) => ({ id, owner_auth_user_id: owner, subscription_status: 'gratis' }));
  const admin = {
    from(tabla: string) {
      const filtros: [string, unknown[]][] = [];
      let despues = ''; let cabecera = false; let soloVivos = false; let porFecha = false; let unica = false;
      const q = {
        select(_c: string, o?: { head?: boolean }) { cabecera = !!o?.head; return q; },
        eq(c: string, v: unknown) { filtros.push([c, [v]]); return q; },
        in(c: string, v: unknown[]) { filtros.push([c, v]); return q; },
        is(c: string) { if (c === 'deshecho_en') soloVivos = true; return q; },
        gt(_c: string, v: string) { despues = v; return q; },
        order(c: string) { porFecha = c === 'creado_en'; return q; },
        maybeSingle() { unica = true; return q; },
        not() { return q; }, gte() { return q; }, lte() { return q; }, limit() { return q; },
        then(ok: (r: unknown) => unknown) {
          consultas.push(`${tabla}${cabecera ? ':recuento' : ''}`);
          let filas = (tabla === 'reservas' ? reservas : tabla === 'studios' ? estudios
            : tabla === 'vinculos_cuentas_gratis' ? vinculos : lotes.filter(l => !(soloVivos && l.deshecho))) as unknown as Fila[];
          for (const [c, v] of filtros) if (c === 'id' || c === 'studio_id' || c === 'owner_auth_user_id') filas = filas.filter(f => v.includes(f[c]));
          if (tabla === rota) return ok({ data: null, error: { message: 'sin red' } });
          if (cabecera) return ok({ count: filas.length, error: null });
          if (unica) return ok({ data: filas[0] ?? null, error: null });
          const orden = porFecha ? 'creado_en' : 'id';
          const data = filas.filter(f => porFecha || !despues || String(f.id) > despues)
            .sort((a, b) => String(a[orden]).localeCompare(String(b[orden]))).slice(0, porFecha ? 1 : tope);
          return ok({ data, error: null });
        },
      };
      return q;
    },
  };
  return { admin: admin as never, consultas };
}

const r = (id: string, sesion = 'c1', socio = 's1', studio = 'A', inicio = '2026-12-01T10:00:00+00:00'): Reserva =>
  ({ id, studio_id: studio, sesion_id: sesion, socio_id: socio, sesiones: { inicio } });
const lote = (id: string, filas: Reserva[], extra: Partial<Lote> = {}): Lote =>
  ({ id, studio_id: 'A', creado_en: '2026-12-10T09:00:00+00:00', deshecho: false, origen: filas.map(f => [f.id, f.sesion_id, f.socio_id]), ...extra });
const cuentan = (reservas: Reserva[], lotes: Lote[], studio = 'A') => reservasQueCuentan(falso(reservas, lotes).admin, studio, 'd', 'h');

test('sin importaciones basta el recuento: no se leen las filas', async () => {
  const f = falso([r('a'), r('b'), r('c')], []);
  assert.equal(await reservasQueCuentan(f.admin, 'A', 'd', 'h'), 3);
  assert.deepEqual(f.consultas, ['reservas:recuento', 'migracion_batches']);
});

test('más filas y lotes que una página: se descuentan todas las importadas', async () => {
  const importadas = ['i1', 'i2', 'i3', 'i4', 'i5'].map(id => r(id, `c-${id}`));
  assert.equal(await cuentan([...importadas, r('n1'), r('n2')], importadas.map((x, i) => lote(`mig-${i}`, [x]))), 2);
});

test('reimportar: dos lotes, cada reserva se descuenta una vez', async () => {
  const a = r('i1'); const b = r('i2', 'c2');
  assert.equal(await cuentan([a, b], [lote('mig-1', [a]), lote('mig-2', [a, b])]), 0);
});

test('borrada o sin escribir: el apunte que sobra no resta de las demás', async () => {
  assert.equal(await cuentan([r('n1')], [lote('mig-1', [r('fantasma')])]), 1);
});

test('lote deshecho: lo que quede cuenta', async () => {
  const a = r('i1');
  assert.equal(await cuentan([a], [lote('mig-1', [a], { deshecho: true })]), 1);
});

test('la misma clase y cliente vuelta a reservar (id nuevo), movida o reasignada: es uso nuevo', async () => {
  const antes = r('i1');
  assert.equal(await cuentan([r('n1')], [lote('mig-1', [antes])]), 1);
  assert.equal(await cuentan([r('i1', 'c9')], [lote('mig-1', [antes])]), 1);
  assert.equal(await cuentan([r('i1', 'c1', 's9')], [lote('mig-1', [antes])]), 1);
});

test('cuenta vinculada: el registro de un estudio no descuenta nada en otro', async () => {
  const a = r('i1'); const enB = r('i1', 'c1', 's1', 'B');
  assert.equal(await cuentan([a], [lote('mig-1', [a])]), 0);
  assert.equal(await cuentan([enB], [lote('mig-1', [a])], 'B'), 1);
});

test('solo el historial está exento: una clase posterior a la importación cuenta, también si se movió la fecha', async () => {
  const despues = r('i1', 'c1', 's1', 'A', '2026-12-10T09:00:01+00:00');
  assert.equal(await cuentan([despues], [lote('mig-1', [despues])]), 1);
  const antes = r('i1', 'c1', 's1', 'A', '2026-12-10T08:59:59+00:00');
  assert.equal(await cuentan([antes], [lote('mig-1', [antes])]), 0);
});

test('el corte es la primera importación del titular: subir cada semana las clases ya dadas no lo renueva', async () => {
  const historial = r('i1', 'c1', 's1', 'A', '2026-12-05T10:00:00+00:00');
  const dadaDespues = r('i2', 'c2', 's1', 'A', '2026-12-15T10:00:00+00:00');
  const semanal = lote('mig-2', [dadaDespues], { creado_en: '2026-12-20T09:00:00+00:00' });
  assert.equal(await cuentan([historial, dadaDespues], [lote('mig-1', [historial]), semanal]), 1);
  // Deshacer el primer lote no reinicia el corte.
  assert.equal(await cuentan([dadaDespues], [lote('mig-1', [historial], { deshecho: true }), semanal]), 1);
});

test('una importación por etapas sigue eximiendo el historial anterior al corte, llegue cuando llegue', async () => {
  const viejo = r('i2', 'c2', 's1', 'A', '2026-12-08T10:00:00+00:00');
  assert.equal(await cuentan([viejo], [lote('mig-1', [r('x')]), lote('mig-2', [viejo], { creado_en: '2026-12-20T09:00:00+00:00' })]), 0);
});

test('el corte es del grupo: otro estudio del titular, o el viejo al que se vincula la copia', async () => {
  const enB = r('i1', 'c1', 's1', 'B', '2026-12-15T10:00:00+00:00');
  const delA = lote('mig-a', [r('x')]);
  const delB = lote('mig-b', [enB], { studio_id: 'B', creado_en: '2026-12-20T09:00:00+00:00' });
  const con = (duenos: Record<string, string>, vinculos: Record<string, unknown>[] = []) =>
    reservasQueCuentan(falso([enB], [delA, delB], 2, duenos, vinculos).admin, 'B', 'd', 'h');
  assert.equal(await con({ A: 'd1', B: 'd2' }), 0);
  assert.equal(await con({ A: 'd1', B: 'd1' }), 1);
  assert.equal(await con({ A: 'd1', B: 'd2' }, [{ studio_id: 'B', vinculado_id: 'A', cuenta: true, descartado_en: null }]), 1);
});

test('si no se pueden leer los vínculos no hay cifra: queda la última medición buena', async () => {
  const a = r('i1');
  const f = falso([a], [lote('mig-1', [a])], 2, { A: 'd1' }, [], 'vinculos_cuentas_gratis');
  assert.equal(await reservasQueCuentan(f.admin, 'A', 'd', 'h'), null);
});

test('la primera importación no borra consumo previo real: lo hecho en Tentare sigue contando', async () => {
  const real = r('n1', 'c9', 's1', 'A', '2026-12-02T10:00:00+00:00');
  const historial = r('i1');
  assert.equal(await cuentan([real, historial], [lote('mig-1', [historial])]), 1);
});

test('cambiar de titular no renueva el corte del estudio', async () => {
  const despues = r('i2', 'c2', 's1', 'A', '2026-12-15T10:00:00+00:00');
  const lotes = [lote('mig-1', [r('x')]), lote('mig-2', [despues], { creado_en: '2026-12-20T09:00:00+00:00' })];
  assert.equal(await reservasQueCuentan(falso([despues], lotes, 2, { A: 'otro' }).admin, 'A', 'd', 'h'), 1);
});
