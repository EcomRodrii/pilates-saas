import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MAX_AVISOS_POR_PASADA, avisoMargenConfigurado, enHorarioDeAviso, tocaAvisoMargen, type TipoAvisoMargen,
} from './aviso-margen-gratis-reglas.ts';
import { avisarMargenGratis, type OpcionesAvisoMargen } from './aviso-margen-gratis.ts';
import type { EnvioAvisoMargen } from '../emails/aviso-margen-gratis-server.ts';
import { correoMargenGratis } from '../emails/tentare/margen-gratis.ts';

// ─── Reglas ──────────────────────────────────────────────────────────────────

test('apagado por defecto: solo `on` o una lista de estudios lo encienden', () => {
  for (const v of [undefined, '', 'off', 'true', '1', 'estudios:']) assert.equal(avisoMargenConfigurado(v), false, String(v));
  assert.equal(avisoMargenConfigurado(' on '), true);
  assert.equal(avisoMargenConfigurado('estudios:st-1,st-2'), true);
});

test('solo de 9:00 a 20:59 de Madrid, en invierno y en verano', () => {
  assert.equal(enHorarioDeAviso(new Date('2026-12-10T07:59:00Z')), false); // 8:59
  assert.equal(enHorarioDeAviso(new Date('2026-12-10T08:00:00Z')), true); // 9:00
  assert.equal(enHorarioDeAviso(new Date('2026-12-10T19:59:00Z')), true); // 20:59
  assert.equal(enHorarioDeAviso(new Date('2026-12-10T20:00:00Z')), false); // 21:00
  assert.equal(enHorarioDeAviso(new Date('2027-07-10T07:16:00Z')), true); // 9:16 en verano
  assert.equal(enHorarioDeAviso(new Date('2027-07-10T19:16:00Z')), false); // 21:16 en verano
});

test('primero al empezar; con 2 días o menos, solo el último; cada uno una vez', () => {
  const toca = (diasRestantes: number, enviados: TipoAvisoMargen[] = []) =>
    tocaAvisoMargen({ fase: 'MARGEN', diasRestantes, enviados: new Set(enviados) });
  assert.equal(toca(30), 'inicio');
  assert.equal(toca(7), 'inicio');
  assert.equal(toca(3), 'inicio');
  assert.equal(toca(3, ['inicio']), null);
  assert.equal(toca(2), 'ultimo');
  assert.equal(toca(2, ['inicio']), 'ultimo');
  assert.equal(toca(1, ['inicio']), 'ultimo');
  assert.equal(toca(1, ['ultimo']), null);
  assert.equal(toca(0), null);
});

test('fuera del margen no se escribe nunca', () => {
  for (const fase of ['DENTRO', 'CERCA', 'CERRADO', 'SIN_MEDIR'] as const) {
    assert.equal(tocaAvisoMargen({ fase, diasRestantes: 2, enviados: new Set() }), null, fase);
  }
});

// ─── El barrido ──────────────────────────────────────────────────────────────

type Fila = Record<string, unknown>;

/** Una base en memoria con lo que usan el barrido y la lectura del gate. Anota cada escritura y cada lectura. */
function base(tablas: Record<string, Fila[]>) {
  const escrituras: { tabla: string; op: string }[] = [];
  const lecturas: string[] = [];
  const consulta = (tabla: string, op: 'select' | 'delete') => {
    const filtros: ((f: Fila) => boolean)[] = [];
    let rango: [number, number] | null = null;
    const filas = () => {
      const r = (tablas[tabla] ?? []).filter(f => filtros.every(x => x(f)));
      return rango ? r.slice(rango[0], rango[1] + 1) : r;
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => { filtros.push(f => f[c] === v); return q; },
      in: (c: string, v: unknown[]) => { filtros.push(f => v.includes(f[c])); return q; },
      is: (c: string, v: unknown) => { filtros.push(f => (f[c] ?? null) === v); return q; },
      not: (c: string) => { filtros.push(f => (f[c] ?? null) !== null); return q; },
      order: () => q,
      range: (d: number, h: number) => { rango = [d, h]; return q; },
      maybeSingle: async () => ({ data: filas()[0] ?? null, error: null }),
      then: (resolver: (v: unknown) => void) => {
        if (op === 'delete') {
          const fuera = new Set(filas());
          tablas[tabla] = (tablas[tabla] ?? []).filter(f => !fuera.has(f));
          return resolver({ data: null, error: null });
        }
        return resolver({ data: filas(), error: null });
      },
    };
    return q;
  };
  const admin = {
    from: (tabla: string) => ({
      select: () => { lecturas.push(tabla); return consulta(tabla, 'select'); },
      insert: async (v: Fila) => {
        escrituras.push({ tabla, op: 'insert' });
        const repetida = (tablas[tabla] ?? []).some(f => ['owner_auth_user_id', 'cierra_el', 'tipo'].every(c => f[c] === v[c]));
        if (repetida) return { error: { code: '23505', message: 'duplicada' } };
        (tablas[tabla] ??= []).push({ ...v });
        return { error: null };
      },
      update: () => { escrituras.push({ tabla, op: 'update' }); return consulta(tabla, 'select'); },
      upsert: async () => { escrituras.push({ tabla, op: 'upsert' }); return { error: null }; },
      delete: () => { escrituras.push({ tabla, op: 'delete' }); return consulta(tabla, 'delete'); },
    }),
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: `${id}@example.com` } } }) } },
  } as unknown as SupabaseClient;
  return { admin, tablas, escrituras, lecturas };
}

