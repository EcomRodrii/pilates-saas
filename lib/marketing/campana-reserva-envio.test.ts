import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enviarUnaDestinataria, type DepsEnvio, type FichaDestinataria, type ResultadoEnvioDestinataria, type ResultadoProveedor } from './campana-seleccion.ts';
import type { ResultadoReserva, ResultadoEnvioReservado } from './campana-reserva.ts';
import type { ClaseFallo } from './clasificar-fallo.ts';

// Servicios simulados (ni Supabase, ni Resend, ni Meta; ningún envío real). `Almacen` replica, paso a paso, la
// semántica de las funciones SQL de supabase/migrations/20261220192943_campana_envios_reserva_atomica.sql: la
// reserva es atómica porque el cuerpo es síncrono (en Postgres lo garantiza el bloqueo de la fila). Lo que no puede
// simular un fake —el bloqueo real, el CHECK, los permisos— lo cubre supabase/tests/campana-envios-reserva.test.ts.
const MAX = 3;
const CADUCA_MIN = 10;
type Estado = 'RESERVADO' | 'ENVIADO' | 'FALLIDO' | 'INCIERTO' | 'OMITIDO';
interface Fila { estado: Estado; clase: ClaseFallo | null; intentos: number; reservadoEn: number; token: string; canal: 'EMAIL' | 'WHATSAPP'; providerId: string | null; detalle: string | null }
const MIN = 60_000;

class Almacen {
  filas = new Map<string, Fila>();
  ahora = 1_000_000_000;
  avanza(min: number) { this.ahora += min * MIN; }

  reservar(socioId: string, canal: 'EMAIL' | 'WHATSAPP', token: string): ResultadoReserva {
    const f = this.filas.get(socioId);
    if (!f) {
      this.filas.set(socioId, { estado: 'RESERVADO', clase: null, intentos: 1, reservadoEn: this.ahora, token, canal, providerId: null, detalle: null });
      return 'RESERVADO';
    }
    if (f.estado === 'ENVIADO') return 'YA_ENVIADO';
    let retomar = false;
    if (f.estado === 'RESERVADO') {
      if (f.canal === 'EMAIL' && f.intentos < MAX && f.reservadoEn <= this.ahora - MIN && f.reservadoEn > this.ahora - 23 * 60 * MIN) retomar = true;
      else if (f.reservadoEn > this.ahora - CADUCA_MIN * MIN) return 'EN_CURSO';
      else { f.estado = 'INCIERTO'; f.clase = 'INCIERTO'; return 'INCIERTO'; }
    } else if (f.estado === 'INCIERTO') {
      if (f.canal === 'EMAIL' && f.reservadoEn > this.ahora - 23 * 60 * MIN && f.intentos < MAX) retomar = true; else return 'INCIERTO';
    } else if (f.estado === 'FALLIDO') {
      if (f.clase === 'DEFINITIVO') return 'DEFINITIVO';
      if (f.clase === 'RECUPERABLE' || (f.clase === null && f.canal === 'EMAIL')) {
        if (f.intentos >= MAX) return 'AGOTADO';
        retomar = true;
      } else return 'DEFINITIVO';
    } else if (f.estado === 'OMITIDO') retomar = true;
    if (!retomar) return 'EN_CURSO';
    Object.assign(f, { estado: 'RESERVADO', clase: null, intentos: f.intentos + 1, reservadoEn: this.ahora, token });
    return 'RESERVADO';
  }
  registrar(socioId: string, token: string, r: ResultadoEnvioReservado): boolean {
    const f = this.filas.get(socioId);
    if (!f || f.token !== token) return false;
    if (f.estado === 'RESERVADO' || (f.estado === 'INCIERTO' && r.estado === 'ENVIADO')) {
      Object.assign(f, { estado: r.estado, clase: r.estado === 'ENVIADO' ? null : r.clase ?? null, providerId: r.providerId || f.providerId, detalle: r.estado === 'ENVIADO' ? null : r.detalle ?? null });
      return true;
    }
    return false;
  }
  omitida(socioId: string, canal: 'EMAIL' | 'WHATSAPP', detalle: string) {
    const f = this.filas.get(socioId);
    if (f && f.estado !== 'OMITIDO') return; // solo actualiza otra OMITIDO: nunca pisa un rastro de intento
    this.filas.set(socioId, { estado: 'OMITIDO', clase: null, intentos: f?.intentos ?? 0, reservadoEn: 0, token: '', canal, providerId: null, detalle });
  }
  /** recuperar_envios_campana_bloqueados: RESERVADO viejo → INCIERTO, nunca se reenvía. */
  barrer(): number {
    let n = 0;
    for (const f of this.filas.values()) if (f.estado === 'RESERVADO' && f.reservadoEn <= this.ahora - CADUCA_MIN * MIN) { f.estado = 'INCIERTO'; f.clase = 'INCIERTO'; n++; }
    return n;
  }
}

