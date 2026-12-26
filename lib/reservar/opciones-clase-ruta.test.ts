import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// P06 · Fase A: contrato de POST /api/public/opciones-clase, leyendo el fuente.
// Es SOLO LECTURA (no crea ni cobra nada), pero decide qué se le ofrece pagar, así
// que mira lo mismo que el cobro y en el mismo orden.

const raiz = join(import.meta.dirname, '..', '..');
const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const f = sinComentarios(readFileSync(join(raiz, 'app/api/public/opciones-clase/route.ts'), 'utf8'));
const pos = (s: string) => {
  const i = f.indexOf(s);
  assert.ok(i >= 0, `falta «${s}»`);
  return i;
};

test('límite por IP primero, luego la sesión (con su segundo paso) y el cliente de ESE estudio, luego su límite', () => {
  assert.ok(pos("enforceRateLimit(req, 'opciones-clase'") < pos('usuarioSupabaseConPaso(req)'));
  assert.ok(pos('usuarioSupabaseConPaso(req)') < pos("r.paso === 'doble_factor'"));
  assert.ok(pos("r.paso === 'doble_factor'") < pos('socioAutenticado(r.usuario.userId, studioId)'));
  assert.ok(pos('socioAutenticado(r.usuario.userId, studioId)') < pos('`opciones-clase-socia:${socioId}`'));
  assert.ok(pos('`opciones-clase-socia:${socioId}`') < pos('paginaCerradaParaPeticion(req, studioId)'));
  assert.doesNotMatch(f, /body\.socioId/, 'el cliente sale del token, nunca del cuerpo');
});

test('lo que el cobro mira, aquí también: modo de Stripe, suscripción del estudio, preguntas, ventana y plaza', () => {
  for (const s of ['comprobarModoStripe()', 'bloqueoCobroAClienta(studioId)', "bloqueoPorPreguntasAlta(studioId, socioId, 'comprar')",
    'comprobarVentanaReserva(admin', 'comprobarPlazaAntesDeCobrar(admin', 'opcionesDeClase(']) pos(s);
  // Un pago suyo ya cobrado de esta clase se confirma; no se le ofrece pagar otra vez.
  assert.ok(pos(".eq('estado', 'PAGADO')") < pos('comprobarPlazaAntesDeCobrar(admin'));
});

test('sin plaza, ninguna opción; sin pagos online, solo la prueba gratis', () => {
  assert.match(f, /const vendibles = plaza\.ok \? \(pagosOnline \? aTiempo\.filter\(.*\) : \[\]\) : paraLaEspera;/);
  // Con una cuota mensual viva no se ofrece ninguna cuota (el cobro rechazaría la misma y cualquier otra).
  assert.match(f, /conMensualViva = planes\.some\(\(p\) => p\.tipo === 'MENSUAL' && cuotasVivas\.has\(p\.id\)\)/);
  assert.match(f, /!\(o\.tipo === 'cuota' && \(conMensualViva \|\| debeCuota\)\)/);
  assert.match(f, /opciones: plaza\.ok \? \[\.\.\.opcionPrueba, \.\.\.vendibles\.map\(conSuPlaza\)\] : \[\]/);
  assert.match(f, /: conSuMatricula\(o\)\);/);
  // La prueba de pago, además, solo si no caduca antes de la clase (I-040).
  assert.match(f, /\(prueba\.gratis \|\| \(pagosOnline && llega\(prueba\.planId\)\)\)/);
});

test('llena con lista de espera: solo bonos pagables, solo con pagos online y sin precio especial (nunca la clase)', () => {
  assert.match(f, /!plaza\.ok && plaza\.codigo === 'llena-con-espera' && pagosOnline && !precioEspecial/);
  assert.match(f, /aTiempo\.filter\(\(o\) => o\.tipo === 'bono' && !o\.noPagable\)/);
  // La matrícula se PREVÉ (solo lectura): ni se reserva la plaza de la promoción.
  assert.doesNotMatch(f, /reservarMatricula|reservar_matricula/);
});

test('P07: la prueba sale del mismo dueño que el cobro y solo si cubre el tipo', () => {
  assert.ok(pos('pruebaParaSocia(admin, studioId, socioId)') > pos('comprobarPlazaAntesDeCobrar(admin'));
  pos('pruebaCubreTipo(prueba, tipoClaseId)');
});

test('solo lectura: ni Stripe, ni escrituras', () => {
  assert.doesNotMatch(f, /new Stripe\(|stripe\./);
  assert.doesNotMatch(f, /\.(insert|update|upsert|delete)\(/);
  assert.doesNotMatch(f, /\.rpc\(/);
});

test('P07 · GET /api/public/prueba: límite, sesión con su segundo paso, el cliente del token, y solo lectura', () => {
  const g = sinComentarios(readFileSync(join(raiz, 'app/api/public/prueba/route.ts'), 'utf8'));
  const p = (x: string) => {
    const i = g.indexOf(x);
    assert.ok(i >= 0, `falta «${x}»`);
    return i;
  };
  assert.ok(p("enforceRateLimit(req, 'prueba-app'") < p('usuarioSupabaseConPaso(req)'));
  assert.ok(p("r.paso === 'doble_factor'") < p('socioAutenticado(r.usuario.userId, studioId)'));
  assert.ok(p('socioAutenticado(r.usuario.userId, studioId)') < p('pruebaParaSocia(admin, studioId, socioId)'));
  assert.doesNotMatch(g, /\.(insert|update|upsert|delete|rpc)\(/);
  assert.match(g, /catch \{\s*return json\(\{ disponible: false \}\)/, 'fail-closed');
});