const estudio = (id: string, o: Fila = {}): Fila => ({
  id, nombre: `Estudio ${id}`, email: `${id}@example.com`, owner_auth_user_id: `duena-${id}`, subscription_status: 'gratis',
  es_demo: false, supresion_pedida_en: null, suspendido_en: null, ...o,
});
const uso = (studio_id: string, o: Fila = {}): Fila => ({
  studio_id, alumnas_activas: 40, reservas_30_dias: 163, excedido_desde: '2026-12-01',
  medido_en: '2026-12-01T09:00:00Z', creado_en: '2026-11-01T00:00:00Z', ...o,
});

/** Margen de 7 días desde el 1-dic: cierra el 8. Con `ahora` el 1-dic quedan 7. */
const dia = (d: string) => new Date(`${d}T10:16:00Z`);

function pasada(b: ReturnType<typeof base>, o: Partial<OpcionesAvisoMargen> & { falla?: (p: EnvioAvisoMargen) => boolean } = {}) {
  const enviados: EnvioAvisoMargen[] = [];
  const resultado = avisarMargenGratis(b.admin, {
    entorno: { AVISO_MARGEN_GRATIS: 'on' }, panelSeCierra: true, ahora: dia('2026-12-01'),
    enviar: async p => {
      if (o.falla?.(p)) return { ok: false, error: 'rechazado' };
      enviados.push(p);
      return { ok: true };
    },
    ...o,
  });
  return resultado.then(r => ({ r, enviados }));
}

const unEstudio = (e: Fila = {}, u: Fila = {}) => base({ studios: [estudio('st-1', e)], uso_plan_gratis: [uso('st-1', u)] });

test('apagado, sin cierre real o fuera de horario: ni una lectura', async () => {
  for (const o of [{ entorno: {} }, { panelSeCierra: false }, { ahora: new Date('2026-12-01T23:16:00Z') }]) {
    const b = unEstudio();
    const { r, enviados } = await pasada(b, o);
    assert.ok('skipped' in r);
    assert.equal(enviados.length, 0);
    assert.equal(b.lecturas.length, 0);
    assert.equal(b.escrituras.length, 0);
  }
});

test('sin BILLING_ENFORCED el panel no se cierra, así que no se escribe a nadie', async () => {
  const b = unEstudio();
  const r = await avisarMargenGratis(b.admin, { entorno: { AVISO_MARGEN_GRATIS: 'on' }, ahora: dia('2026-12-01') });
  assert.ok('skipped' in r);
  assert.equal(b.lecturas.length, 0);
});

test('al empezar el margen sale el primero, una sola vez; con 2 días, el último, una sola vez', async () => {
  const b = unEstudio();
  const primera = await pasada(b);
  assert.deepEqual(primera.enviados, [{
    to: 'st-1@example.com', tipo: 'inicio', estudioNombre: 'Estudio st-1', cierraEl: '2026-12-08', diasRestantes: 7, variosEstudios: false,
  }]);
  assert.equal((await pasada(b)).enviados.length, 0);
  assert.equal((await pasada(b, { ahora: dia('2026-12-05') })).enviados.length, 0);
  const ultimo = await pasada(b, { ahora: dia('2026-12-06') });
  assert.deepEqual(ultimo.enviados.map(e => [e.tipo, e.diasRestantes]), [['ultimo', 2]]);
  assert.equal((await pasada(b, { ahora: dia('2026-12-07') })).enviados.length, 0);
  assert.equal(b.tablas.avisos_margen_gratis.length, 2);
});

