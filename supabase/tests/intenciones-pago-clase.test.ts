// `intenciones_pago_clase` (migr 20261229150000): qué cobro tiene AHORA el derecho a pagar una clase para una persona.
// Contra Postgres de verdad (job `calidad-rls`), con el módulo real (`lib/billing/intencion-pago-clase-servidor.ts`):
//   · nadie del cliente la lee ni la escribe, ni la propietaria de su estudio, y un estudio no alcanza la de otro;
//   · el turno es de UNA petición aunque lleguen muchas a la vez, con la fila sin crear y ya creada;
//   · muchas pantallas pagando la misma clase, cada una por su cuenta y reintentando: nunca hay dos cobros que se puedan
//     pagar, y al terminar hay exactamente uno;
//   · un turno abandonado caduca, y quien lo perdió ni ancla ni suelta el de otro.
// Stripe es un objeto de este proceso: ninguna llamada sale de la máquina.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type Stripe from 'stripe';
import { clienteAdminLocal, clienteAnonLocal, crearStudioConPropietaria, limpiarFixtures, type StudioFixture } from '../../lib/db/rls-test-helpers.ts';
import { abrirIntencion, anclarIntencion, conservaElTurno, hashDelIntento, soltarIntencion, type AperturaDeIntencion } from '../../lib/billing/intencion-pago-clase-servidor.ts';
import { quienPaga } from '../../lib/billing/clave-checkout-embebido.ts';
import { borrarIntencionesViejas } from '../../lib/billing/barrido-pagos-clase.ts';

const admin = clienteAdminLocal();
const TABLA = 'intenciones_pago_clase';
const CUENTA = 'acct_1IntencionLocal';
const NAVEGADOR = '5a1c0f4e-0000-4000-8000-00000000000a';
const pausa = (ms: number) => new Promise(r => setTimeout(r, ms));

// ── Un Stripe con lo justo: páginas de pago que se abren, se leen y se cierran ──
interface Pagina { id: string; status: 'open' | 'expired' | 'complete'; customer_email: string; metadata: Record<string, string> }
function stripeDePrueba() {
  const paginas = new Map<string, Pagina>();
  const leer = async (id: string) => {
    await pausa(Math.random() * 4);
    const x = paginas.get(id);
    if (!x) throw Object.assign(new Error('No such checkout.session'), { code: 'resource_missing', type: 'StripeInvalidRequestError' });
    return { ...x, object: 'checkout.session', payment_status: x.status === 'complete' ? 'paid' : 'unpaid', payment_intent: null };
  };
  return {
    paginas,
    abiertas: () => [...paginas.values()].filter(x => x.status === 'open').map(x => x.id),
    /** Como la ruta: la página lleva el correo con el que se paga y la marca del navegador que la empieza. */
    crear(studioId: string, sesionId: string, intentoDePago?: string): string {
      const id = `cs_test_Local${paginas.size + 1}`;
      const intento = hashDelIntento(intentoDePago, studioId, sesionId);
      paginas.set(id, { id, status: 'open', customer_email: correoDe('persona'), metadata: { studioId, sesionId, ...(intento ? { intento } : {}) } });
      return id;
    },
    cliente: {
      checkout: { sessions: {
        retrieve: leer,
        expire: async (id: string) => {
          await pausa(Math.random() * 4);
          const x = paginas.get(id)!;
          if (x.status !== 'open') throw new Error('Only open sessions can be expired');
          x.status = 'expired';
          return leer(id);
        },
      } },
    } as unknown as Stripe,
  };
}
type StripeDePrueba = ReturnType<typeof stripeDePrueba>;

/** Un correo que nadie más usa: así no se busca la ficha de nadie. */
const correoDe = (quien: string) => `${quien}@intencion-test.invalid`;
const abrir = (s: StripeDePrueba, studioId: string, o: { sesionId?: string; correo?: string; conSesionDe?: string; ficha?: string; intentoDePago?: string } = {}): Promise<AperturaDeIntencion> =>
  abrirIntencion(admin, s.cliente, CUENTA, {
    studioId, sesionId: o.sesionId ?? 'ses-1', socioId: null, correo: o.correo ?? correoDe('persona'), correoDeSesion: o.conSesionDe ? correoDe(o.conSesionDe) : null,
    fichaDeSesion: o.ficha, canal: 'pagina', pruebas: { intentoDePago: o.intentoDePago },
  });
