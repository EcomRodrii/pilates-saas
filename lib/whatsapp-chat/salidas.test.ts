import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enviarUnaVez, type AlmacenSalidas, type ReservaSalida, type ResultadoSalida } from './salidas.ts';

/** Misma semántica que `reservar_salida_whatsapp` (la real se prueba contra Postgres en supabase/tests). */
function almacenEnMemoria() {
  const filas = new Map<string, { estado: string; clase: string | null; token: string; intentos: number; reservadoMs: number }>();
  let ahora = 0;
  const a: AlmacenSalidas & { filas: typeof filas; avanzar(ms: number): void } = {
    filas,
    avanzar: (ms) => { ahora += ms; },
    async reservar(clave, token): Promise<ReservaSalida> {
      const f = filas.get(clave);
      if (!f) { filas.set(clave, { estado: 'RESERVADO', clase: null, token, intentos: 1, reservadoMs: ahora }); return 'RESERVADO'; }
      if (f.estado === 'ENVIADO') return 'YA_ENVIADO';
      if (f.estado === 'INCIERTO') return 'INCIERTO';
      if (f.estado === 'RESERVADO') {
        if (ahora - f.reservadoMs < 5 * 60_000) return 'EN_CURSO';
        f.estado = 'INCIERTO'; f.clase = 'INCIERTO'; return 'INCIERTO';
      }
      if (f.clase === 'RECUPERABLE') {
        if (f.intentos >= 3) return 'AGOTADO';
        Object.assign(f, { estado: 'RESERVADO', clase: null, intentos: f.intentos + 1, token, reservadoMs: ahora }); return 'RESERVADO';
      }
      return 'DEFINITIVO';
    },
    async registrar(clave, token, r: ResultadoSalida) {
      const f = filas.get(clave);
      if (!f || f.token !== token || !(f.estado === 'RESERVADO' || (f.estado === 'INCIERTO' && r.estado === 'ENVIADO'))) return false;
      f.estado = r.estado; f.clase = r.estado === 'ENVIADO' ? null : r.clase; return true;
    },
  };
  return a;
}

test('un envío correcto sale una vez; repetirlo (reentrega del webhook) no vuelve a llamar a Meta', async () => {
  const a = almacenEnMemoria(); let llamadas = 0;
  const enviar = async () => { llamadas++; return { ok: true as const, id: 'wamid.1' }; };
  assert.deepEqual(await enviarUnaVez(a, 'msg:1:0', 't1', enviar), { tipo: 'enviado', id: 'wamid.1' });
  assert.deepEqual(await enviarUnaVez(a, 'msg:1:0', 't2', enviar), { tipo: 'omitido', motivo: 'YA_ENVIADO' });
  assert.equal(llamadas, 1);
});

test('timeout con la llamada en vuelo: queda INCIERTO y NO se reenvía a ciegas, ni en el reintento ni más tarde', async () => {
  const a = almacenEnMemoria(); let llamadas = 0;
  const caeConTimeout = async () => { llamadas++; return { ok: false as const, error: 'timeout', clase: 'INCIERTO' as const }; };
  const r1 = await enviarUnaVez(a, 'pago:7:resultado', 't1', caeConTimeout);
  assert.equal(r1.tipo, 'fallido');
  const r2 = await enviarUnaVez(a, 'pago:7:resultado', 't2', async () => { llamadas++; return { ok: true as const, id: 'x' }; });
  assert.deepEqual(r2, { tipo: 'omitido', motivo: 'INCIERTO' });
  a.avanzar(24 * 3_600_000);
  assert.deepEqual(await enviarUnaVez(a, 'pago:7:resultado', 't3', async () => { llamadas++; return { ok: true as const, id: 'x' }; }), { tipo: 'omitido', motivo: 'INCIERTO' });
  assert.equal(llamadas, 1);
});

test('una excepción al enviar (sin saber si salió) es INCIERTO, no «falló»', async () => {
  const a = almacenEnMemoria(); let llamadas = 0;
  const r = await enviarUnaVez(a, 'c', 't1', async () => { llamadas++; throw new Error('socket hang up'); });
  assert.equal(r.tipo === 'fallido' && r.clase, 'INCIERTO');
  assert.equal((await enviarUnaVez(a, 'c', 't2', async () => { llamadas++; return { ok: true as const, id: 'z' }; })).tipo, 'omitido');
  assert.equal(llamadas, 1);
});

test('una respuesta de error SIN clase se trata como incierta (ante la duda, no se reenvía)', async () => {
  const a = almacenEnMemoria();
  const r = await enviarUnaVez(a, 'c', 't1', async () => ({ ok: false, error: 'raro' }));
  assert.equal(r.tipo === 'fallido' && r.clase, 'INCIERTO');
  assert.equal(a.filas.get('c')?.estado, 'INCIERTO');
});

test('proceso muerto con la reserva abierta: dentro de 5 min EN_CURSO; después INCIERTO, nunca reenvío', async () => {
  const a = almacenEnMemoria();
  await a.reservar('c', 'muerto');
  assert.deepEqual(await enviarUnaVez(a, 'c', 't2', async () => ({ ok: true, id: '1' })), { tipo: 'omitido', motivo: 'EN_CURSO' });
  a.avanzar(6 * 60_000);
  assert.deepEqual(await enviarUnaVez(a, 'c', 't3', async () => ({ ok: true, id: '1' })), { tipo: 'omitido', motivo: 'INCIERTO' });
});

test('fallo RECUPERABLE (límite de ritmo): se reintenta con tope de 3; DEFINITIVO no se reintenta', async () => {
  const a = almacenEnMemoria(); let llamadas = 0;
  const limite = async () => { llamadas++; return { ok: false as const, error: 'rate', clase: 'RECUPERABLE' as const }; };
  for (let i = 0; i < 3; i++) await enviarUnaVez(a, 'c', `t${i}`, limite);
  assert.deepEqual(await enviarUnaVez(a, 'c', 't9', limite), { tipo: 'omitido', motivo: 'AGOTADO' });
  assert.equal(llamadas, 3);
  await enviarUnaVez(a, 'd', 't1', async () => ({ ok: false, error: 'nº inválido', clase: 'DEFINITIVO' }));
  assert.deepEqual(await enviarUnaVez(a, 'd', 't2', async () => ({ ok: true, id: '1' })), { tipo: 'omitido', motivo: 'DEFINITIVO' });
});

test('dos ejecuciones a la vez de la misma clave: solo una llama a Meta', async () => {
  const a = almacenEnMemoria(); let llamadas = 0;
  const enviar = async () => { llamadas++; await new Promise((r) => setTimeout(r, 5)); return { ok: true as const, id: 'w' }; };
  const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => enviarUnaVez(a, 'c', `t${i}`, enviar)));
  assert.equal(llamadas, 1);
  assert.equal(rs.filter((r) => r.tipo === 'enviado').length, 1);
});

import { hashDestino } from './enlaces.ts';
test('la huella del destino es la misma con o sin «+» y no contiene el número', () => {
  assert.equal(hashDestino('+34600111222'), hashDestino('34600111222'));
  assert.notEqual(hashDestino('+34600111222'), hashDestino('34600111223'));
  assert.ok(!hashDestino('+34600111222').includes('600111222'));
  assert.equal(hashDestino('bsuid:ABC.123'), hashDestino('bsuid:abc.123'));
});