test('quien se pasó antes de diciembre conserva sus 30 días: la fecha es la del gate', async () => {
  const b = unEstudio({}, { excedido_desde: '2026-11-14' });
  const { enviados } = await pasada(b);
  assert.deepEqual(enviados.map(e => [e.tipo, e.cierraEl, e.diasRestantes]), [['inicio', '2026-12-14', 13]]);
});

test('NO cambia quién se cierra ni cuándo: solo escribe su propia tabla', async () => {
  const b = unEstudio();
  await pasada(b);
  await pasada(b, { ahora: dia('2026-12-07'), falla: () => true });
  await pasada(b, { ahora: dia('2026-12-09') });
  assert.deepEqual([...new Set(b.escrituras.map(e => e.tabla))], ['avisos_margen_gratis']);
  assert.equal(b.tablas.studios[0].subscription_status, 'gratis');
  assert.equal(b.tablas.uso_plan_gratis[0].excedido_desde, '2026-12-01');
});

test('no se escribe a quien paga, está cerrado, es demo, pidió borrarse o está suspendido', async () => {
  for (const e of [
    { subscription_status: 'active' }, { subscription_status: 'incomplete' }, { subscription_status: 'gratis_cerrado' },
    { es_demo: true }, { supresion_pedida_en: '2026-11-30T00:00:00Z' }, { suspendido_en: '2026-11-30T00:00:00Z' },
  ]) {
    const { enviados } = await pasada(unEstudio(e));
    assert.equal(enviados.length, 0, JSON.stringify(e));
  }
});

test('acabado el margen o de vuelta bajo el límite, nada', async () => {
  assert.equal((await pasada(unEstudio(), { ahora: dia('2026-12-08') })).enviados.length, 0);
  assert.equal((await pasada(unEstudio({}, { reservas_30_dias: 150 }))).enviados.length, 0);
  assert.equal((await pasada(unEstudio({}, { excedido_desde: null }))).enviados.length, 0);
});

test('con el interruptor por estudios, solo los de la lista', async () => {
  const b = base({ studios: [estudio('st-1'), estudio('st-2')], uso_plan_gratis: [uso('st-1'), uso('st-2')] });
  const { enviados } = await pasada(b, { entorno: { AVISO_MARGEN_GRATIS: 'estudios:st-2' } });
  assert.deepEqual(enviados.map(e => e.to), ['st-2@example.com']);
});

test('dueña cuyo límite lo suman varios estudios: un solo correo por aviso, que lo dice', async () => {
  const mismaDuena = { owner_auth_user_id: 'duena-1' };
  const b = base({
    studios: [estudio('st-1', mismaDuena), estudio('st-2', mismaDuena)],
    uso_plan_gratis: [uso('st-1', { reservas_30_dias: 90 }), uso('st-2', { reservas_30_dias: 90 })],
  });
  const { enviados } = await pasada(b);
  assert.deepEqual(enviados.map(e => [e.tipo, e.variosEstudios, e.cierraEl]), [['inicio', true, '2026-12-08']]);
  assert.equal((await pasada(b)).enviados.length, 0);
  assert.deepEqual((await pasada(b, { ahora: dia('2026-12-06') })).enviados.map(e => [e.tipo, e.variosEstudios]), [['ultimo', true]]);
  assert.equal(b.tablas.avisos_margen_gratis.length, 2);
});

test('también con una cuenta vinculada que suma, aunque la dueña tenga un solo estudio', async () => {
  const b = base({
    studios: [estudio('st-nuevo'), estudio('st-viejo')],
    uso_plan_gratis: [uso('st-nuevo', { reservas_30_dias: 90 }), uso('st-viejo', { reservas_30_dias: 90, excedido_desde: null })],
    vinculos_cuentas_gratis: [{ studio_id: 'st-nuevo', vinculado_id: 'st-viejo', cuenta: true, descartado_en: null }],
  });
  const { enviados } = await pasada(b);
  assert.deepEqual(enviados.map(e => [e.to, e.variosEstudios]), [['st-nuevo@example.com', true]]);
});