type Abierta = Extract<AperturaDeIntencion, { tipo: 'abierta' }>;
const abierta = (r: AperturaDeIntencion): Abierta => {
  assert.equal(r.tipo, 'abierta', JSON.stringify(r));
  assert.ok((r as Abierta).intencion, 'con su turno (la tabla existe)');
  return r as Abierta;
};
const filas = async (studioId: string) => {
  const { data, error } = await admin.from(TABLA).select('*').eq('studio_id', studioId);
  assert.equal(error, null);
  return data as { id: string; sesion_id: string; identidad: string; referencia_stripe: string | null; turno: string | null; turno_en: string | null }[];
};

async function conEstudios(n: number, prueba: (...estudios: StudioFixture[]) => Promise<void>) {
  const estudios: StudioFixture[] = [];
  try {
    for (let i = 0; i < n; i++) {
      const e = await crearStudioConPropietaria(admin);
      estudios.push(e);
      const { error } = await admin.from('studios').update({ stripe_account_id: `${CUENTA}_${e.studioId}` }).eq('id', e.studioId);
      assert.equal(error, null);
    }
    await prueba(...estudios);
  } finally {
    for (const e of estudios) await admin.from(TABLA).delete().eq('studio_id', e.studioId);
    await limpiarFixtures(admin, estudios);
  }
}

test('nadie del cliente lee ni escribe las intenciones de pago: ni sin sesión, ni la propietaria de su estudio, ni la de otro', async () => {
  await conEstudios(2, async (a, b) => {
    const s = stripeDePrueba();
    const suya = abierta(await abrir(s, a.studioId));
    assert.equal(await anclarIntencion(admin, suya.intencion, 'cs_test_Suya'), true);
    const [fila] = await filas(a.studioId);
    for (const [quien, cliente] of [['sin sesión', clienteAnonLocal()], ['su propietaria', a.comoPropietaria], ['la de otro estudio', b.comoPropietaria]] as const) {
      const lee = await cliente.from(TABLA).select('id');
      assert.equal(lee.error?.code, '42501', `${quien} no la lee`);
      const mete = await cliente.from(TABLA).insert({ id: `ipc-${quien}`, studio_id: a.studioId, sesion_id: 'ses-2', identidad: 'x' });
      assert.equal(mete.error?.code, '42501', `${quien} no mete ninguna`);
      const cambia = await cliente.from(TABLA).update({ referencia_stripe: 'cs_test_DeOtra' }).eq('id', fila.id).select('id');
      assert.equal(cambia.error?.code, '42501', `${quien} no la cambia`);
      const borra = await cliente.from(TABLA).delete().eq('id', fila.id).select('id');
      assert.equal(borra.error?.code, '42501', `${quien} no la borra`);
    }
    assert.deepEqual((await filas(a.studioId)).map(f => f.referencia_stripe), ['cs_test_Suya'], 'el servidor la sigue viendo igual (control)');
  });
});

test('la misma persona en dos estudios, en dos clases, o dos personas en la misma clase: cada una su intención, sin esperarse', async () => {
  await conEstudios(2, async (a, b) => {
    const s = stripeDePrueba();
    const abiertas = await Promise.all([
      abrir(s, a.studioId), abrir(s, b.studioId), abrir(s, a.studioId, { sesionId: 'ses-2' }), abrir(s, a.studioId, { correo: correoDe('otra') }),
    ]);
    abiertas.forEach(abierta);
    assert.deepEqual([(await filas(a.studioId)).length, (await filas(b.studioId)).length], [3, 1]);
    // Anclar o soltar la de un estudio no toca la del otro.
    assert.equal(await anclarIntencion(admin, abierta(abiertas[0]).intencion, s.crear(a.studioId, 'ses-1')), true);
    assert.deepEqual((await filas(b.studioId)).map(f => [f.referencia_stripe, f.turno !== null]), [[null, true]]);
  });
});

