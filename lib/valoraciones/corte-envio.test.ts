// El proceso muere entre marcar la clase (o reclamar el correo) y enviarlo; y quien se opone. Sin red ni base: un
// admin falso que aplica los filtros sobre filas en memoria.
import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.SUSTITUCION_TOKEN_SECRET ||= 'secreto-de-prueba-no-real';
import { marcarClasePedida } from './marca-clase.ts';
import { sociasOpuestas } from './oposicion.ts';
import { reclamarEnvioCorreo, liberarEnvioCorreo, situacionEnvioCorreo } from './solicitud.ts';
import { abrirEnvio, anotarEnvio, cerrarNoEnviada, leerEnvio, enviosPorConciliar, resolverEnvio, purgarEnviosDeSocias } from './marcador-envio.ts';
import { enviarCorreoValoracionAlumna, type DepsCorreoValoracion } from './enviar-correo-alumna.ts';

type Fila = Record<string, unknown>;
function base(tablas: Record<string, Fila[]>, falla?: string) {
  const admin = {
    from(t: string) {
      const filtros: ((f: Fila) => boolean)[] = [];
      let cambio: Fila | null = null;
      let borrar = false, tope = Infinity, orden: string | null = null;
      const resolver = () => {
        if (falla === t) return { data: null, error: { message: 'sin conexión' } };
        let filas = (tablas[t] ?? []).filter(f => filtros.every(x => x(f)));
        if (orden) { const c = orden; filas = [...filas].sort((a, b) => (String(a[c]) < String(b[c]) ? -1 : 1)); }
        filas = filas.slice(0, tope);
        if (borrar) tablas[t] = tablas[t].filter(f => !filas.includes(f));
        if (cambio) for (const f of filas) Object.assign(f, cambio);
        return { data: filas.map(f => ({ ...f })), error: null };
      };
      const q = {
        select: () => q,
        insert: async (v: Fila) => {
          if (falla === t) return { error: { message: 'sin conexión' } };
          const filas = (tablas[t] ??= []);
          if (filas.some(f => f.id === v.id)) return { error: { code: '23505', message: 'duplicado' } };
          filas.push({ recibido_en: new Date().toISOString(), ...v });
          return { error: null };
        },
        order: (c: string) => { orden = c; return q; },
        limit: (n: number) => { tope = n; return q; },
        delete: () => { borrar = true; return q; },
        gt: (c: string, v: string) => { filtros.push(f => String(f[c]) > v); return q; },
        lt: (c: string, v: string) => { filtros.push(f => String(f[c]) < v); return q; },
        like: (c: string, p: string) => {
          // `\x` literal, `%` cualquier cosa, `_` un carácter: como en Postgres.
          const re = p.replace(/\\(.)|([%_])|([.*+?^${}()|[\]\\])/g, (_m, lit, com, raro) => (lit ?? (com === '%' ? '.*' : com === '_' ? '.' : `\\${raro}`)));
          filtros.push(f => new RegExp(`^${re}$`).test(String(f[c]))); return q;
        },
        update: (v: Fila) => { cambio = v; return q; },
        eq: (c: string, v: unknown) => { filtros.push(f => f[c] === v); return q; },
        neq: (c: string, v: unknown) => { filtros.push(f => f[c] !== v); return q; },
        is: (c: string, v: unknown) => { filtros.push(f => (f[c] ?? null) === v); return q; },
        in: (c: string, v: unknown[]) => { filtros.push(f => v.includes(f[c])); return q; },
        maybeSingle: async () => { const r = resolver(); return { data: r.data?.[0] ?? null, error: r.error }; },
        then: (ok: (r: ReturnType<typeof resolver>) => unknown) => ok(resolver()),
      };
      return q;
    },
  };
  return admin as never;
}

const tanda = new Date().toISOString(), otra = new Date(Date.parse(tanda) + 600_000).toISOString();

