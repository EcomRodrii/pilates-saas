import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  decidirEnvio, invitarAClase, listaInvitacion, motivoNoInvitable, topeInvitaciones, TOPE_INVITACIONES_POR_CLASE, TEXTO_MOTIVO,
  type ContextoClienta, type InvitacionExistente, type PuertoInvitar,
} from './llenar-clases.ts';
import type { EvaluacionAfinidad } from '../decision/senales.ts';
import { mensajeParaSocia } from '../decision/mensajes-socia.ts';
import { conReintento, detalleDeEnvio, eventoInvitacion } from '../inngest/decision-ids.ts';
import { CATEGORIA_DE_TIPO } from '../decision/autonomia.ts';
import { medirOutcome, ventanaDiasDe, type SenalMedicion } from '../decision/outcomes.ts';

// Datos ficticios: ninguna clienta real.
function ev(socioId: string, afinidad: number, excluida: EvaluacionAfinidad['excluida'] = null): EvaluacionAfinidad {
  return { socioId, nombre: `Clienta ${socioId}`, afinidad, motivo: 'suele venir a esta hora', excluida };
}

const OK: ContextoClienta = {
  codigoReserva: null, email: 'clienta@example.test', consentimientoVigente: true, correoRoto: false, noContactar: false, ultimoMensajeHaceDias: null,
};

test('topeInvitaciones: el doble de las plazas libres, como mucho 25, y ninguna sin plazas', () => {
  assert.equal(topeInvitaciones(3), 6);
  assert.equal(topeInvitaciones(20), TOPE_INVITACIONES_POR_CLASE);
  assert.equal(topeInvitaciones(0), 0);
  assert.equal(topeInvitaciones(-2), 0);
  assert.equal(topeInvitaciones(Number.NaN), 0);
  assert.equal(topeInvitaciones(2.9), 4);
});

test('motivoNoInvitable: primero lo que impide reservar, luego el canal y el permiso, al final la frecuencia', () => {
  assert.equal(motivoNoInvitable(ev('a', 1, 'ya-reservada'), OK, 7), 'ya-reservada');
  assert.equal(motivoNoInvitable(ev('a', 1, 'sin-plan'), OK, 7), 'sin-plan');
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, codigoReserva: 'en-pausa' }, 7), 'en-pausa');
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, codigoReserva: 'impago' }, 7), 'impago');
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, codigoReserva: 'conflicto-horario' }, 7), 'no-puede-reservar');
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, codigoReserva: 'aforo-lleno' }, 7), 'clase-llena');
  // Quien se opuso al perfilado o está marcada para no escribirle, nunca.
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, noContactar: true }, 7), 'no-contactar');
  // Sin email Y sin permiso: lo primero que hay que arreglar es el email.
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, email: null, consentimientoVigente: false }, 7), 'sin-email');
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, correoRoto: true }, 7), 'correo-roto');
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, consentimientoVigente: false }, 7), 'sin-consentimiento');
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, ultimoMensajeHaceDias: 3 }, 7), 'contactada-hace-poco');
  assert.equal(motivoNoInvitable(ev('a', 1), { ...OK, ultimoMensajeHaceDias: 7 }, 7), null);
  assert.equal(motivoNoInvitable(ev('a', 1), OK, 7), null);
});

test('motivoNoInvitable: sin poder leer su contexto no se invita', () => {
  assert.equal(motivoNoInvitable(ev('a', 1), undefined, 7), 'no-puede-reservar');
});

