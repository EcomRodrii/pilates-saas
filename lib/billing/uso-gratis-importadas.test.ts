import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reservasQueCuentan } from './uso-gratis-servidor.ts';

type Reserva = { id: string; studio_id: string; sesion_id: string; socio_id: string; sesiones: { inicio: string } };
type Lote = { id: string; studio_id: string; creado_en: string; deshecho: boolean; origen: [string, string, string][] };

// Un cliente de mentira: filtra por estudio, pagina por id y, como PostgREST, corta en `tope` filas.
function falso(reservas: Reserva[], lotes: Lote[], tope = 2) {
  const consultas: string[] = [];
  const admin = {
    from(tabla: string) {
      let studio = ''; let despues = ''; let cabecera = false; let soloVivos = false;
      const q = {
        select(_c: string, o?: { head?: boolean }) { cabecera = !!o?.head; return q; },
        eq(_c: string, v: string) { studio = v; return q; },
        is() { soloVivos = true; return q; },
        gt(_c: string, v: string) { despues = v; return q; },
        not() { return q; }, gte() { return q; }, lte() { return q; }, order() { return q; }, limit() { return q; },
        then(ok: (r: unknown) => unknown) {
          consultas.push(`${tabla}${cabecera ? ':recuento' : ''}`);
          const filas = tabla === 'reservas'
            ? reservas.filter(r => r.studio_id === studio)
            : lotes.filter(l => l.studio_id === studio && !(soloVivos && l.deshecho));
          if (cabecera) return ok({ count: filas.length, error: null });
          return ok({ data: filas.filter(f => f.id > despues).sort((a, b) => a.id.localeCompare(b.id)).slice(0, tope), error: null });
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
