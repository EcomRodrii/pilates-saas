import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { PlanTarifa, Suscripcion } from '../types.ts';
import { bonoConsumible } from '../bono-logic.ts';
import { comoDecisionPropia, conReintentoPorInterbloqueo, consumoYaDecidido, efectosTrasConsumo, esInterbloqueo } from './consumo-bono-reserva.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Las confirmaciones tardías (aprobar una pendiente, aceptar una plaza ofrecida,
// subir de la lista de espera) descuentan el bono en la MISMA transacción y bajo
// el MISMO candado por socia que la confirmación, como `reservar_plaza`
// (migración 20260930084105). Y la base de datos elige el bono igual que TS.
//
// Estructural sobre el ÚLTIMO cuerpo de cada función en las migraciones; el
// ensayo en vivo (bloque que termina en RAISE, nada persiste) va en el PR.
// ─────────────────────────────────────────────────────────────────────────────

const RAIZ = join(import.meta.dirname, '..', '..');
const DIR = join(RAIZ, 'supabase/migrations');
const MIGRACIONES = readdirSync(DIR).filter(n => n.endsWith('.sql')).sort();

/** El último cuerpo declarado (entre sus etiquetas de dólar) de una función. */
function cuerpoVigente(fn: string): string {
  let ultimo: string | null = null;
  for (const nombre of MIGRACIONES) {
    const sql = readFileSync(join(DIR, nombre), 'utf8');
    const re = new RegExp(String.raw`create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?${fn}\s*\(`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(sql)) !== null) {
      const resto = sql.slice(m.index);
      const abre = /\$(function|body)?\$/.exec(resto);
      if (!abre) continue;
      const etiqueta = abre[0];
      const cierra = resto.indexOf(etiqueta, abre.index + etiqueta.length);
      if (cierra === -1) continue;
      ultimo = resto.slice(abre.index + etiqueta.length, cierra);
    }
  }
  assert.notEqual(ultimo, null, `No se encontró ninguna definición de ${fn}`);
  return ultimo!;
}

const CANDADO = /pg_advisory_xact_lock\(hashtext\(p_studio_id \|\| ':' \|\| (v_socio_id|p_socio_id|v_cand\.socio_id)\)\)/;
const DESCUENTO = /begin\s+perform public\.consumir_bono_interno\(\s*[\w.]+,\s*public\.elegir_bono_consumible\([^)]*\),\s*p_studio_id\);\s+exception when raise_exception then\s+null;\s+end;/;

for (const fn of ['resolver_reserva_pendiente', 'aceptar_oferta_lista_espera', 'promocionar_siguiente_espera']) {
  test(`⚠️ ${fn}: candado del cliente y descuento en la misma transacción`, () => {
    const cuerpo = cuerpoVigente(fn);
    const candado = CANDADO.exec(cuerpo);
    assert.ok(candado, `${fn}: sin el candado por cliente de reservar_plaza`);
    const descuento = DESCUENTO.exec(cuerpo);
    assert.ok(descuento, `${fn}: sin el descuento dentro de su bloque defensivo`);
    // El descuento, DESPUÉS de confirmar.
    const confirma = cuerpo.search(/set estado\s*=\s*('CONFIRMADA'|v_estado)/);
    assert.ok(confirma > -1 && confirma < descuento.index, `${fn}: el descuento va después de confirmar`);
    if (fn === 'promocionar_siguiente_espera') {
      // Aquí la sesión ya está bloqueada cuando se sabe a quién le toca: el
      // candado de la candidata va ANTES de sus comprobaciones.
      assert.ok(candado.index < cuerpo.indexOf('socio_tiene_conflicto_horario'), 'el candado antes de mirar su solape');
    } else {
      // Como reservar_plaza: el candado de la socia antes que cualquier fila.
      assert.ok(candado.index < cuerpo.search(/for update/i), `${fn}: el candado antes del primer FOR UPDATE`);
    }
  });
}

test('⚠️ elegir_bono_consumible: la misma elección que `elegirBono` (TS)', () => {
  const cuerpo = cuerpoVigente('elegir_bono_consumible');
  assert.match(cuerpo, /p_tipo_clase_id is not null and exists/, 'la mensual gana, y solo ante una clase concreta');
  assert.match(cuerpo, /p\.tipo = 'MENSUAL'/);
  assert.match(cuerpo, /s\.sesiones_restantes > 0/, 'un bono agotado no es candidato');
  assert.match(cuerpo, /p\.tipo in \('BONO', 'PUNTUAL'\)/);
  // Cubre la clase y sigue vigente: desde los bonos combinados (migr 20261228120000) lo dice `bono_paga_clase`.
  assert.match(cuerpo, /bono_paga_clase\(s\.bolsas, p\.id, s\.fecha_fin, p_tipo_clase_id, p_hoy, p_dia_clase\)/);
  const paga = cuerpoVigente('bono_paga_clase');
  assert.match(paga, /plan_cubre_tipo_clase\(p_plan_id, p_tipo_clase_id\)/);
  assert.match(paga, /p_fecha_fin is null or p_fecha_fin >= p_hoy/, 'vigente');
  // El orden de `elegirBono` (TS): primero el bono ACOTADO a tipos de clase (decisión de producto del 2-oct-2026,
  // migr 20261002134242), luego el que caduca antes, luego el id. El id en orden binario (como el de JS): sin
  // `collate "C"`, en_US pondría «sus-a1» antes que «sus-B1».
  assert.match(cuerpo, /order by case when s\.bolsas is not null or exists \([\s\S]*?plan_tipos_clase[\s\S]*?\) then 0 else 1 end,\s*coalesce\(s\.fecha_fin, '9999-12-31'::date\),\s*s\.id collate "C"/);
});