test('listaInvitacion: por afinidad, hasta el tope, y cada excluida con su motivo', () => {
  const evs = [ev('baja', 0.3), ev('alta', 0.9), ev('media', 0.6), ev('reservada', 0.95, 'ya-reservada'), ev('sinPermiso', 0.8)];
  const ctx = new Map<string, ContextoClienta>([
    ['baja', OK], ['alta', OK], ['media', OK], ['reservada', OK], ['sinPermiso', { ...OK, consentimientoVigente: false }],
  ]);
  const l = listaInvitacion(evs, ctx, { plazasLibres: 1, diasEntreMensajes: 7 });
  assert.equal(l.tope, 2);
  assert.deepEqual(l.invitables.map(c => c.socioId), ['alta', 'media']);
  assert.deepEqual(l.fueraDelTope.map(c => c.socioId), ['baja']);
  assert.deepEqual(l.noInvitables.map(c => [c.socioId, c.noInvitable]), [['reservada', 'ya-reservada'], ['sinPermiso', 'sin-consentimiento']]);
});

test('listaInvitacion: una clase sin plazas libres no invita a nadie', () => {
  const l = listaInvitacion([ev('a', 0.9)], new Map([['a', OK]]), { plazasLibres: 0, diasEntreMensajes: 7 });
  assert.equal(l.invitables.length, 0);
  assert.equal(l.fueraDelTope.length, 1);
});

test('TEXTO_MOTIVO: cada motivo tiene su explicación', () => {
  for (const t of Object.values(TEXTO_MOTIVO)) assert.ok(t.length > 0);
});

test('listaInvitacion: las que ya se invitaron cuentan para el tope y no se repiten; la que no salió no gasta', () => {
  const ctx = new Map([['a', OK], ['b', OK], ['c', OK]]);
  const lista = (cuenta: boolean) => listaInvitacion([ev('a', 0.9), ev('b', 0.8), ev('c', 0.7)], ctx, {
    plazasLibres: 1, diasEntreMensajes: 7, yaInvitadas: new Map([['a', { id: 'r', sinCerrar: false, cuenta }]]),
  });
  assert.deepEqual(lista(false).invitables.map(c => c.socioId), ['b', 'c']);
  const l = lista(true);
  assert.equal(l.tope, 1);
  assert.deepEqual(l.invitables.map(c => c.socioId), ['b']);
  assert.deepEqual(l.noInvitables.map(c => [c.socioId, c.noInvitable]), [['a', 'ya-invitada']]);
});

// ── Simulación (sin Supabase ni correo: un almacén en memoria) ───────────────
// Lo mismo contra Postgres de verdad: supabase/tests/llenar-clases-invitaciones.test.ts.

function simulacion(inicial: { plazas: number | null; contexto: Record<string, ContextoClienta> }) {
  const estado = {
    plazas: inicial.plazas, contexto: new Map(Object.entries(inicial.contexto)),
    filas: new Map<string, InvitacionExistente>(), correos: [] as string[],
  };
  const puerto: PuertoInvitar = {
    plazasLibres: async () => estado.plazas,
    invitaciones: async () => new Map(estado.filas),
    contexto: async (ids) => new Map(ids.flatMap(id => (estado.contexto.has(id) ? [[id, estado.contexto.get(id)!]] : []))),
    // Como `crear_invitacion_clase`: una por clienta en el estado que sea, y el tope.
    crear: async (socioId, tope) => {
      if (estado.filas.has(socioId)) return { codigo: 'YA_INVITADA', id: '' };
      if (estado.filas.size >= tope) return { codigo: 'TOPE', id: '' };
      const id = `rec-${socioId}`;
      estado.filas.set(socioId, { id, sinCerrar: true, cuenta: true });
      return { codigo: 'CREADA', id };
    },
  };
  // Como el ejecutor: solo una APROBADA, y todo se vuelve a leer antes del correo.
  const ejecutar = (socioId: string) => {
    const fila = estado.filas.get(socioId);
    if (!fila?.sinCerrar) return 'nada';
    const motivo = decidirEnvio({ plazasLibres: estado.plazas, contexto: estado.contexto.get(socioId) }, 7);
    if (!motivo) estado.correos.push(socioId);
    estado.filas.set(socioId, { ...fila, sinCerrar: false, cuenta: !motivo });
    return motivo ?? 'enviada';
  };
  return { estado, puerto, ejecutar };
}

