import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearMarca, kioscoDe, leerMarca, NO_ES_TU_QR, pinValido, probarPin, textoKiosco, textoPuerta, type MarcaKiosco } from './kiosco-reglas.ts';
import type { RespuestaEscaneo } from '../acceso/escanear-servidor.ts';

const CLASE = { id: 'c1', inicio: '2026-01-15T17:30:00Z', fin: '2026-01-15T18:25:00Z', cancelada: false, nombre: 'Reformer', sala: 'Sala 1', instructora: 'Ana' };
const r = (p: Partial<RespuestaEscaneo>) => ({
  veredicto: 'PERMITIDO', motivo: 'RESERVA_CONFIRMADA', alumna: { nombre: 'María García López', foto: null }, clase: CLASE, asistenciaMarcada: true, asistenciaAlTerminar: false, ...p,
}) as RespuestaEscaneo;

test('quien pasa ve su nombre de pila, su clase, la hora del estudio y la sala', () => {
  assert.deepEqual(textoKiosco(r({})), { tono: 'bien', titulo: 'Hola, María', texto: 'Reformer\u00a0· 18:30\u00a0· Sala 1' });
  assert.equal(textoKiosco(r({ alumna: null })).titulo, 'Adelante');
  // Una clase que no pasa lista: se marca sola al terminar.
  assert.equal(textoKiosco(r({ asistenciaMarcada: false, asistenciaAlTerminar: true })).tono, 'bien');
});

test('quien no pasa lee siempre lo mismo: ni el motivo, ni su nombre, ni si es un no o una duda', () => {
  const casos: Partial<RespuestaEscaneo>[] = [
    { veredicto: 'REVISAR', motivo: 'IMPAGO' }, { veredicto: 'REVISAR', motivo: 'PENDIENTE_APROBACION' }, { veredicto: 'REVISAR', motivo: 'CLIENTA_DESACTIVADA' },
    { veredicto: 'REVISAR', motivo: 'ESTADO_A_REVISAR' }, { veredicto: 'DENEGADO', motivo: 'SIN_RESERVA' }, { veredicto: 'DENEGADO', motivo: 'QR_OTRO_ESTUDIO' },
    // Pasa, pero su asistencia no ha quedado registrada.
    { asistenciaMarcada: false, errorAsistencia: 'No se ha podido marcar.' },
  ];
  for (const c of casos) assert.deepEqual(textoKiosco(r(c)), { tono: 'aviso', titulo: 'Pasa por recepción', texto: 'Te atienden en un momento.' }, JSON.stringify(c));
});

test('ya había entrado y dos clases a la vez tienen su propio texto, sin datos de nadie', () => {
  for (const motivo of ['YA_ENTRO', 'VARIAS_CLASES'] as const) {
    const t = textoKiosco(r({ motivo, veredicto: motivo === 'YA_ENTRO' ? 'PERMITIDO' : 'REVISAR' }));
    assert.equal(t.tono, 'aviso');
    assert.doesNotMatch(`${t.titulo} ${t.texto}`, /María|Reformer/);
  }
});

test('si el equipo le quitó la asistencia, su QR no la da por apuntada: va a recepción', () => {
  for (const motivo of ['RESERVA_CONFIRMADA', 'YA_ENTRO'] as const) {
    assert.equal(textoKiosco(r({ motivo, veredicto: 'PERMITIDO', asistenciaMarcada: false, porMarcar: true })).titulo, 'Pasa por recepción');
  }
});

test('la puerta nunca enseña el texto de un fallo, ni que el estudio está cerrado', () => {
  const p = { cerrado: false, qrAcceso: true, enLinea: true, sinCamara: false, error: null };
  assert.equal(textoPuerta(p).titulo, 'Enseña tu QR');
  assert.deepEqual(textoPuerta({ ...p, error: NO_ES_TU_QR }), { titulo: 'Enseña tu QR', texto: NO_ES_TU_QR });
  const neutro = { titulo: 'Pasa por recepción', texto: 'Te atienden en un momento.' };
  for (const c of [{ cerrado: true }, { cerrado: true, enLinea: false }, { sinCamara: true }, { error: 'Este estudio tiene cerrado el acceso a Tentare.' }]) {
    assert.deepEqual(textoPuerta({ ...p, ...c }), neutro, JSON.stringify(c));
  }
  assert.equal(textoPuerta({ ...p, enLinea: false }).texto, 'Ahora no hay conexión.');
  assert.equal(textoPuerta({ ...p, qrAcceso: false }).titulo, 'Pasa por recepción');
});

test('el PIN: cuatro cifras; no se guarda escrito y solo sale el bueno', async () => {
  assert.ok(pinValido('0420'));
  for (const p of ['', '123', '12345', '12a4', ' 123']) assert.equal(pinValido(p), false, p);
  const m = await crearMarca('u1', '0420');
  assert.deepEqual(Object.keys(m).sort(), ['fallos', 'hash', 'hasta', 'sal', 'userId']);
  assert.match(m.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(await probarPin(m, '0420', 0), { ok: true });
  const mal = await probarPin(m, '1111', 0);
  assert.ok(!mal.ok && mal.marca.fallos === 1 && mal.error === 'Ese no es el PIN.');
});

test('cinco fallos seguidos hacen esperar, también con el PIN bueno; después se puede otra vez', async () => {
  let m: MarcaKiosco = await crearMarca('u1', '0420');
  for (let i = 0; i < 5; i++) {
    const x = await probarPin(m, '9999', 1_000);
    assert.ok(!x.ok);
    m = x.marca;
  }
  const pronto = await probarPin(m, '0420', 11_000);
  assert.ok(!pronto.ok);
  assert.match(pronto.error, /en 20 segundos/);
  assert.deepEqual(await probarPin(m, '0420', 31_001), { ok: true });
  // El reloj del dispositivo atrasado un día no deja el kiosco cerrado un día.
  const atrasado = await probarPin({ ...m, hasta: 86_400_000 }, '0420', 0);
  assert.ok(!atrasado.ok && atrasado.marca.hasta === 30_000);
});

test('una marca rota o a medias no cuenta', async () => {
  for (const crudo of [null, '', '{', 'null', '{"userId":"u1"}']) assert.equal(leerMarca(crudo), null);
  const m = await crearMarca('u1', '0420');
  assert.deepEqual(leerMarca(JSON.stringify(m)), m);
});

test('el kiosco es de quien lo encendió: el de otra cuenta no cuenta, y sin saber quién está dentro se da por puesto', async () => {
  const marca = await crearMarca('u-ana', '0420');
  assert.equal(kioscoDe(marca, 'u-ana'), true);
  assert.equal(kioscoDe(marca, 'u-eva'), false);
  assert.equal(kioscoDe(marca, null), true);
  assert.equal(kioscoDe(null, 'u-ana'), false);
});