const P = { campanaId: 'camp-1', studioId: 'st-1' };
const FICHA: FichaDestinataria = { nombre: 'Ana', email: 'ana@example.test', telefono: '600000001', consentimientoTexto: 'texto-vigente' };
let contador = 0;

function deps(a: Almacen, socioId: string, canal: 'EMAIL' | 'WHATSAPP', enviar: (s: { id: string }) => Promise<ResultadoProveedor>, over: Partial<DepsEnvio> = {}) {
  const token = `tok-${++contador}`;
  const avisos: string[] = [];
  const d: DepsEnvio = {
    leerPrevio: async () => { const f = a.filas.get(socioId); return f ? { estado: f.estado, canal: f.canal } : null; },
    leerFicha: async () => FICHA,
    reservar: async () => a.reservar(socioId, canal, token),
    registrar: async r => ({ ok: true as const, aplicado: a.registrar(socioId, token, r) }),
    anotarOmitida: async detalle => { a.omitida(socioId, canal, detalle); return { ok: true as const }; },
    avisarFalloAnotar: e => { avisos.push(e); },
    enviar,
    consentimientoVigente: t => t === 'texto-vigente',
    limpiarTexto: t => t.replace(/\d{9}/g, '***'),
    ...over,
  };
  return { d, avisos };
}
const ok = (id = 'wamid.1'): ResultadoProveedor => ({ ok: true, providerId: id, meta: true });
const intento = (a: Almacen, canal: 'EMAIL' | 'WHATSAPP', enviar: (s: { id: string }) => Promise<ResultadoProveedor>, socioId = 's1', over: Partial<DepsEnvio> = {}): Promise<ResultadoEnvioDestinataria> =>
  enviarUnaDestinataria({ ...P, socioId, canal }, deps(a, socioId, canal, enviar, over).d);

// ───────────────────────────── Concurrencia ─────────────────────────────
for (const canal of ['EMAIL', 'WHATSAPP'] as const) {
  test(`${canal}: dos ejecuciones simultáneas para la misma socia → una sola llamada al proveedor`, async () => {
    const a = new Almacen();
    let llamadas = 0;
    const enviar = async () => { llamadas++; await new Promise(r => setTimeout(r, 5)); return ok(); };
    const res = await Promise.all([1, 2, 3, 4, 5].map(() => intento(a, canal, enviar)));
    assert.equal(llamadas, 1);
    assert.equal(res.filter(r => r.ok && !r.incierta).length >= 1, true);
    assert.equal(a.filas.get('s1')?.estado, 'ENVIADO');
    assert.ok(res.every(r => r.ok || r.incierta), 'las que no enviaron quedan como «en curso», no como fallo');
  });
}