test('simulación · consentimiento: sin permiso no se crea; retirado entre «Invitar» y el correo, no sale', async () => {
  const { estado, puerto, ejecutar } = simulacion({ plazas: 3, contexto: { a: OK, b: { ...OK, consentimientoVigente: false }, c: OK } });
  const r = await invitarAClase(puerto, { socioIds: ['a', 'b', 'c'], diasEntreMensajes: 7 });
  assert.deepEqual(r.enCola.map(x => x.socioId), ['a', 'c']);
  assert.deepEqual(r.noEnviadas, [{ socioId: 'b', motivo: 'sin-consentimiento' }]);
  estado.contexto.set('c', { ...OK, consentimientoVigente: false });
  assert.equal(ejecutar('a'), 'enviada');
  assert.equal(ejecutar('c'), 'sin-consentimiento');
  assert.deepEqual(estado.correos, ['a']);
});

test('simulación · aforo en el último instante: la clase se llena entre dos correos y el segundo no sale', async () => {
  const { estado, puerto, ejecutar } = simulacion({ plazas: 1, contexto: { a: OK, b: OK } });
  await invitarAClase(puerto, { socioIds: ['a', 'b'], diasEntreMensajes: 7 });
  assert.equal(ejecutar('a'), 'enviada');
  estado.plazas = 0;
  assert.equal(ejecutar('b'), 'clase-llena');
  assert.deepEqual(estado.correos, ['a']);
});

test('simulación · la clase se cancela o ya no se puede reservar: no se crea ni sale ninguna', async () => {
  const cancelada = simulacion({ plazas: null, contexto: { a: OK } });
  assert.deepEqual((await invitarAClase(cancelada.puerto, { socioIds: ['a'], diasEntreMensajes: 7 })).noEnviadas, [{ socioId: 'a', motivo: 'clase-no-disponible' }]);
  const luego = simulacion({ plazas: 2, contexto: { a: OK } });
  await invitarAClase(luego.puerto, { socioIds: ['a'], diasEntreMensajes: 7 });
  luego.estado.plazas = null;
  assert.equal(luego.ejecutar('a'), 'clase-no-disponible');
  assert.deepEqual(luego.estado.correos, []);
});

test('simulación · tope: con 1 plaza libre, 2 invitaciones en total aunque se pulse varias veces', async () => {
  const { estado, puerto } = simulacion({ plazas: 1, contexto: { a: OK, b: OK, c: OK, d: OK } });
  const r1 = await invitarAClase(puerto, { socioIds: ['a', 'b', 'c'], diasEntreMensajes: 7 });
  assert.deepEqual(r1.noEnviadas, [{ socioId: 'c', motivo: 'tope' }]);
  const r2 = await invitarAClase(puerto, { socioIds: ['d'], diasEntreMensajes: 7 });
  assert.deepEqual(r2, { enCola: [], noEnviadas: [{ socioId: 'd', motivo: 'tope' }] });
  assert.equal(estado.filas.size, 2);
});

test('simulación · reintento: doble clic, aviso perdido y aviso repetido dejan un solo correo', async () => {
  const { estado, puerto, ejecutar } = simulacion({ plazas: 3, contexto: { a: OK } });
  const opciones = { socioIds: ['a', 'a'], diasEntreMensajes: 7 };
  await Promise.all([invitarAClase(puerto, opciones), invitarAClase(puerto, opciones)]);
  assert.equal(estado.filas.size, 1);
  // El aviso al ejecutor se perdió: al volver a pulsar sale otra vez con el MISMO id, sin crear otra.
  const otra = await invitarAClase(puerto, opciones);
  assert.deepEqual(otra, { enCola: [{ socioId: 'a', recomendacionId: 'rec-a' }], noEnviadas: [] });
  assert.equal(ejecutar('a'), 'enviada');
  assert.equal(ejecutar('a'), 'nada');
  // Ya cerrada, no hay otra invitación para esta clase.
  assert.deepEqual(await invitarAClase(puerto, opciones), { enCola: [], noEnviadas: [{ socioId: 'a', motivo: 'ya-invitada' }] });
  assert.deepEqual(estado.correos, ['a']);
});