test('caída tras marcar la clase: la misma tanda sigue, otra no', async () => {
  const admin = base({ sesiones: [{ id: 'c1', studio_id: 'st', valoracion_pedida_en: null }] });
  const p = { studioId: 'st', sesionId: 'c1' };
  assert.equal(await marcarClasePedida(admin, { ...p, tanda }), true);
  assert.equal(await marcarClasePedida(admin, { ...p, tanda }), true, 'reintento');
  assert.equal(await marcarClasePedida(admin, { ...p, tanda: otra }), false);
});

function escenario(solicitudes: Fila[] = [], correoEnviadoEn: string | null = null, falla?: string) {
  const tablas: Record<string, Fila[]> = {
    webhook_events: [],
    studios: [{ id: 'st', pedir_valoracion_por_email: true, app_pide_valoracion: true }],
    socios: [{ id: 's1', studio_id: 'st', nombre: 'Ana', apellidos: 'Ficticia', email: 'ana@example.test', borrado_en: null }],
    instructores: [{ id: 'i1', nombre: 'Instructora' }],
    valoraciones_solicitudes: [{ id: 'sol-1', estado: 'PENDIENTE', canal: 'CORREO', correo_enviado_en: correoEnviadoEn }],
    solicitudes_derechos: solicitudes,
  };
  const admin = base(tablas, falla);
  const enviados: { idempotencyKey?: string; url: string }[] = [];
  const deps: DepsCorreoValoracion = {
    solicitudDeCombinacion: async () => ({ estado: 'PENDIENTE', canal: 'CORREO' }),
    reclamarEnvioCorreo, situacionEnvioCorreo, liberarEnvioCorreo, sociasOpuestas, leerEnvio, anotarEnvio,
    abrirEnvio, cerrarNoEnviada, purgarEnvios: purgarEnviosDeSocias,
    enviar: async p => { enviados.push({ idempotencyKey: p.idempotencyKey, url: p.url }); return { ok: true }; },
  };
  const enviar = (t = tanda) => enviarCorreoValoracionAlumna(admin, {
    studioId: 'st', tanda: t, datos: { claseNombre: 'Reformer', marca: {} }, alumna: { socio_id: 's1', solicitudId: 'sol-1' },
    clase: { id: 'c1', inicio: tanda, tipo_clase_id: 't1', instructor_id: 'i1' },
  }, deps);
  return { admin, enviados, enviar, tablas, deps };
}

test('caída entre reclamar el correo y enviarlo: el reintento lo envía', async () => {
  const e = escenario();
  await reclamarEnvioCorreo(e.admin, 'sol-1', tanda);
  assert.equal(await e.enviar(), 1);
  assert.equal(e.enviados.length, 1);
});

test('caída tras enviar y antes de cerrar la constancia: repite con la MISMA clave y el MISMO enlace', async () => {
  const e = escenario();
  await e.enviar();
  e.tablas.webhook_events[0].tipo = 'valoracion-sin-confirmar';
  await new Promise(r => setTimeout(r, 5));
  await e.enviar();
  assert.equal(e.enviados.length, 2);
  assert.equal(e.enviados[0].idempotencyKey, 'valoracion/c1/s1');
  assert.deepEqual(e.enviados[1], e.enviados[0]);
});

test('confirmado: no se vuelve a llamar ni pasados días ni desde otra tanda', async () => {
  const e = escenario();
  await e.enviar();
  assert.equal(await e.enviar(otra), 1);
  assert.equal(e.enviados.length, 1);
});

test('por conciliar queda en la base sin Sentry, y resolverlo nunca reenvía', async () => {
  for (const resultado of ['enviado', 'no_enviado'] as const) {
    const vieja = new Date(Date.now() - 24 * 3600_000).toISOString();
    const e = escenario([], vieja);
    assert.equal(await e.enviar(vieja), 2);
    assert.deepEqual((await enviosPorConciliar(e.admin)).map(f => f.clave), ['valoracion:c1:s1']);
    assert.equal(await resolverEnvio(e.admin, 'valoracion:c1:s1', resultado), true);
    assert.equal(await resolverEnvio(e.admin, 'valoracion:c1:s1', resultado), false, 'una sola vez');
    assert.deepEqual(await enviosPorConciliar(e.admin), []);
    assert.equal(await e.enviar(vieja), resultado === 'enviado' ? 1 : 0);
    assert.equal(e.enviados.length, 0);
  }
});

