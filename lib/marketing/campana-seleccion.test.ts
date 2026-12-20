import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seleccionarDestinatariasCampana, type DepsSeleccion, type SocioCampana } from './campana-seleccion.ts';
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

