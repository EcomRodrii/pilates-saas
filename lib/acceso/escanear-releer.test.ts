import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirPuertaTrasEscaneo, decidirEscaneo, escanearQr, type Actor, type Marcadores, type RespuestaEscaneo } from './escanear-servidor.ts';
import { hashTokenQr } from './qr-token.ts';

// El lector contra una base en memoria: lo que se prueba es qué pasa al releer un QR ya admitido.

type Fila = Record<string, unknown>;

/** Lo justo del cliente de Supabase que usa `escanearQr`. */
function baseFalsa(tablas: Record<string, Fila[]>) {
  let ids = 0;
  const from = (tabla: string) => {
    const filas = (tablas[tabla] ??= []);
    const filtros: ((f: Fila) => boolean)[] = [];
    let orden: string | null = null;
    let tope = Infinity;
    let nueva: Fila | null = null;
    const leer = () => {
      const r = filas.filter((f) => filtros.every((pasa) => pasa(f)));
      if (orden) r.sort((a, b) => String(a[orden!]).localeCompare(String(b[orden!])));
      return r.slice(0, tope);
    };
    const uno = async () => ({ data: nueva ?? leer()[0] ?? null, error: null });
    const q = {
      select: () => q,
      eq: (c: string, v: unknown) => (filtros.push((f) => f[c] === v), q),
      in: (c: string, v: unknown[]) => (filtros.push((f) => v.includes(f[c])), q),
      lte: (c: string, v: string) => (filtros.push((f) => String(f[c]) <= v), q),
      is: (c: string, v: unknown) => (filtros.push((f) => (f[c] ?? null) === v), q),
      gte: (c: string, v: string) => (filtros.push((f) => String(f[c]) >= v), q),
      order: (c: string) => ((orden = c), q),
      limit: (n: number) => ((tope = n), q),
      insert: (f: Fila) => {
        ids += 1;
        nueva = { id: ids, ocurrido_en: new Date(Date.parse('2026-09-29T09:50:00.000Z') + ids * 1000).toISOString(), ...f };
        filas.push(nueva);
        return q;
      },
      single: uno,
      maybeSingle: uno,
      then: (bien: (v: { data: Fila[]; error: null }) => unknown, mal?: (e: unknown) => unknown) =>
        Promise.resolve({ data: leer(), error: null }).then(bien, mal),
    };
    return q;
  };
  return { from, rpc: async () => ({ data: false, error: null }) };
}

const TOKEN = 'TNT1-e2eQrDeAccesoDePrueba1';
const AHORA = new Date('2026-09-29T09:55:00.000Z');
const actor: Actor = { uid: 'u1', rol: 'PROPIETARIO', studioId: 'st', origen: 'PANEL', puedeAprobar: true };

function montar(pasaLista: boolean, activa = true) {
  const reserva: Fila = { id: 'res', studio_id: 'st', socio_id: 'soc', sesion_id: 'ses', estado: 'CONFIRMADA', check_in_en: null, creado_en: null, bono_suscripcion_id: null };
  const tablas: Record<string, Fila[]> = {
    studios: [{ id: 'st', control_acceso_qr: true, requiere_checkin_qr: pasaLista, bloquear_reserva_impago: false }],
    sesiones: [{ id: 'ses', studio_id: 'st', inicio: '2026-09-29T10:00:00.000Z', fin: '2026-09-29T11:00:00.000Z', cancelada: false, tipo_clase_id: null, sala_id: null, instructor_id: null }],
    socios_qr_acceso: [{ token_hash: hashTokenQr(TOKEN), studio_id: 'st', socio_id: 'soc', revocado_en: null }],
    socios: [{ id: 'soc', studio_id: 'st', nombre: 'Ana', apellidos: 'Prueba', foto_url: null, activo: activa, borrado_en: null }],
    reservas: [reserva],
  };
  const admin = baseFalsa(tablas) as unknown as Parameters<typeof escanearQr>[0];
  const marcadas: string[] = [];
  let falla = false;
  let aperturas = 0;
  const marcadores: Marcadores = {
    tienePuerta: async () => true,
    abrirPuerta: async () => { aperturas += 1; return 'abierta'; },
    marcar: async (id) => {
      if (falla) return { ok: false, error: 'no se pudo' };
      marcadas.push(id);
      reserva.estado = 'ASISTIDA';
      return { ok: true };
    },
  };
  const leer = async () => {
    const r = await escanearQr(admin, actor, marcadores, { lectura: TOKEN, sesionId: 'ses', ahora: AHORA });
    assert.ok(!('error' in r), JSON.stringify(r));
    return r as RespuestaEscaneo;
  };
  return {
    leer, marcadas,
    abrir: (escaneoId: number) => abrirPuertaTrasEscaneo(admin, actor, marcadores, { escaneoId, ahora: AHORA }),
    aperturas: () => aperturas,
    dejarPasar: (escaneoId: number) => decidirEscaneo(admin, actor, marcadores, { escaneoId, decision: 'DEJAR_PASAR', ahora: AHORA }),
    marcarDesdeLista: () => { reserva.estado = 'ASISTIDA'; },
    /** «Deshacer asistencia» (o quitarla desde la lista): la reserva vuelve a CONFIRMADA. */
    deshacer: () => { reserva.estado = 'CONFIRMADA'; },
    fallar: (v: boolean) => { falla = v; },
  };
}

