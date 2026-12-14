import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ESTADOS_APRENDIZAJE, TIPOS_DEL_NAVEGADOR, TIPOS_EVENTO, estadoDeEvento, estadoResultante, leerEventoDelNavegador } from './eventos.ts';

const sql = readdirSync('supabase/migrations').filter(f => f.endsWith('_activacion_adopcion.sql')).map(f => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n');
const lista = (re: RegExp) => [...(sql.match(re)?.[1].matchAll(/'([a-z_]+)'/g) ?? [])].map(m => m[1]);

test('las listas de TypeScript son las del CHECK de la migración', () => {
  assert.deepEqual(lista(/tipo text not null check \(tipo in \(([\s\S]*?)\)\)/), [...TIPOS_EVENTO]);
  assert.deepEqual(lista(/estado text not null check \(estado in \(([^)]*)\)/), [...ESTADOS_APRENDIZAJE]);
});

test('la migración deja las tablas cerradas al cliente y con la política del segundo paso', () => {
  for (const t of ['activacion_eventos', 'activacion_aprendizaje']) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`));
    assert.match(sql, new RegExp(`create policy exige_doble_factor on public\\.${t} as restrictive`));
  }
  assert.match(sql, /revoke all on public\.activacion_eventos, public\.activacion_aprendizaje from public, anon, authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*to (anon|authenticated)/);
});

test('el navegador solo apunta lo que únicamente él ve', () => {
  for (const t of ['uso', 'configuracion', 'recomendacion_usada']) {
    assert.equal(leerEventoDelNavegador({ tipo: t, clave: 'x' }), null, t);
  }
  for (const t of TIPOS_DEL_NAVEGADOR) assert.ok(leerEventoDelNavegador({ tipo: t, clave: 'lista-espera' }), t);
});

test('claves: formato cerrado, sin texto libre', () => {
  for (const c of ['', 'A', '-x', 'a b', 'a'.repeat(61), '../x', 'correo@x.es', 5, null]) {
    assert.equal(leerEventoDelNavegador({ tipo: 'visita', clave: c }), null, String(c));
  }
  assert.ok(leerEventoDelNavegador({ tipo: 'visita', clave: 'calendario.clase-recurrente' }));
});

test('aplazar: de serie 7 días, entre 1 y 30', () => {
  const ev = (dias?: unknown) => leerEventoDelNavegador({ tipo: 'recomendacion_aplazada', clave: 'x', dias });
  assert.equal(ev()?.dias, 7);
  assert.equal(ev(0)?.dias, 1);
  assert.equal(ev(400)?.dias, 30);
  assert.equal(ev('3')?.dias, 7);
  assert.equal(leerEventoDelNavegador({ tipo: 'visita', clave: 'x', dias: 9 })?.dias, undefined);
});

test('aprendizaje: hecha es final y vista no deshace un descarte', () => {
  assert.equal(estadoDeEvento('visita'), null);
  assert.equal(estadoDeEvento('ayuda_vista'), 'vista');
  assert.equal(estadoResultante('hecha', 'descartada'), 'hecha');
  assert.equal(estadoResultante('descartada', 'vista'), 'descartada');
  assert.equal(estadoResultante('vista', 'cerrada'), 'cerrada');
  assert.equal(estadoResultante(null, 'vista'), 'vista');
});

test('la migración de adopción: función solo para service_role y ventana acotada', () => {
  const f = readdirSync('supabase/migrations').find(x => x.endsWith('_adopcion_resumen.sql'))!;
  const m = readFileSync(`supabase/migrations/${f}`, 'utf8');
  assert.match(m, /revoke execute on function public\.adopcion_eventos\(integer\) from authenticated/);
  assert.match(m, /grant execute on function public\.adopcion_eventos\(integer\) to service_role/);
  assert.match(m, /least\(coalesce\(p_dias, 30\), 365\)/);
  assert.doesNotMatch(m, /usuario_id\s*(,|as)/, 'nunca devuelve una persona');
});
