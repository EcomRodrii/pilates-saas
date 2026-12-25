import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { capacidadesDe } from './actor-reglas.ts';

// La cerradura del dinero en Tentare Manager.
//
// `/api/gestion/negocio` devuelve importes y nombres con service-role: no hay RLS debajo, así que lo único que separa
// a la gerencia, a recepción o a una instructora del dinero son las líneas de la propia ruta, y lo único que separa a
// un estudio de otro, el `studio_id` de cada consulta. Si alguien quita una de esas líneas, esto se pone rojo.

const leer = (rel: string) => readFileSync(join(import.meta.dirname, '..', '..', rel), 'utf8');
const RUTA = leer('app/api/gestion/negocio/route.ts');
const LECTURAS = leer('lib/gestion/negocio-servidor.ts');

test('solo la propietaria tiene la capacidad que abre la ruta', () => {
  assert.equal(capacidadesDe('PROPIETARIO').negocio, true);
  for (const rol of ['MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const) assert.equal(capacidadesDe(rol).negocio, false, rol);
});

test('la ruta pide sesión y rol, y corta, antes de leer nada', () => {
  const pasos = [
    'await verificarSesionStaff(req)', "if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })",
    "if (!capacidadesDe(sesion.rol).negocio) return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 })",
    'await enforceRateLimit(', 'const bloqueo = await bloqueoPanelCerrado(sesion.studioId);\n    if (bloqueo) return bloqueo;', 'await LEER[body.que](sesion.studioId)',
  ].map((t) => ({ t, en: RUTA.indexOf(t) }));
  for (const { t, en } of pasos) assert.ok(en > 0, `falta en la ruta: ${t}`);
  assert.deepEqual(pasos.map((p) => p.en), pasos.map((p) => p.en).toSorted((a, b) => a - b), 'el orden ha cambiado');
  assert.equal(RUTA.match(/await LEER\[/g)!.length, 1, 'otra lectura fuera de la guardia');
  assert.deepEqual([...RUTA.matchAll(/export async function (\w+)/g)].map((m) => m[1]), ['POST']);
});

test('la sede sale de la sesión, nunca de lo que mande el navegador, y nada se queda en caché', () => {
  assert.deepEqual([...new Set([...RUTA.matchAll(/body\??\.(\w+)/g)].map((m) => m[1]))], ['que']);
  assert.ok(RUTA.includes("'Cache-Control': 'no-store'"));
});

test('cada consulta va acotada a su estudio', () => {
  const consultas = LECTURAS.split(/\.from\('/).slice(1);
  assert.equal(consultas.length, 3);
  for (const c of consultas) assert.match(c.slice(0, 260), /\.eq\('studio_id', studioId\)/, `sin acotar: ${c.slice(0, 40)}`);
  for (const [, llamada] of LECTURAS.matchAll(/agendaDelEstudio\(\{([^}]*)\}\)/g)) assert.match(llamada, /\bstudioId\b/);
  assert.ok(!/\.(insert|update|upsert|delete|rpc)\(/.test(LECTURAS), 'esta ruta solo lee');
});