test('⚠️ veinte peticiones a la vez de la misma persona y clase: una se lleva el turno y las demás esperan, sin fila y con ella', async () => {
  await conEstudios(1, async (a) => {
    const s = stripeDePrueba();
    for (const ronda of ['sin fila todavía', 'con la fila ya creada', 'otra vez']) {
      // El correo, escrito de dos maneras: es la misma persona.
      const r = await Promise.all(Array.from({ length: 20 }, (_, i) => abrir(s, a.studioId, { correo: i % 2 ? correoDe('persona') : ` ${correoDe('PERSONA')} ` })));
      const con = r.filter(x => x.tipo === 'abierta');
      assert.equal(con.length, 1, ronda);
      for (const x of r) if (x.tipo === 'rechazo') assert.deepEqual([x.status, x.codigo], [409, 'pago-preparandose'], ronda);
      assert.equal((await filas(a.studioId)).length, 1, ronda);
      await soltarIntencion(admin, abierta(con[0]).intencion);
    }
  });
});

test('⚠️ ocho pantallas de la misma persona, a la vez y reintentando: nunca dos cobros que se puedan pagar, y al terminar uno', async () => {
  await conEstudios(1, async (a) => {
    const s = stripeDePrueba();
    /** Las páginas que alguna pantalla tiene delante: solo esas se pueden pagar. */
    const entregadas = new Set<string>();
    const pagables = () => s.abiertas().filter(id => entregadas.has(id));
    let peor = 0;
    let esperas = 0;
    async function pantalla(): Promise<void> {
      for (let i = 0; i < 400; i++) {
        const r = await abrir(s, a.studioId, { intentoDePago: NAVEGADOR });
        if (r.tipo === 'rechazo') {
          assert.equal(r.codigo, 'pago-preparandose', JSON.stringify(r));
          esperas++;
          await pausa(5 + Math.random() * 20);
          continue;
        }
        assert.equal(await r.cerrarAnterior(), null);
        const id = s.crear(a.studioId, 'ses-1', NAVEGADOR);
        await pausa(Math.random() * 6);
        assert.equal(await conservaElTurno(admin, r.intencion, id), 'si');
        assert.equal(await r.confirmarAnterior(id), null);
        assert.equal(await anclarIntencion(admin, r.intencion, id), true);
        entregadas.add(id);
        peor = Math.max(peor, pagables().length);
        return;
      }
      assert.fail('no le ha llegado el turno');
    }
    await Promise.all(Array.from({ length: 8 }, pantalla));
    assert.ok(esperas > 0, 'se han cruzado de verdad');
    assert.equal(s.paginas.size, 8);
    assert.equal(peor, 1);
    assert.deepEqual((await filas(a.studioId)).map(f => [f.referencia_stripe, f.turno]), [[pagables()[0], null]]);
    assert.equal(pagables().length, 1);
  });
});

test('⚠️ el turno abandonado caduca: lo toma otra, y quien lo perdió ni ancla su cobro ni suelta el turno nuevo', async () => {
  await conEstudios(1, async (a) => {
    const s = stripeDePrueba();
    const lenta = abierta(await abrir(s, a.studioId));
    assert.equal((await abrir(s, a.studioId)).tipo, 'rechazo', 'mientras no caduca, se espera');
    await admin.from(TABLA).update({ turno_en: new Date(Date.now() - 10 * 60_000).toISOString() }).in('id', lenta.intencion!.ids);
    // Varias ven a la vez que ha caducado: solo una se lo queda.
    const r = await Promise.all(Array.from({ length: 10 }, () => abrir(s, a.studioId)));
    const [nueva, ...sobran] = r.filter(x => x.tipo === 'abierta');
    assert.equal(sobran.length, 0);
    assert.equal(await conservaElTurno(admin, lenta.intencion, 'cs_test_Tarde'), 'perdido');
    assert.equal(await anclarIntencion(admin, lenta.intencion, 'cs_test_Tarde'), false);
    await soltarIntencion(admin, lenta.intencion);
    assert.equal((await filas(a.studioId))[0].turno, abierta(nueva).intencion!.turno);
    assert.equal(await conservaElTurno(admin, abierta(nueva).intencion, 'cs_test_Buena'), 'si');
    assert.equal(await anclarIntencion(admin, abierta(nueva).intencion, 'cs_test_Buena'), true);
    assert.equal(await conservaElTurno(admin, lenta.intencion, 'cs_test_Buena'), 'es-el-suyo', 'Stripe le dio el mismo: no se cierra');
    assert.equal(await anclarIntencion(admin, abierta(nueva).intencion, 'cs_test_Repetida'), false, 'y se ancla una vez');
    assert.deepEqual((await filas(a.studioId)).map(f => [f.referencia_stripe, f.turno]), [['cs_test_Buena', null]]);
  });
});