test('50 socias × 3 ejecuciones concurrentes cada una: 50 llamadas exactas al proveedor', async () => {
  const a = new Almacen();
  const veces = new Map<string, number>();
  const ids = Array.from({ length: 50 }, (_, i) => `s${i}`);
  await Promise.all(ids.flatMap(id => [1, 2, 3].map(() =>
    intento(a, 'WHATSAPP', async s => { veces.set(s.id, (veces.get(s.id) ?? 0) + 1); await new Promise(r => setTimeout(r, 1)); return ok(`w-${s.id}`); }, id))));
  assert.equal(veces.size, 50);
  assert.ok([...veces.values()].every(v => v === 1));
});

// ───────────────────────────── Timeouts y resultados inciertos ─────────────────────────────
test('WhatsApp: timeout del proveedor → INCIERTO y NO se reenvía en ninguna reanudación posterior', async () => {
  const a = new Almacen();
  let llamadas = 0;
  const timeout = async (): Promise<ResultadoProveedor> => { llamadas++; return { ok: false, error: 'timeout', meta: true, clase: 'INCIERTO' }; };
  const r1 = await intento(a, 'WHATSAPP', timeout);
  assert.equal(r1.incierta, true);
  assert.equal(a.filas.get('s1')?.estado, 'INCIERTO');
  for (let i = 0; i < 4; i++) { a.avanza(60); await intento(a, 'WHATSAPP', timeout); }
  assert.equal(llamadas, 1, 'ni minutos ni horas después se reenvía solo');
});

test('excepción inesperada tras reservar (p. ej. fetch lanza) → INCIERTO, nunca reintento', async () => {
  const a = new Almacen();
  let llamadas = 0;
  const r = await intento(a, 'WHATSAPP', async () => { llamadas++; throw new Error('socket hang up'); });
  assert.equal(r.incierta, true);
  await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); });
  assert.equal(llamadas, 1);
  assert.equal(a.filas.get('s1')?.estado, 'INCIERTO');
});

test('sin clase explícita: WhatsApp se trata como INCIERTO y email como RECUPERABLE', async () => {
  const wa = new Almacen();
  assert.equal((await intento(wa, 'WHATSAPP', async () => ({ ok: false, error: 'x' }))).incierta, true);
  const em = new Almacen();
  const r = await intento(em, 'EMAIL', async () => ({ ok: false, error: 'x' }));
  assert.equal(r.reintentable, true);
  assert.equal(em.filas.get('s1')?.estado, 'FALLIDO');
  assert.equal(em.filas.get('s1')?.clase, 'RECUPERABLE');
});

test('timeout y luego Meta confirma por webhook: la conciliación marca ENVIADO y el siguiente intento no reenvía', async () => {
  const a = new Almacen();
  await intento(a, 'WHATSAPP', async () => ({ ok: false, error: 'timeout', meta: true, clase: 'INCIERTO' }));
  // conciliar_envio_campana_whatsapp: una única fila INCIERTO coincide → ENVIADO
  const f = a.filas.get('s1')!; f.estado = 'ENVIADO'; f.providerId = 'wamid.9';
  let llamadas = 0;
  const r = await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); });
  assert.deepEqual(r, { ok: true });
  assert.equal(llamadas, 0);
});

// ───────────────────────────── Caída del proceso ─────────────────────────────
test('caída DESPUÉS de reservar y ANTES de llamar: el reintento inmediato no envía; el barrido la deja INCIERTO', async () => {
  const a = new Almacen();
  const { d } = deps(a, 's1', 'WHATSAPP', async () => ok());
  await d.reservar(); // el proceso muere aquí: ni envía ni anota
  let llamadas = 0;
  const r = await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); });
  assert.equal(r.incierta, true);
  assert.equal(llamadas, 0);
  a.avanza(11);
  assert.equal(a.barrer(), 1);
  assert.equal(a.filas.get('s1')?.estado, 'INCIERTO');
  await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); });
  assert.equal(llamadas, 0, 'una reserva abandonada nunca se reenvía en WhatsApp');
});