test('la migración no borra ni cambia la firma de nada, y cierra los permisos', () => {
  const nombre = MIGRACIONES.find(n => n.endsWith('_confirmacion_tardia_descuenta_en_la_transaccion.sql'));
  assert.ok(nombre);
  const sql = readFileSync(join(DIR, nombre), 'utf8');
  assert.doesNotMatch(sql, /drop\s+function/i);
  for (const firma of [
    'elegir_bono_consumible(text, text, text, date)', 'resolver_reserva_pendiente(text, text, boolean)',
    'aceptar_oferta_lista_espera(text, text, text)', 'promocionar_siguiente_espera(text, text, integer)',
  ]) {
    const f = firma.replace(/[()]/g, m => `\\${m}`);
    assert.match(sql, new RegExp(`revoke all on function public\\.${f} from public, anon;`), firma);
    assert.match(sql, new RegExp(`revoke all on function public\\.${f} from authenticated;`), firma);
    assert.match(sql, new RegExp(`grant execute on function public\\.${f} to service_role, postgres;`), firma);
  }
  assert.match(sql, /returns table\(estado text, posicion_espera integer\)/);
  assert.match(sql, /returns table\(estado text\)/);
  assert.match(sql, /returns table\(promovida_socio_id text, oferta_socio_id text, oferta_expira_en timestamp with time zone\)/);
});