test('⚠️ su ficha y su sesión tienen correos distintos: ocupa las dos filas o ninguna, a la vez que paga sin entrar con uno u otro', async () => {
  await conEstudios(1, async (a) => {
    const s = stripeDePrueba();
    const ficha = `soc-${a.studioId}`;
    const { error } = await admin.from('socios').insert({ id: ficha, studio_id: a.studioId, nombre: 'Ficticia', apellidos: 'Prueba', email: correoDe('ficha') });
    assert.equal(error, null);
    const entrando = { correo: correoDe('sesion'), conSesionDe: 'sesion', ficha };
    const formas = [entrando, { correo: correoDe('sesion') }, { correo: correoDe('ficha') }];
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      const r = await Promise.all(Array.from({ length: 12 }, (_, i) => abrir(s, a.studioId, formas[(i + vuelta) % 3])));
      // Sin entrar, con un correo y con el otro pueden ir a la vez; entrando, nadie más.
      const abiertas = r.flatMap((x, i) => (x.tipo === 'abierta' ? [{ forma: formas[(i + vuelta) % 3], ...x }] : []));
      assert.ok(abiertas.length <= (abiertas.some(x => x.forma === entrando) ? 1 : 2), JSON.stringify(abiertas.map(x => x.forma)));
      const turnos = (await filas(a.studioId)).map(f => f.turno).filter(Boolean);
      assert.equal(turnos.length, abiertas.reduce((n, x) => n + x.intencion!.ids.length, 0), 'quien no abre no se queda con ninguna');
      for (const x of abiertas) await soltarIntencion(admin, x.intencion);
    }
    const suya = abierta(await abrir(s, a.studioId, entrando));
    assert.equal(suya.intencion!.ids.length, 2);
    assert.equal(await anclarIntencion(admin, suya.intencion, 'cs_test_Suya'), true);
    assert.deepEqual((await filas(a.studioId)).map(f => [f.referencia_stripe, f.turno]), [['cs_test_Suya', null], ['cs_test_Suya', null]]);
    // Perder una de las dos es perder el turno.
    const lenta = abierta(await abrir(s, a.studioId, entrando));
    await admin.from(TABLA).update({ turno: 'otra' }).eq('id', lenta.intencion!.ids[0]);
    assert.equal(await conservaElTurno(admin, lenta.intencion, 'cs_test_Tarde'), 'perdido');
    assert.equal(await anclarIntencion(admin, lenta.intencion, 'cs_test_Tarde'), false);
    await soltarIntencion(admin, lenta.intencion);
    // La fila que conservaba se queda con ese cobro, que la ruta cancela al no poder anclarlo: no bloquea a la siguiente.
    await admin.from(TABLA).update({ turno: null, turno_en: null }).eq('studio_id', a.studioId);
    const cancelado = s.crear(a.studioId, 'ses-1');
    await admin.from(TABLA).update({ referencia_stripe: cancelado }).eq('id', lenta.intencion!.ids[1]);
    s.paginas.get(cancelado)!.status = 'expired';
    const siguiente = abierta(await abrir(s, a.studioId, entrando));
    assert.equal(siguiente.intencion!.ids.length, 2);
    assert.equal(await siguiente.cerrarAnterior(), null);
  });
});

