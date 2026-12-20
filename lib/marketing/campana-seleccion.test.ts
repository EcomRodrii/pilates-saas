import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  enviarUnaDestinataria, seleccionarDestinatariasCampana,
  type DepsEnvio, type DepsSeleccion, type SocioCampana,
} from './campana-seleccion.ts';
import type { EnvioCampana } from './campana-envios.ts';

// Servicios simulados: ni Supabase ni Resend ni Meta. Se prueba qué se envía, a quién y qué rastro queda.
const P = { campanaId: 'camp-1', studioId: 'st-1' };

// ---------- Selección: consentimiento, buzones rotos, rastro de omitidas ----------
const socias: SocioCampana[] = [
  { id: 'a', email: 'a@example.test', telefono: '600000001' },
  { id: 'b', email: 'b@example.test', telefono: '600000002' }, // sin consentimiento
  { id: 'c', email: 'c@example.test', telefono: '600000003' }, // buzón roto
  { id: 'd', email: null, telefono: '' },                       // sin canal
];
function depsSel(over: Partial<DepsSeleccion<SocioCampana>> = {}) {
  const anotadas: EnvioCampana[] = [];
  const avisos: string[] = [];
  const d: DepsSeleccion<SocioCampana> = {
    base: socias,
    leerConsentimientos: async () => new Map([['a', 'texto-vigente'], ['c', 'texto-vigente'], ['b', 'texto-antiguo']]),
    yaEnviadas: async () => new Set<string>(),
    emailsRotos: async () => new Set(['c@example.test']),
    normalizar: e => e.toLowerCase(),
    filtrarConsentimiento: (ss, cons) => ss.filter(s => cons.get(s.id) === 'texto-vigente'),
    anotar: async filas => { anotadas.push(...filas); return { ok: true }; },
    avisarFalloAnotar: e => { avisos.push(e); },
    ...over,
  };
  return { d, anotadas, avisos };
}

test('EMAIL: solo recibe quien tiene consentimiento vigente y buzón sano; las demás quedan OMITIDAS con su motivo, sin datos personales', async () => {
  const { d, anotadas } = depsSel();
  const r = await seleccionarDestinatariasCampana({ ...P, tipo: 'EMAIL' }, d);
  assert.deepEqual(r, { destinatariasIds: ['a'] });
  assert.deepEqual(anotadas.map(x => [x.socioId, x.estado, x.detalle]), [
    ['b', 'OMITIDO', 'Sin consentimiento de marketing vigente'],
    ['c', 'OMITIDO', 'Correo marcado como roto (rebote, queja o baja del proveedor)'],
  ]);
  assert.ok(anotadas.every(x => !/@|example/.test(JSON.stringify(x))), 'el rastro no lleva correos');
  assert.ok(!JSON.stringify(r).includes('@'), 'el paso devuelve solo ids');
});

test('WHATSAPP: filtra por teléfono y consentimiento; no consulta buzones rotos', async () => {
  let consultoRotos = false;
  const { d } = depsSel({ emailsRotos: async () => { consultoRotos = true; return new Set(); } });
  const r = await seleccionarDestinatariasCampana({ ...P, tipo: 'WHATSAPP' }, d);
  assert.deepEqual(r.destinatariasIds, ['a', 'c']);
  assert.equal(consultoRotos, false);
});

test('un fallo al leer consentimientos lanza (Inngest reintenta) y no anota ni selecciona nada', async () => {
  const { d, anotadas } = depsSel({ leerConsentimientos: async () => { throw new Error('consentimientos: timeout'); } });
  await assert.rejects(seleccionarDestinatariasCampana({ ...P, tipo: 'EMAIL' }, d), /consentimientos: timeout/);
  assert.equal(anotadas.length, 0);
});

test('si no se puede anotar el rastro de las omitidas, avisa pero la selección sigue', async () => {
  const { d, avisos } = depsSel({ anotar: async () => ({ ok: false, error: 'db caída' }) });
  const r = await seleccionarDestinatariasCampana({ ...P, tipo: 'EMAIL' }, d);
  assert.deepEqual(r.destinatariasIds, ['a']);
  assert.deepEqual(avisos, ['db caída']);
});

// ---------- Envío a una destinataria: reanudación, borradas, fallos ----------
function depsEnv(over: Partial<DepsEnvio> = {}) {
  const log = { enviados: [] as string[], anotadas: [] as EnvioCampana[], avisos: [] as string[] };
  const d: DepsEnvio = {
    leerPrevio: async () => null,
    leerFicha: async () => ({ nombre: 'Ana', email: 'ana@example.test', telefono: '600000001', consentimientoTexto: 'texto-vigente' }),
    anotar: async f => { log.anotadas.push(f); return { ok: true }; },
    avisarFalloAnotar: e => { log.avisos.push(e); },
    enviar: async s => { log.enviados.push(s.id); return { ok: true, providerId: 're_1' }; },
    consentimientoVigente: t => t === 'texto-vigente',
    limpiarTexto: t => t.replace(/\d{9}/g, '***'),
    ...over,
  };
  return { d, log };
}
const E = { ...P, socioId: 's1', canal: 'WHATSAPP' as const };