test('tras «Deshacer asistencia», releer el mismo QR avisa y no vuelve a marcar', async () => {
  const m = montar(true);
  assert.equal((await m.leer()).motivo, 'RESERVA_CONFIRMADA');
  m.deshacer();
  const otra = await m.leer();
  assert.equal(otra.motivo, 'YA_ENTRO');
  assert.ok(otra.yaEntroEn);
  assert.equal(otra.asistenciaMarcada, false);
  assert.deepEqual(m.marcadas, ['res']);
  // Y las siguientes igual: la lectura que avisó no «libera» la reserva.
  assert.equal((await m.leer()).motivo, 'YA_ENTRO');
  assert.deepEqual(m.marcadas, ['res']);
});

test('si la asistencia falló, releer es como se reintenta', async () => {
  const m = montar(true);
  m.fallar(true);
  assert.equal((await m.leer()).errorAsistencia, 'no se pudo');
  m.fallar(false);
  const otra = await m.leer();
  assert.equal(otra.motivo, 'RESERVA_CONFIRMADA');
  assert.equal(otra.asistenciaMarcada, true);
});

test('en una clase que no pasa lista, la segunda lectura avisa', async () => {
  const m = montar(false);
  const primera = await m.leer();
  assert.equal(primera.motivo, 'RESERVA_CONFIRMADA');
  assert.equal(primera.asistenciaAlTerminar, true);
  assert.equal((await m.leer()).motivo, 'YA_ENTRO');
  assert.deepEqual(m.marcadas, []);
});

test('asistencia puesta desde la lista, escaneada y quitada: el QR no la vuelve a poner', async () => {
  const m = montar(true);
  m.marcarDesdeLista();
  assert.equal((await m.leer()).motivo, 'YA_ENTRO');
  m.deshacer();
  assert.equal((await m.leer()).motivo, 'YA_ENTRO');
  assert.deepEqual(m.marcadas, []);
});

test('tras «Dejar pasar», releer dice que ya había entrado en vez de volver a pedir revisión', async () => {
  const m = montar(false, false);
  const primera = await m.leer();
  assert.equal(primera.veredicto, 'REVISAR');
  assert.equal(primera.motivo, 'CLIENTA_DESACTIVADA');
  // Antes de decidir nada, sigue pidiendo revisión.
  assert.equal((await m.leer()).motivo, 'CLIENTA_DESACTIVADA');
  const decision = await m.dejarPasar(primera.escaneoId!);
  assert.ok(!('error' in decision), JSON.stringify(decision));
  const otra = await m.leer();
  assert.equal(otra.motivo, 'YA_ENTRO');
  assert.deepEqual(otra.acciones, []);
  assert.deepEqual(m.marcadas, []);
});

test('sin pasar lista, releer avisa pero la puerta se puede seguir abriendo', async () => {
  const m = montar(false);
  assert.equal((await m.leer()).puerta, 'disponible');
  const otra = await m.leer();
  assert.equal(otra.motivo, 'YA_ENTRO');
  assert.equal(otra.puerta, 'disponible');
  assert.deepEqual(await m.abrir(otra.escaneoId!), { puerta: 'abierta' });
  assert.equal(m.aperturas(), 1);
  assert.deepEqual(m.marcadas, []);
});

test('tras «Deshacer», la relectura ofrece la puerta sin volver a marcar', async () => {
  const m = montar(true);
  await m.leer();
  m.deshacer();
  const otra = await m.leer();
  assert.equal(otra.puerta, 'disponible');
  assert.deepEqual(await m.abrir(otra.escaneoId!), { puerta: 'abierta' });
  assert.deepEqual(m.marcadas, ['res']);
});

test('con la asistencia ya marcada, releer no ofrece ni abre la puerta', async () => {
  const m = montar(true);
  await m.leer();
  const otra = await m.leer();
  assert.equal(otra.motivo, 'YA_ENTRO');
  assert.equal(otra.puerta, 'sin-kisi');
  const r = await m.abrir(otra.escaneoId!);
  assert.equal('error' in r && r.status, 409);
  assert.equal(m.aperturas(), 0);
});

test('una relectura deja de valer para abrir si la asistencia se marca después', async () => {
  const m = montar(false);
  await m.leer();
  const otra = await m.leer();
  m.marcarDesdeLista();
  const r = await m.abrir(otra.escaneoId!);
  assert.equal('error' in r && r.status, 409);
  assert.equal(m.aperturas(), 0);
});
