import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abrirPuertaTrasEscaneo, decidirEscaneo, escanearQr, type Actor, type Marcadores, type RespuestaEscaneo } from './escanear-servidor.ts';
import { hashTokenQr } from './qr-token.ts';

// El lector contra una base en memoria: lo que se prueba es qué pasa al releer un QR ya admitido.

type Fila = Record<string, unknown>;

/** Lo justo del cliente de Supabase que usa `escanearQr`. */
function baseFalsa(tablas: Record<string, Fila[]>, roto = { historial: false, impago: false }) {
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
        Promise.resolve(roto.historial && tabla === 'accesos_escaneos'
          ? { data: null as unknown as Fila[], error: { message: 'sin historial' } as unknown as null }
          : { data: leer(), error: null }).then(bien, mal),
    };
    return q;
  };
  return { from, rpc: async () => ({ data: roto.impago, error: null }) };
}

const TOKEN = 'TNT1-e2eQrDeAccesoDePrueba1';
const AHORA = new Date('2026-09-29T09:55:00.000Z');
const actor: Actor = { uid: 'u1', rol: 'PROPIETARIO', studioId: 'st', origen: 'PANEL', puedeAprobar: true };

function montar(pasaLista: boolean, activa = true) {
  const reserva: Fila = { id: 'res', studio_id: 'st', socio_id: 'soc', sesion_id: 'ses', estado: 'CONFIRMADA', check_in_en: null, creado_en: null, bono_suscripcion_id: null, asistencia_correccion: null };
  const tablas: Record<string, Fila[]> = {
    studios: [{ id: 'st', control_acceso_qr: true, requiere_checkin_qr: pasaLista, bloquear_reserva_impago: false }],
    sesiones: [{ id: 'ses', studio_id: 'st', inicio: '2026-09-29T10:00:00.000Z', fin: '2026-09-29T11:00:00.000Z', cancelada: false, tipo_clase_id: null, sala_id: null, instructor_id: null }],
    socios_qr_acceso: [{ token_hash: hashTokenQr(TOKEN), studio_id: 'st', socio_id: 'soc', revocado_en: null }],
    socios: [{ id: 'soc', studio_id: 'st', nombre: 'Ana', apellidos: 'Prueba', foto_url: null, activo: activa, borrado_en: null }],
    reservas: [reserva],
  };
  const roto = { historial: false, impago: false, puerta: false };
  const admin = baseFalsa(tablas, roto) as unknown as Parameters<typeof escanearQr>[0];
  const marcadas: string[] = [];
  const respetadas: (boolean | undefined)[] = [];
  let falla = false;
  let aperturas = 0;
  const marcadores: Marcadores = {
    tienePuerta: async () => true,
    abrirPuerta: async () => { if (roto.puerta) return 'fallo'; aperturas += 1; return 'abierta'; },
    marcar: async (id, respeta) => {
      if (falla) return { ok: false, error: 'no se pudo' };
      marcadas.push(id);
      respetadas.push(respeta);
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
    leer, marcadas, respetadas,
    abrir: (escaneoId: number, como: Partial<Actor> = {}, ahora: Date = AHORA) =>
      abrirPuertaTrasEscaneo(admin, { ...actor, ...como }, marcadores, { escaneoId, ahora }),
    roto, tablas,
    aperturas: () => aperturas,
    dejarPasar: (escaneoId: number) => decidirEscaneo(admin, actor, marcadores, { escaneoId, decision: 'DEJAR_PASAR', ahora: AHORA }),
    marcarDesdeLista: () => { reserva.estado = 'ASISTIDA'; },
    /** «Deshacer asistencia» (o quitarla desde la lista): la reserva vuelve a CONFIRMADA. */
    deshacer: () => { reserva.estado = 'CONFIRMADA'; reserva.asistencia_correccion = 'ASISTENCIA_QUITADA'; },
    fallar: (v: boolean) => { falla = v; },
  };
}

const estadoDe = async (p: Promise<object>) => { const r = await p; return 'error' in r ? (r as { status: number }).status : 200; };

test('tras «Deshacer asistencia», releer el mismo QR avisa y no vuelve a marcar', async () => {
  const m = montar(true);
  assert.equal((await m.leer()).motivo, 'RESERVA_CONFIRMADA');
  m.deshacer();
  const otra = await m.leer();
  assert.equal(otra.motivo, 'YA_ENTRO');
  assert.ok(otra.yaEntroEn);
  assert.equal(otra.asistenciaMarcada, false);
  assert.equal(otra.porMarcar, true);
  assert.deepEqual(m.marcadas, ['res']);
  // La primera la marcó la lectura sola: se le dice al que marca, para que no reponga lo que alguien quite.
  assert.deepEqual(m.respetadas, [true]);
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

test('marcada a mano y quitada sin haberla escaneado nunca: el QR tampoco la marca solo, ofrece confirmarlo', async () => {
  for (const pasaLista of [true, false]) {
    const m = montar(pasaLista);
    m.marcarDesdeLista();
    m.deshacer();
    for (let vez = 0; vez < 3; vez += 1) {
      const r = await m.leer();
      assert.equal(r.veredicto, 'PERMITIDO');
      assert.equal(r.porMarcar, true);
      assert.equal(r.asistenciaMarcada, false);
      assert.equal(r.asistenciaAlTerminar, false, 'no promete que se marcará sola');
    }
    assert.deepEqual(m.marcadas, []);
  }
});

test('sin haber quitado nada no se ofrece «Marcar asistencia»; con un impago tras quitarla, se marca desde la lista', async () => {
  const m = montar(true);
  assert.equal((await m.leer()).porMarcar, undefined);
  assert.equal((await m.leer()).porMarcar, undefined);
  m.deshacer();
  m.tablas.studios[0].bloquear_reserva_impago = true;
  m.roto.impago = true;
  const r = await m.leer();
  assert.equal(r.motivo, 'YA_ENTRO');
  assert.equal(r.porMarcar, undefined);
});

test('«Dejar pasar» con una asistencia quitada deja entrar sin reponerla y ofrece confirmarlo', async () => {
  for (const pasaLista of [true, false]) {
    const m = montar(pasaLista, false);
    m.marcarDesdeLista();
    m.deshacer();
    const primera = await m.leer();
    assert.equal(primera.veredicto, 'REVISAR');
    assert.equal(primera.porMarcar, undefined);
    const d = await m.dejarPasar(primera.escaneoId!);
    assert.ok(!('error' in d), JSON.stringify(d));
    assert.equal(d.veredicto, 'PERMITIDO');
    assert.equal(d.asistenciaMarcada, false);
    assert.equal(d.asistenciaAlTerminar, false);
    assert.equal(d.porMarcar, true);
    assert.deepEqual(m.marcadas, []);
  }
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
  // Iba a pedir revisión: releer no da la puerta que antes exigía decidir.
  assert.equal(otra.puerta, 'sin-kisi');
  assert.equal(await estadoDe(m.abrir(otra.escaneoId!)), 409);
  assert.equal(m.aperturas(), 0);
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

test('quien repone la asistencia conserva la puerta; otra persona, o una reposición anterior a la lectura, no', async () => {
  const apuntar = (m: ReturnType<typeof montar>, actor_uid: string, ocurrido_en: string) => {
    (m.tablas.auditoria_estudio ??= []).push({ studio_id: 'st', tabla: 'reservas', fila_id: 'res', actor_uid, ocurrido_en, contexto: { accion: 'ASISTENCIA_REPUESTA' } });
  };
  const releida = async () => {
    const m = montar(true);
    await m.leer();
    m.deshacer();
    const r = await m.leer();
    assert.equal(r.porMarcar, true);
    assert.equal(r.puerta, 'disponible');
    m.marcarDesdeLista();
    return { m, id: r.escaneoId! };
  };

  const suya = await releida();
  apuntar(suya.m, 'u1', '2026-09-29T09:54:00.000Z');
  assert.deepEqual(await suya.m.abrir(suya.id), { puerta: 'abierta' });
  assert.equal(await estadoDe(suya.m.abrir(suya.id, { uid: 'otra' })), 409);
  assert.equal(suya.m.aperturas(), 1);

  // Una reposición anterior a esta lectura no cuenta.
  const vieja = await releida();
  apuntar(vieja.m, 'u1', '2026-09-29T09:00:00.000Z');
  assert.equal(await estadoDe(vieja.m.abrir(vieja.id)), 409);
  assert.equal(vieja.m.aperturas(), 0);
});

test('admitida y después desactivada o impagada: releer no ofrece la puerta', async () => {
  const m = montar(false);
  await m.leer();
  m.tablas.socios[0].activo = false;
  const otra = await m.leer();
  assert.equal(otra.motivo, 'YA_ENTRO');
  assert.equal(otra.puerta, 'sin-kisi');
  assert.equal(await estadoDe(m.abrir(otra.escaneoId!)), 409);
});

test('la relectura se comprueba de nuevo al abrir: clase, ficha e impago', async () => {
  const casos: ((m: ReturnType<typeof montar>) => void)[] = [
    (m) => { m.tablas.sesiones[0].cancelada = true; },
    (m) => { m.tablas.sesiones[0].fin = '2026-09-29T09:54:00.000Z'; },
    (m) => { m.tablas.socios[0].activo = false; },
    (m) => { m.tablas.studios[0].bloquear_reserva_impago = true; m.roto.impago = true; },
  ];
  for (const estropear of casos) {
    const m = montar(false);
    await m.leer();
    const otra = await m.leer();
    assert.equal(otra.puerta, 'disponible');
    estropear(m);
    assert.equal(await estadoDe(m.abrir(otra.escaneoId!)), 409);
    assert.equal(m.aperturas(), 0);
  }
});

test('la puerta no se abre desde la app de la instructora, desde otro estudio ni pasados diez minutos', async () => {
  const m = montar(false);
  const { escaneoId } = await m.leer();
  assert.equal(await estadoDe(m.abrir(escaneoId!, { instructorId: 'ins' })), 403);
  assert.equal(await estadoDe(m.abrir(escaneoId!, { studioId: 'otro' })), 404);
  assert.equal(await estadoDe(m.abrir(escaneoId!, {}, new Date('2026-09-29T10:05:00.000Z'))), 409);
  assert.equal(m.aperturas(), 0);
});

test('si la puerta falla, se reintenta con el mismo escaneo', async () => {
  const m = montar(false);
  const { escaneoId } = await m.leer();
  m.roto.puerta = true;
  assert.deepEqual(await m.abrir(escaneoId!), { puerta: 'fallo' });
  m.roto.puerta = false;
  assert.deepEqual(await m.abrir(escaneoId!), { puerta: 'abierta' });
});

test('sin historial no se cierra la puerta a nadie: se lee como la primera vez', async () => {
  const m = montar(false);
  await m.leer();
  m.roto.historial = true;
  const otra = await m.leer();
  assert.equal(otra.motivo, 'RESERVA_CONFIRMADA');
  assert.equal(otra.puerta, 'disponible');
});