test('el proveedor acepta, el proceso muere antes de anotar: la fila queda RESERVADO y el reintento NO duplica', async () => {
  const a = new Almacen();
  let llamadas = 0;
  await assert.rejects(intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); }, 's1', {
    registrar: async () => { throw new Error('proceso muerto'); },
  }), /proceso muerto/);
  assert.equal(llamadas, 1);
  assert.equal(a.filas.get('s1')?.estado, 'RESERVADO');
  for (const min of [0, 2, 12, 60]) { a.avanza(min); await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); }); }
  assert.equal(llamadas, 1);
});

test('el proveedor acepta y falla anotar (error devuelto): el paso NO lanza y avisa; sin duplicado después', async () => {
  const a = new Almacen();
  let llamadas = 0;
  const { d, avisos } = deps(a, 's1', 'WHATSAPP', async () => { llamadas++; return ok(); }, { registrar: async () => ({ ok: false as const, error: 'db caída' }) });
  assert.equal((await enviarUnaDestinataria({ ...P, socioId: 's1', canal: 'WHATSAPP' }, d)).ok, true);
  assert.deepEqual(avisos, ['db caída']);
  a.avanza(15);
  await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); });
  assert.equal(llamadas, 1);
});

test('email: reserva abandonada (proceso caído) se retoma pasado 1 minuto, con la clave de idempotencia de Resend', async () => {
  const a = new Almacen();
  a.reservar('s1', 'EMAIL', 'tok-muerto');
  assert.equal((await intento(a, 'EMAIL', async () => ok())).incierta, true, 'dentro del primer minuto: en curso');
  a.avanza(2);
  let llamadas = 0;
  const r = await intento(a, 'EMAIL', async () => { llamadas++; return { ok: true, providerId: 're_1' }; });
  assert.equal(r.ok, true);
  assert.equal(llamadas, 1);
  assert.equal(a.filas.get('s1')?.intentos, 2);
});

// ───────────────────────────── Reintentos y clases de fallo ─────────────────────────────
test('fallo DEFINITIVO: queda FALLIDO y no se reintenta nunca', async () => {
  const a = new Almacen();
  let llamadas = 0;
  const def = async (): Promise<ResultadoProveedor> => { llamadas++; return { ok: false, error: 'número 600000001 inválido', meta: true, clase: 'DEFINITIVO' }; };
  const r = await intento(a, 'WHATSAPP', def);
  assert.deepEqual(r, { ok: false, error: 'número *** inválido', meta: true, reintentable: false });
  await intento(a, 'WHATSAPP', def);
  assert.equal(llamadas, 1);
  assert.equal(a.filas.get('s1')?.detalle, 'número *** inválido', 'el detalle guardado va enmascarado');
});

test('fallo RECUPERABLE: se reintenta hasta el tope de intentos y después AGOTADO, sin más llamadas', async () => {
  for (const canal of ['EMAIL', 'WHATSAPP'] as const) {
    const a = new Almacen();
    let llamadas = 0;
    const rec = async (): Promise<ResultadoProveedor> => { llamadas++; return { ok: false, error: 'límite de ritmo', meta: canal === 'WHATSAPP', clase: 'RECUPERABLE' }; };
    const rs: ResultadoEnvioDestinataria[] = [];
    for (let i = 0; i < 6; i++) rs.push(await intento(a, canal, rec));
    assert.equal(llamadas, MAX, `${canal}: exactamente ${MAX} intentos`);
    assert.equal(rs[0].reintentable, true);
    assert.equal(rs[MAX].reintentable, undefined);
    assert.equal(a.filas.get('s1')?.intentos, MAX);
  }
});

test('recuperable y luego acierta: ENVIADO y no se vuelve a llamar', async () => {
  const a = new Almacen();
  let llamadas = 0;
  await intento(a, 'WHATSAPP', async () => ({ ok: false, error: 'ritmo', meta: true, clase: 'RECUPERABLE' }));
  const r = await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); });
  assert.equal(r.ok, true);
  await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); });
  assert.equal(llamadas, 1);
});