test('reanudación: quien ya figura ENVIADO no se vuelve a contactar (WhatsApp no tiene idempotencia)', async () => {
  const { d, log } = depsEnv({ leerPrevio: async () => ({ estado: 'ENVIADO' }) });
  assert.deepEqual(await enviarUnaDestinataria(E, d), { ok: true });
  assert.equal(log.enviados.length, 0);
  assert.equal(log.anotadas.length, 0);
});

test('envío parcial: de una tanda de 4 con 2 ya enviadas, el reintento envía solo las 2 pendientes y ninguna dos veces', async () => {
  const yaEnviadas = new Set(['s1', 's2']);
  const enviadas: string[] = [];
  for (const socioId of ['s1', 's2', 's3', 's4']) {
    const { d } = depsEnv({
      leerPrevio: async () => (yaEnviadas.has(socioId) ? { estado: 'ENVIADO' } : null),
      enviar: async s => { enviadas.push(s.id); return { ok: true }; },
    });
    await enviarUnaDestinataria({ ...E, socioId }, d);
  }
  assert.deepEqual(enviadas, ['s3', 's4']);
});

test('lectura del rastro o de la ficha fallida: lanza SIN enviar (el reintento decide con datos reales)', async () => {
  for (const over of [
    { leerPrevio: async () => { throw new Error('campana_envios: timeout'); } },
    { leerFicha: async () => { throw new Error('socios: timeout'); } },
  ] as Partial<DepsEnvio>[]) {
    const { d, log } = depsEnv(over);
    await assert.rejects(enviarUnaDestinataria(E, d), /timeout/);
    assert.equal(log.enviados.length, 0);
    assert.equal(log.anotadas.length, 0);
  }
});

test('ficha borrada o inexistente: no se envía y queda OMITIDO sin datos personales', async () => {
  const { d, log } = depsEnv({ leerFicha: async () => null });
  assert.deepEqual(await enviarUnaDestinataria(E, d), { ok: false, omitida: true });
  assert.equal(log.enviados.length, 0);
  assert.deepEqual(log.anotadas.map(a => [a.estado, a.detalle]), [['OMITIDO', 'La ficha de la socia ya no existe o está borrada']]);
});

test('el proveedor acepta y falla anotar el rastro: el paso NO lanza (no se reenvía) y avisa', async () => {
  const { d, log } = depsEnv({ anotar: async () => ({ ok: false, error: 'db caída' }) });
  const r = await enviarUnaDestinataria(E, d);
  assert.equal(r.ok, true);
  assert.equal(log.enviados.length, 1);
  assert.deepEqual(log.avisos, ['db caída']);
});

test('el proveedor rechaza: queda FALLIDO con el error, y el resultado del paso solo lleva el error de Meta enmascarado', async () => {
  const { d, log } = depsEnv({ enviar: async () => ({ ok: false, error: 'número 600000001 inválido', meta: true }) });
  const r = await enviarUnaDestinataria(E, d);
  assert.deepEqual(r, { ok: false, error: 'número *** inválido', meta: true });
  assert.deepEqual(log.anotadas.map(a => [a.estado, a.detalle]), [['FALLIDO', 'número 600000001 inválido']]);
  const email = depsEnv({ enviar: async () => ({ ok: false, error: 'rechazado a ana@example.test' }) });
  assert.deepEqual(await enviarUnaDestinataria({ ...E, canal: 'EMAIL' }, email.d), { ok: false, error: undefined, meta: undefined });
});

test('el resultado del paso nunca contiene nombre, correo ni teléfono de la socia', async () => {
  const { d } = depsEnv();
  const r = await enviarUnaDestinataria(E, d);
  const txt = JSON.stringify(r);
  assert.ok(!/Ana|example|6000/.test(txt), txt);
});

test('consentimiento retirado o cambiado entre la selección y el envío: no se envía y queda OMITIDO', async () => {
  for (const consentimientoTexto of [null, 'texto-antiguo']) {
    for (const canal of ['EMAIL', 'WHATSAPP'] as const) {
      const { d, log } = depsEnv({ leerFicha: async () => ({ nombre: 'Ana', email: 'ana@example.test', telefono: '600000001', consentimientoTexto }) });
      assert.deepEqual(await enviarUnaDestinataria({ ...E, canal }, d), { ok: false, omitida: true });
      assert.equal(log.enviados.length, 0);
      assert.deepEqual(log.anotadas.map(a => [a.canal, a.estado]), [[canal, 'OMITIDO']]);
      assert.match(log.anotadas[0].detalle ?? '', /retirado o cambiado antes del envío/);
    }
  }
});