test('TS usa la decisión de la confirmación, y repite ante un interbloqueo', () => {
  const ts = readFileSync(join(RAIZ, 'lib/db/supabase-data-admin.ts'), 'utf8');
  // Los dos dueños leen primero lo que decidió la confirmación.
  const plaza = ts.slice(ts.indexOf('async function trasPlazaConfirmada('), ts.indexOf('async function trasPromocionDeEspera('));
  const promocion = ts.slice(ts.indexOf('async function trasPromocionDeEspera('), ts.indexOf('export async function completarConfirmacionTrasReintento('));
  for (const [nombre, cuerpo] of [['trasPlazaConfirmada', plaza], ['trasPromocionDeEspera', promocion]] as const) {
    const lee = cuerpo.indexOf('decisionDeLaConfirmacion(');
    assert.ok(lee > -1 && lee < cuerpo.indexOf('consumirBonoServidor('), `${nombre}: lee la decisión antes de decidir`);
    assert.match(cuerpo, /segunLaConfirmacion\(d, await consumirBonoServidor\(/, `${nombre}: sin poder leer, sus avisos siguen`);
  }
  assert.match(plaza, /const d = p\.reintento \? null : await decisionDeLaConfirmacion/, 'un reintento, siempre por la regla de siempre');
  assert.match(ts, /function segunLaConfirmacion\([^)]*\): ConsumoBono \{\s+return d\?\.tipo === 'desconocida' \? comoDecisionPropia\(consumo\) : consumo;/);
  // Y la lectura se repite una vez antes de darla por desconocida.
  assert.match(ts, /if \(lectura\.error\) lectura = await leer\(\);\s+if \(lectura\.error\) return \{ tipo: 'desconocida' \};/);
  for (const rpc of ['promocionar_siguiente_espera', 'expirar_oferta_lista_espera', 'cancelar_reserva_plaza', 'aceptar_oferta_lista_espera']) {
    assert.match(ts, new RegExp(`conReintentoPorInterbloqueo\\(\\(\\) => admin\\.rpc\\('${rpc}'`), rpc);
  }
});

// ── Las funciones puras ──────────────────────────────────────────────────────

test('consumoYaDecidido: la decisión escrita en la reserva, como decisión NUEVA', () => {
  assert.equal(consumoYaDecidido(null, null), null);
  assert.equal(consumoYaDecidido({ bono_decidido_en: null, bono_suscripcion_id: null }, null), null);
  const pagada = consumoYaDecidido({ bono_decidido_en: '2026-09-30T10:00:00Z', bono_suscripcion_id: 'sus-1' }, 0);
  assert.deepEqual(pagada, { resultado: 'CONSUMIDA', saldo: 0, suscripcionId: 'sus-1', via: 'reserva' });
  const sinBono = consumoYaDecidido({ bono_decidido_en: '2026-09-30T10:00:00Z', bono_suscripcion_id: null }, 3);
  assert.deepEqual(sinBono, { resultado: 'SIN_BONO', saldo: null, suscripcionId: null, via: 'reserva' });
  // Y con ella siguen los avisos: no es «otra llamada ya lo hizo».
  assert.equal(efectosTrasConsumo('CONFIRMADA', pagada!, false), true);
  assert.equal(efectosTrasConsumo('CONFIRMADA', sinBono!, false), true);
});

test('comoDecisionPropia: un YA_* de la propia confirmación es su decisión; lo demás, tal cual', () => {
  const ya = { resultado: 'YA_CONSUMIDA' as const, saldo: 2, suscripcionId: 'sus-1', via: 'reserva' as const };
  assert.equal(comoDecisionPropia(ya).resultado, 'CONSUMIDA');
  assert.equal(comoDecisionPropia({ ...ya, resultado: 'YA_DECIDIDA', suscripcionId: null }).resultado, 'SIN_BONO');
  assert.equal(efectosTrasConsumo('CONFIRMADA', comoDecisionPropia(ya), false), true);
  for (const r of ['CONSUMIDA', 'SIN_BONO', 'SIN_SALDO', 'NO_OCUPA_PLAZA', 'FALLO'] as const) {
    assert.equal(comoDecisionPropia({ ...ya, resultado: r }).resultado, r);
  }
});

test('interbloqueo: se repite UNA vez, y solo por 40P01', async () => {
  assert.equal(esInterbloqueo({ code: '40P01' }), true);
  assert.equal(esInterbloqueo({ code: 'P0001' }), false);
  assert.equal(esInterbloqueo(null), false);
  let n = 0;
  const siempre = await conReintentoPorInterbloqueo(async () => { n++; return { error: { code: '40P01' } }; });
  assert.equal(n, 2);
  assert.equal(siempre.error?.code, '40P01');
  n = 0;
  const segunda = await conReintentoPorInterbloqueo(async () => { n++; return { error: n === 1 ? { code: '40P01' } : null, data: n }; });
  assert.equal(n, 2);
  assert.equal(segunda.error, null);
  n = 0;
  await conReintentoPorInterbloqueo(async () => { n++; return { error: { code: '23505' } }; });
  assert.equal(n, 1, 'otros errores no se repiten');
});

test('TS ordena los ids en binario (el `collate "C"` de la base de datos): «sus-B1» antes que «sus-a1»', () => {
  const sus = (id: string): Suscripcion => ({
    id, studioId: 'e1', socioId: 'a', planId: 'p1', estado: 'ACTIVA',
    fechaInicio: '2026-01-01', fechaFin: '2026-12-31', sesionesRestantes: 2, stripeSubscriptionId: null,
  });
  const plan: PlanTarifa = { id: 'p1', studioId: 'e1', tipo: 'BONO', nombre: 'Bono', descripcion: null, precio: 50, sesiones: 5, validezDias: null, limiteSemanal: null, activo: true };
  assert.equal(bonoConsumible('a', [sus('sus-a1'), sus('sus-B1')], [plan], '2026-09-30', 'tc')?.suscripcion.id, 'sus-B1');
});

// ── La reserva directa (migración 20260930094536) ────────────────────────────

test('⚠️ reservar_plaza: si TS eligió un bono, la base de datos lo vuelve a elegir bajo el candado', () => {
  const cuerpo = cuerpoVigente('reservar_plaza');
  const candado = cuerpo.search(/pg_advisory_xact_lock\(hashtext\(p_studio_id \|\| ':' \|\| p_socio_id\)\)/);
  // P06 (migr 20261006052831): antes de la regla general, lo que entregó el pago de la clase.
  const eleccion = cuerpo.search(/case\s+(?:when p_consumir_suscripcion_id is not null then p_consumir_suscripcion_id\s+)?when p_suscripcion_id is null then null\s+else public\.elegir_bono_consumible\(p_studio_id, p_socio_id, v_tipo_clase_id\) end/);
  assert.ok(candado > -1 && eleccion > candado, 'la elección, dentro del candado');
  assert.doesNotMatch(cuerpo, /consumir_bono_interno\(p_reserva_id, p_suscripcion_id, p_studio_id\)/, 'nunca el bono elegido fuera del candado');
});

test('la función de descuento antigua está retirada y nadie la llama', () => {
  const retirada = MIGRACIONES.some(n => /drop function if exists public\.consumir_sesion_bono\(text, text, text\)/
    .test(readFileSync(join(DIR, n), 'utf8')));
  assert.ok(retirada);
  for (const f of ['lib/supabase-data.ts', 'lib/reservas/consumo-bono-reserva.ts', 'lib/db/supabase-data-admin.ts']) {
    assert.doesNotMatch(readFileSync(join(RAIZ, f), 'utf8'), /rpc\('consumir_sesion_bono'/, f);
  }
});