test('compatibilidad: FALLIDO antiguo (sin clase) → email se reintenta, WhatsApp NO (puede haber salido); ENVIADO antiguo intacto', async () => {
  const antiguo = (canal: 'EMAIL' | 'WHATSAPP', estado: Estado): Fila => ({ estado, clase: null, intentos: 0, reservadoEn: 0, token: '', canal, providerId: null, detalle: null });
  const em = new Almacen(); em.filas.set('s1', antiguo('EMAIL', 'FALLIDO'));
  let llamadas = 0;
  assert.equal((await intento(em, 'EMAIL', async () => { llamadas++; return { ok: true }; })).ok, true);
  assert.equal(llamadas, 1);
  const wa = new Almacen(); wa.filas.set('s1', antiguo('WHATSAPP', 'FALLIDO'));
  await intento(wa, 'WHATSAPP', async () => { llamadas++; return ok(); });
  assert.equal(llamadas, 1, 'un FALLIDO antiguo de WhatsApp no se reenvía');
  const env = new Almacen(); env.filas.set('s1', antiguo('WHATSAPP', 'ENVIADO'));
  assert.deepEqual(await intento(env, 'WHATSAPP', async () => { llamadas++; return ok(); }), { ok: true });
  assert.equal(llamadas, 1);
});

// ───────────────────────────── Reanudación, consentimiento, datos personales ─────────────────────────────
test('reanudación: ya ENVIADO no se contacta y no se anota nada', async () => {
  const a = new Almacen();
  await intento(a, 'WHATSAPP', async () => ok());
  let llamadas = 0;
  assert.deepEqual(await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); }), { ok: true });
  assert.equal(llamadas, 0);
});

test('lectura del rastro o de la ficha fallida, o reserva que falla: lanza SIN enviar', async () => {
  for (const over of [
    { leerPrevio: async () => { throw new Error('campana_envios: timeout'); } },
    { leerFicha: async () => { throw new Error('socios: timeout'); } },
    { reservar: async () => { throw new Error('reservar_envio_campana: timeout'); } },
  ] as Partial<DepsEnvio>[]) {
    const a = new Almacen();
    let llamadas = 0;
    await assert.rejects(intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); }, 's1', over), /timeout/);
    assert.equal(llamadas, 0);
  }
});

test('ficha borrada, consentimiento retirado o sin teléfono: OMITIDO sin llamar al proveedor ni reservar', async () => {
  const casos: [string, Partial<DepsEnvio>][] = [
    ['ficha', { leerFicha: async () => null }],
    ['consentimiento', { leerFicha: async () => ({ ...FICHA, consentimientoTexto: null }) }],
    ['teléfono', { leerFicha: async () => ({ ...FICHA, telefono: '  ' }) }],
  ];
  for (const [, over] of casos) {
    const a = new Almacen();
    let llamadas = 0;
    assert.deepEqual(await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); }, 's1', over), { ok: false, omitida: true });
    assert.equal(llamadas, 0);
    assert.equal(a.filas.get('s1')?.estado, 'OMITIDO');
  }
});

test('consentimiento retirado después de una reserva ya hecha y antes del reintento: no se envía', async () => {
  const a = new Almacen();
  await intento(a, 'EMAIL', async () => ({ ok: false, error: 'ritmo', clase: 'RECUPERABLE' }));
  let llamadas = 0;
  const r = await intento(a, 'EMAIL', async () => { llamadas++; return ok(); }, 's1', { leerFicha: async () => ({ ...FICHA, consentimientoTexto: null }) });
  assert.equal(r.omitida, true);
  assert.equal(llamadas, 0);
});