test('respuesta perdida y ejecución abandonada: la fila abierta sale en la lista al día siguiente', async () => {
  const e = escenario();
  e.deps.enviar = async () => ({ ok: false, error: 'sin respuesta' });
  await assert.rejects(e.enviar(), /sin respuesta/);
  assert.deepEqual(await enviosPorConciliar(e.admin), [], 'aún puede reintentarse sola');
  assert.equal((await enviosPorConciliar(e.admin, Date.now() + 25 * 3600_000)).length, 1);
});

test('rechazo claro: cerrada como no enviada; al reintentar se reabre y, sin respuesta, sigue abierta', async () => {
  const e = escenario();
  e.deps.enviar = async () => ({ ok: false, error: 'dirección no válida', rechazado: true });
  await assert.rejects(e.enviar(), /no válida/);
  assert.equal(e.tablas.webhook_events[0].tipo, 'valoracion-no-enviada');
  e.deps.enviar = async () => ({ ok: false, error: 'sin respuesta' });
  await assert.rejects(e.enviar(), /sin respuesta/);
  assert.equal((await enviosPorConciliar(e.admin, Date.now() + 25 * 3600_000)).length, 1);
});

const K = 'valoracion:c1:s1';
const AYER = () => Date.now() + 25 * 3600_000;
const puerta = () => { let abrir!: () => void; const espera = new Promise<void>(r => { abrir = r; }); return { abrir, espera }; };

test('transiciones: nada cerrado se reabre ni se pisa; lo dudoso solo lo cierra una confirmación', async () => {
  const e = escenario();
  const primero = await abrirEnvio(e.admin, K);
  assert.ok(primero.marca);
  await anotarEnvio(e.admin, K, 'valoracion-por-conciliar');
  assert.deepEqual(await abrirEnvio(e.admin, K), { tipo: 'valoracion-por-conciliar', marca: null });
  assert.equal(await cerrarNoEnviada(e.admin, K, primero.marca!), false, 'un rechazo no prueba que otro intento no saliera');
  assert.equal(await anotarEnvio(e.admin, K, 'valoracion-enviada'), 'valoracion-enviada');
  assert.equal(await anotarEnvio(e.admin, K, 'valoracion-por-conciliar'), 'valoracion-enviada');
  assert.deepEqual(await abrirEnvio(e.admin, K), { tipo: 'valoracion-enviada', marca: null });
  assert.equal(await resolverEnvio(e.admin, K, 'no_enviado'), false);
});

test('posesión: de dos que leyeron «nada», solo uno la recibe, y la pierde en cuanto el otro se suma', async () => {
  const e = escenario();
  const [a, b] = await Promise.all([abrirEnvio(e.admin, K), abrirEnvio(e.admin, K)]);
  assert.equal([a.marca, b.marca].filter(Boolean).length, 1);
  assert.equal(await cerrarNoEnviada(e.admin, K, (a.marca ?? b.marca)!), false);
  assert.equal(e.tablas.webhook_events[0].tipo, 'valoracion-sin-confirmar');
});

test('carrera de workers: quien abrió recibe un rechazo cuando el otro ya está dentro; la fila no se da por no enviada', async () => {
  const e = escenario();
  const reclamado = puerta(), rechazar = puerta();
  const enviar = e.deps.enviar;
  e.deps.enviar = async p => { reclamado.abrir(); await rechazar.espera; await enviar(p); return { ok: false, error: 'no válida', rechazado: true }; };
  const primero = e.enviar();
  await reclamado.espera;
  await abrirEnvio(e.admin, K); // el segundo se suma antes de saber qué pasó con el primero
  rechazar.abrir();
  await assert.rejects(primero, /no válida/);
  assert.equal(e.tablas.webhook_events[0].tipo, 'valoracion-sin-confirmar');
  assert.notEqual(e.tablas.valoraciones_solicitudes[0].correo_enviado_en, null, 'el reclamo no se suelta');
});