test('simulación · si una lectura falla, no se crea ninguna', async () => {
  const falla = async () => { throw new Error('sin conexión'); };
  for (const roto of ['plazasLibres', 'invitaciones', 'contexto'] as const) {
    const { estado, puerto } = simulacion({ plazas: 3, contexto: { a: OK } });
    await assert.rejects(invitarAClase({ ...puerto, [roto]: falla }, { socioIds: ['a'], diasEntreMensajes: 7 }), /sin conexión/, roto);
    assert.equal(estado.filas.size, 0, roto);
  }
});

test('simulación · si falla crear la segunda, la primera (ya creada) vuelve en la cola para mandarla', async () => {
  const { puerto } = simulacion({ plazas: 3, contexto: { a: OK, b: OK, c: OK } });
  const r = await invitarAClase({
    ...puerto, crear: async (id, tope) => { if (id === 'b') throw new Error('sin conexión'); return puerto.crear(id, tope); },
  }, { socioIds: ['a', 'b', 'c'], diasEntreMensajes: 7 });
  assert.deepEqual(r.enCola, [{ socioId: 'a', recomendacionId: 'rec-a' }]);
  assert.match(String(r.error), /sin conexión/);
});

// ── El mensaje, la categoría y la medición ───────────────────────────────────

test('INVITAR_A_CLASE: es una oferta, dice qué clase y cuándo, y sin esos datos no hay mensaje', () => {
  const m = mensajeParaSocia('INVITAR_A_CLASE', { nombre: 'Lucía', clase: 'Reformer', cuando: 'martes, 22 de diciembre a las 18:00' }, 'Estudio Ficticio');
  assert.equal(m?.comercial, true);
  assert.equal(m?.asunto, '¿Te apuntas a Reformer, Lucía?');
  assert.match(m?.cuerpo ?? '', /Hay sitio en Reformer el martes, 22 de diciembre a las 18:00 en Estudio Ficticio/);
  assert.equal(mensajeParaSocia('INVITAR_A_CLASE', { nombre: 'Lucía', clase: 'Reformer' }, 'E'), null);
  assert.equal(mensajeParaSocia('INVITAR_A_CLASE', { nombre: 'Lucía', cuando: 'martes' }, 'E'), null);
  assert.equal(CATEGORIA_DE_TIPO.INVITAR_A_CLASE, 'INVITAR_CLASES');
});

test('INVITAR_A_CLASE se mide por si reservó ESA clase; no contestar no es un mal resultado', () => {
  const base: SenalMedicion = {
    reservaAsistidaPosterior: true, suscripcionCancelada: false, suscripcionRenovada: false, plazasLibresFinales: null,
    plazasVendidasTrasLaAccion: 0, recibosCobrados: 0, recibosTotal: 0, importeCobradoEur: 0, precioMensualPlanEur: null,
  };
  assert.equal(medirOutcome('INVITAR_A_CLASE', { ...base, reservoLaClase: true }).outcome, 'POSITIVO');
  assert.equal(medirOutcome('INVITAR_A_CLASE', base).outcome, 'NEUTRO');
  assert.equal(ventanaDiasDe('INVITAR_A_CLASE'), 16);
});

// ── Atado al código que manda de verdad ──────────────────────────────────────