test('el resultado del paso nunca contiene nombre, correo ni teléfono', async () => {
  for (const enviar of [
    async () => ok(),
    async (): Promise<ResultadoProveedor> => ({ ok: false, error: 'rechazado a ana@example.test 600000001', meta: true, clase: 'DEFINITIVO' }),
    async (): Promise<ResultadoProveedor> => ({ ok: false, error: 'timeout 600000001', meta: true, clase: 'INCIERTO' }),
  ]) {
    const a = new Almacen();
    const txt = JSON.stringify(await intento(a, 'WHATSAPP', enviar));
    assert.ok(!/Ana|6000000/.test(txt), txt);
  }
});

test('campaña reanudada con otro orden de ids de paso: lo aceptado, lo incierto y lo definitivo no se repiten', async () => {
  const a = new Almacen();
  const llamadas = new Map<string, number>();
  const prov = (clase?: ClaseFallo) => async (s: { id: string }): Promise<ResultadoProveedor> => {
    llamadas.set(s.id, (llamadas.get(s.id) ?? 0) + 1);
    return clase ? { ok: false, error: 'x', meta: true, clase } : ok(s.id);
  };
  await intento(a, 'WHATSAPP', prov(), 'a');
  await intento(a, 'WHATSAPP', prov('INCIERTO'), 'b');
  await intento(a, 'WHATSAPP', prov('DEFINITIVO'), 'c');
  for (const id of ['n', 'd', 'c', 'b', 'a']) await intento(a, 'WHATSAPP', prov(), id); // otro orden, más una socia nueva
  assert.deepEqual([...llamadas.entries()].sort(), [['a', 1], ['b', 1], ['c', 1], ['d', 1], ['n', 1]]);
});

test('el error de Meta que sale del paso y el detalle guardado enmascaran teléfonos con prefijo (+34…, 34…)', async () => {
  for (const tel of ['+34600000001', '34600000001', '+34 600 000 001']) {
    const a = new Almacen();
    const r = await intento(a, 'WHATSAPP', async () => ({ ok: false, error: `destino ${tel} no válido`, meta: true, clase: 'DEFINITIVO' }), 's1', { limpiarTexto: t => t });
    assert.ok(!/6\d{2}\s?\d{3}\s?\d{3}|600000001/.test(JSON.stringify(r)), JSON.stringify(r));
    assert.ok(!/600000001|600 000 001/.test(a.filas.get('s1')?.detalle ?? ''), a.filas.get('s1')?.detalle ?? '');
  }
});

test('un 200 sin id legible se guarda sin provider_id (no una cadena vacía)', async () => {
  const a = new Almacen();
  await intento(a, 'WHATSAPP', async () => ({ ok: true, providerId: '', meta: true }));
  assert.equal(a.filas.get('s1')?.providerId, null);
});

test('campaña que cambia de canal tras intentarse (EMAIL → WHATSAPP): no se reserva ni se envía, en ningún estado de la fila', async () => {
  for (const estado of ['RESERVADO', 'INCIERTO', 'FALLIDO', 'OMITIDO'] as const) {
    const a = new Almacen();
    a.filas.set('s1', { estado, clase: estado === 'FALLIDO' ? 'RECUPERABLE' : null, intentos: 1, reservadoEn: a.ahora - 30 * MIN, token: 'viejo', canal: 'EMAIL', providerId: null, detalle: null });
    let llamadas = 0;
    const r = await intento(a, 'WHATSAPP', async () => { llamadas++; return ok(); });
    assert.equal(r.incierta, true, estado);
    assert.equal(llamadas, 0, estado);
    assert.equal(a.filas.get('s1')?.canal, 'EMAIL');
    assert.equal(a.filas.get('s1')?.intentos, 1, 'no consume ni reinicia intentos');
  }
  // y si ya salió por el otro canal, cuenta como enviada
  const b = new Almacen();
  b.filas.set('s1', { estado: 'ENVIADO', clase: null, intentos: 1, reservadoEn: 0, token: 'v', canal: 'EMAIL', providerId: 're_1', detalle: null });
  assert.deepEqual(await intento(b, 'WHATSAPP', async () => ok()), { ok: true });
});