const suprimir = async (e: ReturnType<typeof escenario>) => {
  e.tablas.socios[0].borrado_en = new Date().toISOString();
  e.tablas.socios[0].email = null;
  await purgarEnviosDeSocias(e.admin, ['s1']);
};

test('supresión entre leer la ficha y enviar: no sale correo ni queda fila, llegue antes o después de abrirla', async () => {
  for (const momento of ['antes-de-abrir', 'tras-abrir'] as const) {
    const e = escenario();
    if (momento === 'antes-de-abrir') e.deps.abrirEnvio = async (a, c) => { await suprimir(e); return abrirEnvio(a, c); };
    else e.deps.reclamarEnvioCorreo = async (a, id, t) => { await suprimir(e); return reclamarEnvioCorreo(a, id, t); };
    assert.equal(await e.enviar(), 0, momento);
    assert.deepEqual([e.enviados.length, e.tablas.webhook_events], [0, []], momento);
  }
});

test('oposición entre leer la ficha y enviar: no sale, se suelta el reclamo y queda como no enviada', async () => {
  const e = escenario();
  e.deps.reclamarEnvioCorreo = async (a, id, t) => {
    e.tablas.solicitudes_derechos.push({ studio_id: 'st', socio_id: 's1', tipo: 'oposicion', estado: 'pendiente' });
    return reclamarEnvioCorreo(a, id, t);
  };
  assert.equal(await e.enviar(), 0);
  assert.equal(e.enviados.length, 0);
  assert.deepEqual([e.tablas.webhook_events[0].tipo, e.tablas.valoraciones_solicitudes[0].correo_enviado_en], ['valoracion-no-enviada', null]);
});

test('salud cuenta los pendientes antiguos sin sacar ningún id', async () => {
  const { DEFINICIONES } = await import('../salud/comprobaciones.ts');
  const d = DEFINICIONES.find(x => x.id === 'valoraciones-envios-por-conciliar')!;
  const pedidas: unknown[] = [];
  const q: Record<string, unknown> = {};
  for (const m of ['from', 'select', 'in', 'eq', 'lte']) q[m] = (...args: unknown[]) => { pedidas.push([m, ...args]); return q; };
  d.contar(q as never, new Date('2026-12-30T12:00:00.000Z'));
  assert.deepEqual(pedidas, [
    ['from', 'webhook_events'], ['select', 'id', { count: 'exact', head: true }],
    ['in', 'tipo', ['valoracion-sin-confirmar', 'valoracion-por-conciliar']], ['eq', 'estado', 'fallido'],
    ['lte', 'recibido_en', '2026-12-29T12:00:00.000Z'],
  ]);
});

test('dos workers: el que llega tarde lo marca por conciliar y la confirmación del primero lo cierra', async () => {
  const e = escenario();
  const dentro = puerta(), fin = puerta();
  const enviar = e.deps.enviar;
  e.deps.enviar = async p => { dentro.abrir(); await fin.espera; return enviar(p); };
  const primero = e.enviar();
  await dentro.espera;
  assert.equal(await e.enviar(otra), 2, 'el segundo no envía');
  assert.equal(e.tablas.webhook_events[0].tipo, 'valoracion-por-conciliar');
  fin.abrir();
  assert.equal(await primero, 1);
  assert.equal(e.tablas.webhook_events[0].tipo, 'valoracion-enviada');
  assert.equal(e.enviados.length, 1);
});

test('resolución manual frente a un worker atrasado: manda la resolución y no se reenvía', async () => {
  for (const [resultado, devuelve] of [['enviado', 1], ['no_enviado', 0]] as const) {
    const e = escenario();
    const dentro = puerta(), fin = puerta();
    e.deps.enviar = async () => { dentro.abrir(); await fin.espera; return { ok: true }; };
    const primero = e.enviar();
    await dentro.espera;
    assert.equal(await resolverEnvio(e.admin, K, resultado), false, 'aún en curso: no se puede resolver');
    await e.enviar(otra);
    assert.equal(await resolverEnvio(e.admin, K, resultado), true);
    const tipo = e.tablas.webhook_events[0].tipo;
    fin.abrir();
    await primero;
    assert.equal(e.tablas.webhook_events[0].tipo, tipo, 'la confirmación tardía no pisa el cierre manual');
    assert.equal(await e.enviar(otra), devuelve);
    assert.deepEqual(await enviosPorConciliar(e.admin, AYER()), []);
  }
});

