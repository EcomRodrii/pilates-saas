import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { cifrarIban, cifrarIbanEstudio, descifrarIban, leerIbanEstudio } from './iban-cifrado.ts';
import { ejecutarRecifrado, verificarEstado, type AlmacenIban, type FilaIban, type RegistroRecifrado, type TablaIban } from './recifrado-iban.ts';

const IBAN = 'ES9121000418450200051332';
const vieja = randomBytes(32), nueva = randomBytes(32);
const soloVieja = { actual: vieja, anterior: null, malformada: false };
const rotando = { actual: nueva, anterior: vieja, malformada: false };
const soloNueva = { actual: nueva, anterior: null, malformada: false };

/**
 * Cambia un bit del último byte: siempre es otro dato. Retocar el texto no basta, porque en base64url dos finales
 * distintos pueden ser los mismos bytes.
 */
function conUnBitCambiado(cifrado: string): string {
  const corte = cifrado.lastIndexOf(':') + 1;
  const bytes = Buffer.from(cifrado.slice(corte), 'base64url');
  bytes[bytes.length - 1]! ^= 1;
  return cifrado.slice(0, corte) + bytes.toString('base64url');
}

function almacenDe(filas: FilaIban[], opts: { corrompeAlEscribir?: boolean; cambiaAntesDeEscribir?: string } = {}) {
  const datos = new Map(filas.map(f => [`${f.tabla}/${f.id}`, { ...f, ultimos4: null as string | null }]));
  const auditoria: RegistroRecifrado[] = [];
  let escrituras = 0;
  const almacen: AlmacenIban = {
    async listar(tabla: TablaIban, despuesDe, limite) {
      return [...datos.values()].filter(f => f.tabla === tabla && (despuesDe === null || f.id > despuesDe)).sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, limite)
        .map(({ tabla: t, id, studioId, valor }) => ({ tabla: t, id, studioId, valor }));
    },
    async actualizar(fila, nuevoValor, u4) {
      const k = `${fila.tabla}/${fila.id}`, f = datos.get(k)!;
      if (opts.cambiaAntesDeEscribir === fila.id) f.valor = 'enc:v1:00000000:cambiado:por-otro';
      if (f.valor !== fila.valor) return 'CONFLICTO';
      escrituras++;
      f.valor = opts.corrompeAlEscribir ? conUnBitCambiado(nuevoValor) : nuevoValor; f.ultimos4 = u4;
      return 'OK';
    },
    async restaurar(fila, nuevoValor) {
      const f = datos.get(`${fila.tabla}/${fila.id}`)!;
      if (f.valor === nuevoValor || opts.corrompeAlEscribir) { f.valor = fila.valor; return true; }
      return false;
    },
    async releer(tabla, id) { return datos.get(`${tabla}/${id}`)?.valor ?? null; },
    async auditar(r) { auditoria.push(r); },
  };
  return { almacen, datos, auditoria, get escrituras() { return escrituras; } };
}
const mandato = (id: string, studioId: string, claves = soloVieja): FilaIban => ({ tabla: 'mandatos_sepa', id, studioId, valor: cifrarIban(IBAN, studioId, id, claves)! });
const estudio = (id: string, claves = soloVieja): FilaIban => ({ tabla: 'studios', id, studioId: id, valor: cifrarIbanEstudio(IBAN, id, claves)! });
const legado = (id: string): FilaIban => ({ tabla: 'studios', id, studioId: id, valor: IBAN });

test('simulación: decide y audita pero no escribe nada', async () => {
  const s = almacenDe([mandato('m1', 's1'), estudio('s1'), legado('s2')]);
  const r = await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'SIMULACION', ejecucionId: 'e1' });
  assert.deepEqual([r.recifradas, r.cifradasLegado, r.errores, r.completo], [2, 1, 0, true]);
  assert.equal(s.escrituras, 0);
  assert.equal(s.auditoria.length, 3);
  assert.ok(s.auditoria.every(a => a.modo === 'SIMULACION'));
  assert.ok(!JSON.stringify(s.auditoria).includes(IBAN), 'la auditoría no lleva el IBAN');
});