test('⚠️ con un cobro abierto: sin demostrar que es suyo no se toca ni se sigue; su navegador o su sesión sí', async () => {
  await conEstudios(1, async (a) => {
    const s = stripeDePrueba();
    const id = s.crear(a.studioId, 'ses-1', NAVEGADOR);
    assert.equal(await anclarIntencion(admin, abierta(await abrir(s, a.studioId, { intentoDePago: NAVEGADOR })).intencion, id), true);
    for (const otra of [{}, { intentoDePago: '5a1c0f4e-0000-4000-8000-00000000000b' }, { intentoDePago: 'corto' }, { conSesionDe: 'otra' }]) {
      const r = await abrir(s, a.studioId, otra);
      assert.deepEqual([r.tipo, 'codigo' in r && r.codigo, s.abiertas()], ['rechazo', 'pago-empezado', [id]]);
      assert.deepEqual((await filas(a.studioId)).map(f => [f.referencia_stripe, f.turno]), [[id, null]], 'ni se queda el turno');
    }
    for (const suya of [{ intentoDePago: NAVEGADOR }, { conSesionDe: 'persona' }]) await soltarIntencion(admin, abierta(await abrir(s, a.studioId, suya)).intencion);
    const [fila] = await filas(a.studioId);
    assert.equal(fila.identidad, quienPaga(null, correoDe('persona')));
    assert.doesNotMatch(JSON.stringify(fila), new RegExp(`${correoDe('persona')}|${NAVEGADOR}`), 'ni el correo ni el valor del navegador');
  });
});

test('las que nadie usa hace un mes se borran en todos los estudios, cobren o no con Stripe, y nunca la que alguien está usando', async () => {
  await conEstudios(2, async (a, b) => {
    const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
    const fila = (studioId: string, n: string, dias: number, turno = false) => ({
      id: `ipc-${studioId}-${n}`, studio_id: studioId, sesion_id: n, identidad: 'x', actualizado_en: hace(dias), ...(turno ? { turno: 't', turno_en: hace(0) } : {}),
    });
    const { error } = await admin.from(TABLA).insert([fila(a.studioId, 'vieja', 31), fila(b.studioId, 'vieja', 31)]);
    assert.equal(error, null);
    const { error: e2 } = await admin.from(TABLA).insert(fila(a.studioId, 'reciente', 29));
    assert.equal(e2, null);
    const { error: e3 } = await admin.from(TABLA).insert(fila(a.studioId, 'en-uso', 31, true));
    assert.equal(e3, null);
    const { error: e4 } = await admin.from('studios').update({ stripe_account_id: null }).eq('id', b.studioId);
    assert.equal(e4, null);
    await borrarIntencionesViejas(admin);
    assert.deepEqual((await filas(a.studioId)).map(f => f.sesion_id).sort(), ['en-uso', 'reciente']);
    assert.deepEqual(await filas(b.studioId), []);
  });
});

test('la base no admite una fila mal hecha: otra igual, un cobro que no es de Stripe, medio turno o sin identidad', async () => {
  await conEstudios(1, async (a) => {
    const base = { studio_id: a.studioId, sesion_id: 'ses-1', identidad: 'x' };
    const { error } = await admin.from(TABLA).insert({ id: `ipc-${a.studioId}-1`, ...base });
    assert.equal(error, null);
    for (const [mal, codigo] of [
      [base, '23505'], [{ ...base, sesion_id: 's2', referencia_stripe: 'ch_1' }, '23514'], [{ ...base, sesion_id: 's3', turno: 't' }, '23514'],
      [{ ...base, sesion_id: 's5', identidad: '' }, '23514'], [{ ...base, studio_id: 'no-existe' }, '23503'],
    ] as const) {
      const r = await admin.from(TABLA).insert({ id: `ipc-${a.studioId}-2`, ...mal });
      assert.equal(r.error?.code, codigo, JSON.stringify(mal));
    }
  });
});
