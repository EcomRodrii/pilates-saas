import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Donde el estudio aprueba cada reserva a mano, nadie sube solo de la lista de espera. `promocionar_siguiente_espera` DA la
// plaza sin preguntar, así que solo la puede llamar quien ya tiene el sí del estudio: «Ofrecer plaza». Lo automático va por
// `promocionar_espera_automatica`, que mira el ajuste. Lo que hace contra Postgres está en
// `supabase/tests/aprobar-a-mano-lista-de-espera.test.ts`; aquí, que no aparezca otra vía que se lo salte.

const RAIZ = join(import.meta.dirname, '..', '..');
const DIR = join(RAIZ, 'supabase', 'migrations');
const MIGRACION = '20261230093000_aprobar_a_mano_tambien_la_lista_de_espera.sql';
const DIRECTA = /(?:from|perform|select)\s+(?:public\.)?promocionar_siguiente_espera\s*\(/gi;

test('en la base, después de esta migración solo la llama `promocionar_espera_automatica`', () => {
  const sql = readFileSync(join(DIR, MIGRACION), 'utf8');
  const funcion = sql.slice(sql.indexOf('create or replace function'), sql.indexOf('$function$;'));
  assert.equal(funcion.match(DIRECTA)?.length, 1);
  assert.match(funcion, /coalesce\(tc\.requiere_aprobacion, st\.requiere_aprobacion, false\)/, 'manda la actividad y, si no, el estudio');
  for (const f of ['cancelar_reserva_plaza', 'expirar_oferta_lista_espera', 'promocionar_espera_de_sesion', 'revertir_compra_de_clase']) {
    assert.match(sql.slice(sql.indexOf('do $mig$')), new RegExp(`'public\\.${f}\\(`), f);
  }
  // Quien vuelva a crear una de esas cuatro tiene que llamar a la automática, no a la directa.
  for (const n of readdirSync(DIR).filter((x) => x.endsWith('.sql') && x > MIGRACION)) {
    assert.equal(readFileSync(join(DIR, n), 'utf8').match(DIRECTA), null, `${n}: usa promocionar_espera_automatica`);
  }
});

test('en el servidor, la única llamada directa es «Ofrecer plaza»', () => {
  const ts = readFileSync(join(RAIZ, 'lib', 'db', 'supabase-data-admin.ts'), 'utf8');
  const llamadas = [...ts.matchAll(/rpc\('promocionar_siguiente_espera'/g)];
  assert.equal(llamadas.length, 1);
  const funcion = ts.lastIndexOf('export async function ', llamadas[0].index);
  assert.match(ts.slice(funcion, funcion + 60), /^export async function ofrecerPlazaLibre\(/);
  // Y en ningún otro fichero del servidor.
  for (const carpeta of ['lib', 'app']) {
    for (const f of readdirSync(join(RAIZ, carpeta), { recursive: true, encoding: 'utf8' })) {
      if (!/\.tsx?$/.test(f) || /\.test\.ts$/.test(f) || join(carpeta, f) === join('lib', 'db', 'supabase-data-admin.ts')) continue;
      assert.doesNotMatch(readFileSync(join(RAIZ, carpeta, f), 'utf8'), /rpc\(\s*['"`]promocionar_siguiente_espera['"`]/, join(carpeta, f));
    }
  }
});

test('una plaza ofrecida no se da a nadie más: ni al ofrecer otra vez ni al aprobar una pendiente, y se explica', () => {
  const sql = readFileSync(join(DIR, '20261230093200_una_plaza_ofrecida_no_esta_libre.sql'), 'utf8');
  for (const f of ['promocionar_siguiente_espera', 'resolver_reserva_pendiente']) {
    assert.match(sql, new RegExp(`\\('public\\.${f}\\([a-z,]+\\)',\\s*\\$a\\$`), f);
  }
  assert.equal(sql.match(/r\.estado = 'LISTA_ESPERA' and r\.oferta_expira_en > now\(\)/g)?.length, 2, 'solo las ofertas vivas');
  assert.match(sql, /raise exception 'PLAZA_OFRECIDA'/);
  // El código no llega crudo a quien aprueba.
  const ts = readFileSync(join(RAIZ, 'lib', 'db', 'supabase-data-admin.ts'), 'utf8');
  assert.match(ts, /esCodigoReserva\(error\.message, 'PLAZA_OFRECIDA'\)\) \{\s+return \{ error: '[^']+sigue pendiente/);
  // Quien las vuelva a crear tiene que seguir contando las ofertas vivas.
  for (const n of readdirSync(DIR).filter((x) => x.endsWith('.sql') && x > '20261230093200')) {
    const despues = readFileSync(join(DIR, n), 'utf8');
    if (/create or replace function public\.(promocionar_siguiente_espera|resolver_reserva_pendiente)\b/i.test(despues)) {
      assert.match(despues, /oferta_expira_en > now\(\)/, `${n}: una plaza ofrecida no está libre`);
    }
  }
});

test('si a quien pagó se le pasa el plazo o nadie la aprueba, el estudio se entera; nada se devuelve ni se cobra solo', () => {
  const ts = readFileSync(join(RAIZ, 'lib', 'db', 'supabase-data-admin.ts'), 'utf8');
  const cuerpo = (nombre: string) => { const i = ts.indexOf(`async function ${nombre}(`); assert.ok(i > 0, nombre); return ts.slice(i, ts.indexOf('\n}\n', i)); };
  const vencen: [string, string][] = [
    ['expirarReservaPendiente', 'sin-aprobar'], ['resolverReservaPendiente', 'sin-aprobar'], ['expirarOfertaListaEspera', 'oferta-caducada'],
  ];
  for (const [funcion, situacion] of vencen) {
    const c = cuerpo(funcion);
    assert.equal(c.match(new RegExp(`await avisarEstudioDePagoVencido\\([\\s\\S]*?'${situacion}'\\)`, 'g'))?.length, 1, funcion);
  }
  // Solo si la base la ha cancelado de verdad: quien la aceptó justo antes no ha perdido nada.
  const oferta = cuerpo('expirarOfertaListaEspera');
  const guarda = oferta.indexOf('if (!row?.cancelada) return true;');
  assert.ok(guarda > 0 && guarda < oferta.indexOf('emitirReservaCancelada(') && guarda < oferta.indexOf('avisarEstudioDePagoVencido('));
  const lectura = readFileSync(join(RAIZ, 'lib', 'lista-espera', 'pago-de-la-reserva.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const c of [...vencen.map(([f]) => cuerpo(f)), cuerpo('avisarEstudioDePagoSinPlaza'), cuerpo('avisarEstudioDePagoVencido'), lectura]) {
    assert.doesNotMatch(c, /refunds|paymentIntents|charges|checkout|(insert|update|upsert|delete)\(/);
  }
});