test('el correo de varios estudios no afirma que uno solo se ha pasado', () => {
  for (const tipo of ['inicio', 'ultimo'] as const) {
    const p = { tipo, estudioNombre: 'Norte', cierraEl: '2026-12-08', diasRestantes: 2, urlPlan: 'https://x' };
    const uno = correoMargenGratis(p), varios = correoMargenGratis({ ...p, variosEstudios: true });
    assert.match(uno.html, tipo === 'inicio' ? /Norte ha pasado de 150/ : /Norte seguía por encima de 150/);
    assert.doesNotMatch(varios.html, /Norte ha pasado de 150|Norte seguía por encima/);
    assert.match(varios.html, /los demás estudios de tu negocio/);
    assert.match(varios.html, tipo === 'inicio' ? /cada estudio se reabre cuando tiene su plan/ : /estudios gratis que no se hayan pasado/);
  }
});

test('si el envío falla se suelta la reclamación, sigue con las demás y se reintenta', async () => {
  const b = base({ studios: [estudio('st-1'), estudio('st-2')], uso_plan_gratis: [uso('st-1'), uso('st-2')] });
  const primera = await pasada(b, { falla: p => p.to === 'st-1@example.com' });
  assert.deepEqual(primera.enviados.map(e => e.to), ['st-2@example.com']);
  assert.deepEqual(primera.r, { candidatos: 2, enviados: 1, fallidos: 1, sinCorreo: 0 });
  assert.deepEqual((await pasada(b)).enviados.map(e => e.to), ['st-1@example.com']);
});

test('una fila ya reclamada por otra pasada no se manda otra vez', async () => {
  const b = unEstudio();
  // La reclamación aparece entre la lectura de lo enviado y el insert.
  const admin = b.admin as unknown as { from: (t: string) => { insert: (v: Fila) => Promise<unknown> } };
  const from = admin.from.bind(admin);
  admin.from = t => {
    const api = from(t);
    if (t !== 'avisos_margen_gratis') return api;
    return { ...api, insert: async () => ({ error: { code: '23505', message: 'duplicada' } }) };
  };
  assert.equal((await pasada(b)).enviados.length, 0);
});

test('como mucho 5 intentos por pasada, empezando por quien antes se cierra', async () => {
  const ids = Array.from({ length: 8 }, (_, i) => `st-${i + 1}`);
  const b = base({
    studios: ids.map(id => estudio(id)),
    // El último de la lista es el que antes se cierra.
    uso_plan_gratis: ids.map(id => uso(id, id === 'st-8' ? { excedido_desde: '2026-11-03' } : {})),
  });
  const { enviados } = await pasada(b);
  assert.equal(enviados.length, MAX_AVISOS_POR_PASADA);
  assert.equal(enviados[0].to, 'st-8@example.com');
  assert.equal((await pasada(b)).enviados.length, 3);
});

// ─── Contratos ───────────────────────────────────────────────────────────────

const raiz = join(import.meta.dirname, '../..');
const leer = (ruta: string) => readFileSync(join(raiz, ruta), 'utf8');

test('la tabla es solo del servidor, lleva el segundo paso y su clave impide el doble envío', () => {
  const sql = leer('supabase/migrations/20261130191238_avisos_margen_plan_gratis.sql');
  assert.match(sql, /primary key \(owner_auth_user_id, cierra_el, tipo\)/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.avisos_margen_gratis from public, anon, authenticated/);
  assert.match(sql, /grant select, insert, delete on public\.avisos_margen_gratis to service_role/);
  assert.match(sql, /create policy exige_doble_factor on public\.avisos_margen_gratis as restrictive/);
});

test('cuelga del cron horario que ya existe, en su propio try', () => {
  const ruta = leer('app/api/cron/notif-trial/route.ts');
  assert.match(ruta, /try \{\s*avisoMargenGratis = await avisarMargenGratis\(requireSupabaseAdmin\(\)\);\s*\} catch/);
});

test('el barrido no mide ni cierra: no usa nada de lo que escribe el plan', () => {
  const codigo = leer('lib/billing/aviso-margen-gratis.ts');
  assert.doesNotMatch(codigo, /refrescarUsoGratis|cerrarPlanGratis|convertirAGratisSiToca|reabrirPlanGratis|\.update\(|\.upsert\(/);
});