// ---------- Campaña reanudada tras un despliegue: el índice del paso cambia al recalcular la selección ----------
// Simula la memoización de Inngest (por id de paso `envio-<i>-<socio>`) y un rastro `campana_envios` compartido.
type Almacen = { rastro: Map<string, string>; consentimiento: Map<string, string | null>; proveedor: string[] };
async function pasada(canal: 'EMAIL' | 'WHATSAPP', orden: string[], memo: Map<string, unknown>, a: Almacen, caeTras?: number) {
  for (let i = 0; i < orden.length; i++) {
    const socioId = orden[i];
    const id = `envio-${i}-${socioId}`;
    if (memo.has(id)) continue; // Inngest no reejecuta un paso memoizado
    if (caeTras !== undefined && i === caeTras) throw new Error('despliegue: la ejecución se corta aquí');
    const { d } = depsEnv({
      leerPrevio: async () => (a.rastro.has(socioId) ? { estado: a.rastro.get(socioId)! } : null),
      leerFicha: async () => ({ nombre: 'X', email: `${socioId}@example.test`, telefono: '600000000', consentimientoTexto: a.consentimiento.get(socioId) ?? null }),
      anotar: async f => { a.rastro.set(f.socioId, f.estado); return { ok: true }; },
      enviar: async s => { a.proveedor.push(s.id); return { ok: true, meta: canal === 'WHATSAPP' }; },
    });
    memo.set(id, await enviarUnaDestinataria({ ...P, socioId, canal }, d));
  }
}
const nuevoAlmacen = (): Almacen => ({
  rastro: new Map(),
  consentimiento: new Map(['a', 'b', 'c', 'd'].map(x => [x, 'texto-vigente'])),
  proveedor: [],
});

for (const canal of ['EMAIL', 'WHATSAPP'] as const) {
  test(`${canal}: campaña reanudada con la selección en OTRO orden: lo ya aceptado no se repite aunque cambien los ids de paso`, async () => {
    const a = nuevoAlmacen();
    const memo = new Map<string, unknown>();
    await assert.rejects(pasada(canal, ['a', 'b', 'c', 'd'], memo, a, 2), /despliegue/); // a y b salieron; c y d no
    assert.deepEqual(a.proveedor, ['a', 'b']);
    // Tras el despliegue la selección se recalcula con otro orden (y una socia nueva al principio): ningún id coincide.
    await pasada(canal, ['n', 'd', 'c', 'b', 'a'], memo, { ...a, consentimiento: new Map([...a.consentimiento, ['n', 'texto-vigente']]) } as Almacen);
    const veces = (x: string) => a.proveedor.filter(y => y === x).length;
    assert.equal(veces('a'), 1, 'a ya estaba aceptada');
    assert.equal(veces('b'), 1, 'b ya estaba aceptada');
    assert.equal(veces('c'), 1);
    assert.equal(veces('d'), 1);
    assert.equal(a.proveedor.length, 5, 'n, d, c una vez cada una; a y b no se repiten');
  });

  test(`${canal}: consentimiento retirado entre la primera pasada y la reanudación: esa socia no recibe nada más`, async () => {
    const a = nuevoAlmacen();
    const memo = new Map<string, unknown>();
    await assert.rejects(pasada(canal, ['a', 'b', 'c', 'd'], memo, a, 2), /despliegue/);
    a.consentimiento.set('c', null); // c se da de baja mientras la campaña estaba parada
    a.consentimiento.set('b', 'texto-antiguo'); // b ya había recibido: no se vuelve a tocar
    await pasada(canal, ['d', 'c', 'b', 'a'], memo, a);
    assert.deepEqual([...a.proveedor].sort(), ['a', 'b', 'd'], 'c no recibe; a y b no se repiten');
    assert.equal(a.rastro.get('c'), 'OMITIDO');
    assert.equal(a.rastro.get('b'), 'ENVIADO');
  });
}

test('la selección de una reanudación no degrada a OMITIDO a quien ya consta ENVIADO (conserva su rastro)', async () => {
  // a ya recibió; luego retiró el consentimiento. La selección recalculada la deja fuera, pero NO reescribe su fila.
  const { d, anotadas } = depsSel({
    yaEnviadas: async () => new Set(['a']),
    leerConsentimientos: async () => new Map([['a', null as never], ['b', 'texto-antiguo']]),
  });
  const r = await seleccionarDestinatariasCampana({ ...P, tipo: 'EMAIL' }, d);
  assert.deepEqual(r.destinatariasIds, []);
  assert.deepEqual(anotadas.map(x => x.socioId).sort(), ['b', 'c'], 'a no se anota; b y c sí');
});

test('WhatsApp: si la ficha ya no tiene teléfono no se llama a Meta y queda OMITIDO', async () => {
  const { d, log } = depsEnv({ leerFicha: async () => ({ nombre: 'Ana', email: null, telefono: '  ', consentimientoTexto: 'texto-vigente' }) });
  assert.deepEqual(await enviarUnaDestinataria(E, d), { ok: false, omitida: true });
  assert.equal(log.enviados.length, 0);
  assert.equal(log.anotadas[0].estado, 'OMITIDO');
});