test('lista de más de 500: salen todas, sin repetir', async () => {
  const e = escenario();
  e.tablas.webhook_events.push(...Array.from({ length: 1201 }, (_, i) => ({
    id: `valoracion:c${String(i).padStart(4, '0')}:s`, tipo: 'valoracion-por-conciliar', estado: 'fallido', recibido_en: new Date().toISOString(),
  })));
  assert.equal(new Set((await enviosPorConciliar(e.admin)).map(f => f.clave)).size, 1201);
});

test('supresión: se borran las filas de esa clienta y solo las suyas; un cierre tardío no la resucita', async () => {
  const e = escenario();
  for (const id of ['valoracion:c1:s_1', 'valoracion:c2:s_1', 'valoracion:c1:sx1', 'valoracion:c1:s_10']) {
    await abrirEnvio(e.admin, id);
  }
  await purgarEnviosDeSocias(e.admin, ['s_1']);
  assert.deepEqual(e.tablas.webhook_events.map(f => f.id), ['valoracion:c1:sx1', 'valoracion:c1:s_10']);
  await anotarEnvio(e.admin, 'valoracion:c1:s_1', 'valoracion-enviada');
  assert.equal(e.tablas.webhook_events.length, 2);
});

test('la supresión del panel y la purga de un estudio vencido borran la constancia', async () => {
  const { readFileSync } = await import('node:fs');
  const lee = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.equal(lee('../../app/api/socios/eliminar/route.ts').match(/await borrarTerceros\(/g)?.length, 2);
  assert.match(lee('../../app/api/socios/eliminar/route.ts'), /await purgarConstanciaAnotando\(admin, studioId, socioId,/);
  assert.match(lee('../retencion/avanzar-ciclo-estudios-vencidos.ts'), /await purgarEnviosDeSocias\([^\n]+\n\s+const hecho = await purgaEnBd\(admin, s\.id, true\)/);
});

test('sin poder escribir la constancia no se envía nada', async () => {
  const e = escenario([], null, 'webhook_events');
  await assert.rejects(e.enviar(), /sin conexión/);
  assert.equal(e.enviados.length, 0);
});

test('oposición o limitación, pendiente o atendida: no se envía; rechazada o supresión, sí', async () => {
  const pide = (tipo: string, estado: string) => escenario([{ studio_id: 'st', socio_id: 's1', tipo, estado }]);
  for (const [tipo, estado] of [['oposicion', 'pendiente'], ['limitacion', 'resuelta']]) {
    assert.equal(await pide(tipo, estado).enviar(), 0, `${tipo} ${estado}`);
  }
  assert.equal(await pide('oposicion', 'rechazada').enviar(), 1);
  assert.equal(await pide('supresion', 'pendiente').enviar(), 1);
});

test('si no se pueden leer las oposiciones, lanza: no se escribe a nadie', async () => {
  await assert.rejects(sociasOpuestas(base({}, 'solicitudes_derechos'), 'st', ['s1']), /sin conexión/);
});

test('el flujo marca por tanda, filtra opuestas antes de preparar y de avisar, y Sentry no puede tumbarlo', async () => {
  const { readFileSync } = await import('node:fs');
  const w = readFileSync(new URL('../inngest/valoraciones.ts', import.meta.url), 'utf8');
  assert.match(w, /marcar: \(\) => marcarClasePedida\(admin, \{ studioId, sesionId: c\.id, tanda: nowISO \}\)/);
  assert.match(w, /const aQuienes = asistentes\.filter\(a => !opuestas\.has\(a\.socio_id\)\)/);
  assert.match(w, /const lista = pedida\.lista\.filter\(a => !opuestas\.has\(a\.socio_id\)\)/);
  assert.match(w, /try \{\n\s+Sentry\.captureMessage/);
});