const leer = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('el ejecutor vuelve a comprobar la invitación antes de Resend, sin IA y con clave de idempotencia', () => {
  const src = leer('lib/inngest/decision.ts');
  const i = src.indexOf('async function ejecutarEnvioEmail(');
  const cuerpo = src.slice(i, src.indexOf('\n}\n', i));
  const comprueba = cuerpo.indexOf('comprobarInvitacionAlEnviar(');
  assert.ok(comprueba > 0 && comprueba < cuerpo.indexOf('resend.emails.send('), 'se comprueba antes de enviar');
  assert.match(cuerpo, /if \(invitacion && invitacion\.motivo !== null\) return \{ ok: false, codigo: 'INVITACION_NO_SALE'/);
  assert.match(cuerpo, /conIA: conIA && !invitacion/);
  assert.match(cuerpo, /idempotencyKey: r\.id/);
});

test('el aviso lleva id estable, es el evento del ejecutor, y el barrido diario repite el que no llegó', () => {
  assert.deepEqual(eventoInvitacion('rec-1'), eventoInvitacion('rec-1'));
  assert.equal(eventoInvitacion('rec-1').id, 'invitar-clase-rec-1');
  assert.ok(leer('lib/inngest/client.ts').includes(`DECISION_APPROVED: '${eventoInvitacion('x').name}'`));
  const src = leer('lib/inngest/decision.ts');
  assert.match(src, /\.eq\('tipo', 'INVITAR_A_CLASE'\)\.eq\('estado', 'APROBADA'\)/);
  assert.match(src, /sinCerrar\.map\(eventoInvitacion\)/);
});

test('una invitación que no sale en un reintento no se da por no enviada', () => {
  const no = { ok: false, codigo: 'INVITACION_NO_SALE', motivoInvitacion: 'ya-reservada' } as const;
  assert.equal(conReintento(no, 'INVITAR_A_CLASE', 0).trasReintento, undefined);
  assert.equal(conReintento(no, 'RECUPERAR_SOCIA', 1).trasReintento, undefined);
  assert.equal(conReintento({ ok: true, codigo: 'EMAIL_ENVIADO' }, 'INVITAR_A_CLASE', 1).trasReintento, undefined);
  assert.match(detalleDeEnvio(conReintento(no, 'INVITAR_A_CLASE', 1), null), /No se sabe si/);
  const src = leer('lib/inngest/decision.ts');
  assert.match(src, /conReintento\(e, control\.tipo, attempt\)/);
  assert.match(src, /e\.trasReintento \? \{ incierto: true as const \}/);
});

test('las reglas de reserva se leen en estricto: un fallo no se convierte en «ventana abierta» ni en 7 días', () => {
  const admin = leer('lib/db/supabase-data-admin.ts');
  const fn = admin.slice(admin.indexOf('export async function reglasParaInvitar('), admin.indexOf('function ventanaCerrada('));
  assert.match(fn, /cargarPoliticaEstudio\(admin, p\.studioId, true\)/);
  assert.match(fn, /cargarReglasReservaTipoClase\(admin, p\.studioId, p\.tipoClaseId, true\)/);
  const srv = leer('lib/crecimiento/llenar-clases-servidor.ts');
  assert.match(srv, /reglasParaInvitar\(/);
  assert.match(srv, /cierreAperturaSuave\(/);
  assert.match(srv, /estricto: true/);
  assert.doesNotMatch(leer('app/api/rendimiento/llenar-clases/[sesionId]/route.ts'), /dbGetAutonomiaConfig/);
});

test('la ruta: solo PROPIETARIO y con plan, en GET y en POST, y el estudio sale de la sesión', () => {
  const src = leer('app/api/rendimiento/llenar-clases/[sesionId]/route.ts');
  const autorizar = src.slice(src.indexOf('async function autorizar('), src.indexOf('const NO_GUARDAR'));
  assert.ok(autorizar.indexOf("sesion.rol !== 'PROPIETARIO'") < autorizar.indexOf('bloqueoPorPlan(sesion.studioId)'));
  for (const metodo of ['GET', 'POST']) {
    assert.match(src, new RegExp(`export async function ${metodo}\\([^\\n]*\\n  const a = await autorizar\\(req\\);\\n  if \\(a\\.error\\) return a\\.error;`), metodo);
  }
  assert.doesNotMatch(src, /cuerpo\??\.studioId|searchParams/);
});