test('ejecución: recifra con la clave nueva, cifra el IBAN antiguo en claro, y es idempotente', async () => {
  const s = almacenDe([mandato('m1', 's1'), mandato('m2', 's1'), estudio('s1'), legado('s2')]);
  const r = await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'EJECUCION', ejecucionId: 'e2', lote: 2 });
  assert.deepEqual([r.recifradas, r.cifradasLegado, r.errores, r.conflictos], [3, 1, 0, 0]);
  // Todo se lee ya SOLO con la clave nueva.
  assert.equal(descifrarIban(s.datos.get('mandatos_sepa/m1')!.valor, 's1', 'm1', soloNueva), IBAN);
  assert.equal(leerIbanEstudio(s.datos.get('studios/s2')!.valor, 's2', soloNueva)?.iban, IBAN);
  assert.equal(leerIbanEstudio(s.datos.get('studios/s2')!.valor, 's2', soloNueva)?.legado, false);
  assert.equal(s.datos.get('studios/s2')!.ultimos4, '1332');
  // Segunda pasada: nada que hacer, ninguna escritura más.
  const antes = s.escrituras;
  const r2 = await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'EJECUCION', ejecucionId: 'e3' });
  assert.deepEqual([r2.alDia, r2.recifradas, r2.cifradasLegado], [4, 0, 0]);
  assert.equal(s.escrituras, antes);
});

test('reanudable: una parada a mitad se completa repitiendo el comando, sin rehacer lo hecho', async () => {
  const filas = ['m1', 'm2', 'm3', 'm4', 'm5'].map(id => mandato(id, 's1'));
  const s = almacenDe(filas);
  const a = await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'EJECUCION', ejecucionId: 'e4', maxFilas: 2 });
  assert.equal(a.completo, false);
  assert.equal(a.recifradas, 2);
  const b = await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'EJECUCION', ejecucionId: 'e5' });
  assert.equal(b.completo, true);
  assert.deepEqual([b.recifradas, b.alDia], [3, 2]);
  assert.equal(s.escrituras, 5);
});

test('conflicto: si el IBAN cambió durante el recifrado no se pisa', async () => {
  const s = almacenDe([mandato('m1', 's1')], { cambiaAntesDeEscribir: 'm1' });
  const r = await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'EJECUCION', ejecucionId: 'e6' });
  assert.deepEqual([r.conflictos, r.recifradas], [1, 0]);
  assert.equal(s.datos.get('mandatos_sepa/m1')!.valor, 'enc:v1:00000000:cambiado:por-otro');
});

test('verificación: si lo escrito no se descifra, se restaura el valor anterior y se anota el error', async () => {
  const f = mandato('m1', 's1');
  const s = almacenDe([f], { corrompeAlEscribir: true });
  const r = await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'EJECUCION', ejecucionId: 'e7' });
  assert.deepEqual([r.errores, r.recifradas], [1, 0]);
  assert.equal(s.datos.get('mandatos_sepa/m1')!.valor, f.valor, 'queda el valor de antes');
  assert.match(s.auditoria.at(-1)!.detalle ?? '', /valor anterior restaurado$/);
});

test('errores: valor ilegible, IBAN de mandato en claro o sin clave actual → ERROR, nunca escritura', async () => {
  const otra = randomBytes(32);
  const s = almacenDe([mandato('m1', 's1', { actual: otra, anterior: null, malformada: false }), { tabla: 'mandatos_sepa', id: 'm2', studioId: 's1', valor: IBAN }]);
  const r = await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'EJECUCION', ejecucionId: 'e8' });
  assert.deepEqual([r.errores, s.escrituras], [2, 0]);
  const sinClave = await ejecutarRecifrado({ almacen: almacenDe([mandato('m1', 's1')]).almacen, claves: { actual: null, anterior: vieja, malformada: false }, modo: 'EJECUCION', ejecucionId: 'e9' });
  assert.equal(sinClave.errores, 1);
});

test('la clave anterior solo es retirable con todo recifrado Y las copias atestiguadas', async () => {
  const s = almacenDe([mandato('m1', 's1'), legado('s2')]);
  let e = await verificarEstado({ almacen: s.almacen, claves: rotando, copiasVerificadas: 'prueba de restauración 2026-12-20' });
  assert.equal(e.claveAnteriorRetirable, false);
  assert.deepEqual([e.conOtraClave, e.enClaro], [1, 1]);
  await ejecutarRecifrado({ almacen: s.almacen, claves: rotando, modo: 'EJECUCION', ejecucionId: 'e10' });
  e = await verificarEstado({ almacen: s.almacen, claves: rotando });
  assert.equal(e.claveAnteriorRetirable, false, 'sin atestiguar las copias no se retira');
  assert.match(e.motivos.join(' '), /copias de seguridad/);
  e = await verificarEstado({ almacen: s.almacen, claves: soloNueva, copiasVerificadas: 'prueba de restauración 2026-12-20' });
  assert.deepEqual([e.total, e.conClaveActual, e.claveAnteriorRetirable], [2, 2, true]);
});
