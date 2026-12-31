import { test } from 'node:test';
import assert from 'node:assert/strict';
import { responder, pasoDeId, pasoDeFlow, pasoDeMensaje, pasoDeTexto, W, T, type Accion, type Clase, type Puertos, type ResultadoReserva, textoCondiciones, textoSaldoReparto } from './motor.ts';

const manana = (h: number, dias = 1) => new Date(Date.UTC(2027, 0, 10 + dias, h, 0)).toISOString();
const clase = (id: string, tipoId = 'ref', tipo = 'Reformer', h = 17, dias = 1): Clase =>
  ({ sesionId: id, tipoId, tipo, inicioISO: manana(h, dias), ubicacion: 'Sala 1 · Centro' });

/** Un «motor» ficticio con las plazas compartidas: lo que hace `reservar_plaza` bajo su candado. */
function mundo(opts: { plazas?: Record<string, number>; necesitaPagar?: boolean; aprobacion?: boolean; puerta?: 'firma' | 'preguntas' | 'cerrado' | null; espera?: boolean; controles?: Puertos['controles']; detalle?: Awaited<ReturnType<Puertos['detalle']>>; reparto?: Awaited<ReturnType<Puertos['saldoReparto']>>; bonos?: Awaited<ReturnType<Puertos['bonos']>> } = {}) {
  const plazas = { ...(opts.plazas ?? { a: 1, b: 3 }) };
  const clases = [clase('a'), clase('b', 'ref', 'Reformer', 18), clase('c', 'mat', 'Mat', 10, 2)];
  const llamadas: string[] = [];
  const mias = [{ reservaId: 'r-1', clase: clases[1], enEspera: false }];
  const puertos = (nombre: string): Puertos => ({
    controles: opts.controles ?? { pago: true, plazaFija: true },
    async misReservas() { return mias; },
    async detalle() { return opts.detalle ?? { cobertura: { puede: true, origen: 'bono', nombre: 'Bono 8', quedan: 5 }, plazoHoras: 12, reparto: [] }; },
    async saldoReparto() { return opts.reparto ?? []; },
    async anular(id) { llamadas.push(`anular:${id}`); mias.splice(0, 1); return { ok: true, tardia: false, bonoDevuelto: true }; },
    async bonos() { return opts.bonos ?? []; },
    estudio: { nombre: 'Estudio Ficticio', urlApp: 'https://t.test/portal/ficticio' },
    socia: { nombre },
    async clasesConPlaza() { return clases.filter((c) => (plazas[c.sesionId] ?? 0) > 0); },
    async clasesParaFija() { return clases; },
    async clase(id) { return clases.find((c) => c.sesionId === id) ?? null; },
    async puerta() { return opts.puerta ?? null; },
    async reservar(id, o): Promise<ResultadoReserva> {
      llamadas.push(`reservar:${nombre}:${id}:${o.permitirEspera}`);
      if (opts.necesitaPagar) return { ok: false, codigo: 'sin-plan', error: 'Necesitas un plan' };
      if (opts.aprobacion) return { ok: true, estado: 'PENDIENTE_APROBACION' };
      if ((plazas[id] ?? 0) <= 0) return o.permitirEspera ? { ok: true, estado: 'LISTA_ESPERA' } : { ok: false, codigo: 'aforo-lleno', error: 'Esta clase está completa' };
      plazas[id]--; return { ok: true, estado: 'CONFIRMADA' };
    },
    async ofrecerPago() { llamadas.push('pago'); return { tipo: 'enlace', url: 'https://t.test/whatsapp/pagar/TOKEN', importeCentimos: 1800, expira: new Date(Date.UTC(2027, 0, 10, 17, 45)) }; },
    async permiteEspera() { return opts.espera ?? true; },
    async solicitarFija(id) { llamadas.push(`fija:${id}`); return { ok: true, resuelta: false }; },
    async info() { return { proximas: clases.slice(0, 2), tarifas: [{ nombre: 'Clase suelta', precio: '18,00 €', detalle: null }], enlace: null }; },
    async pausarParaHumano() { llamadas.push('humano'); return { avisado: true }; },
  });
  return { puertos, llamadas, plazas };
}
const textos = (as: Accion[]) => as.map((a) => a.texto).join('\n---\n');

test('los ids de los botones se interpretan y lo raro se ignora', () => {
  assert.deepEqual(pasoDeId(W.sesion('r', 'abc-1')), { t: 'sesion', modo: 'r', sesionId: 'abc-1' });
  assert.deepEqual(pasoDeId(W.dia('f', 'ref', '2027-01-11')), { t: 'dia', modo: 'f', tipoId: 'ref', dia: '2027-01-11' });
  assert.equal(pasoDeId('w:ok:r:../../etc'), null);
  assert.equal(pasoDeId('w:ok:x:abc'), null);
  assert.equal(pasoDeId('c1:123'), null); // los ids del chat de siempre no son de este motor
});

test('un Flow solo aporta la clase; un JSON roto o con una clase rara no hace nada', () => {
  assert.deepEqual(pasoDeFlow('{"sesion_id":"s-1","actividad":"x"}'), { t: 'sesion', modo: 'r', sesionId: 's-1' });
  assert.equal(pasoDeFlow('{"sesion_id":"s 1; drop"}'), null);
  assert.equal(pasoDeFlow('no json'), null);
  assert.deepEqual(pasoDeMensaje({ type: 'interactive', interactive: { nfm_reply: { response_json: '{"sesion_id":"s-2","modo":"f"}' } } }), { t: 'sesion', modo: 'f', sesionId: 's-2' });
});

test('un texto libre nunca ejecuta: reservar y plaza fija solo abren la lista; hablar pausa', () => {
  assert.deepEqual(pasoDeTexto('quiero reservar'), { t: 'inicio', modo: 'r' });
  assert.deepEqual(pasoDeTexto('quiero una plaza fija'), { t: 'inicio', modo: 'f' });
  assert.deepEqual(pasoDeTexto('quiero hablar con una persona'), { t: 'humano' });
  assert.deepEqual(pasoDeTexto('hola'), { t: 'menu' });
});

const APAGADOS = { pago: false, plazaFija: false };

test('el menú de la primera fase: cuatro opciones; la plaza fija solo aparece con su control encendido', async () => {
  const filas = async (controles: Puertos['controles']) =>
    ((await responder({ t: 'menu' }, mundo({ controles }).puertos('Ana')))[0] as Extract<Accion, { t: 'lista' }>).filas.map((f) => f.titulo);
  assert.deepEqual(await filas(APAGADOS), ['Reservar clase', 'Ver mis reservas', 'Consultar mi bono', 'Hablar con el estudio']);
  assert.deepEqual(await filas({ pago: false, plazaFija: true }), ['Reservar clase', 'Pedir plaza fija', 'Ver mis reservas', 'Consultar mi bono', 'Hablar con el estudio']);
});

test('con la plaza fija apagada, un botón viejo o un Flow no piden nada', async () => {
  const m = mundo({ controles: APAGADOS });
  for (const paso of [{ t: 'inicio', modo: 'f' }, { t: 'sesion', modo: 'f', sesionId: 'b' }, { t: 'confirmar', modo: 'f', sesionId: 'b' }] as const) {
    assert.match(textos(await responder(paso, m.puertos('Ana'))), /todavía no se pide por aquí/);
  }
  assert.deepEqual(m.llamadas, []);
});

test('con el pago apagado no se crea ningún enlace', async () => {
  const m = mundo({ necesitaPagar: true, controles: APAGADOS });
  const as = await responder({ t: 'confirmar', modo: 'r', sesionId: 'b' }, m.puertos('Ana'));
  assert.match(textos(as), /por aquí no se cobra/);
  assert.ok(!as.some((a) => a.t === 'enlace'));
  assert.ok(!m.llamadas.includes('pago'));
});

test('ver y cancelar: se confirma antes, se cancela una vez y un segundo toque no cancela otra', async () => {
  const m = mundo();
  const [lista] = await responder({ t: 'reservas' }, m.puertos('Ana'));
  assert.equal((lista as Extract<Accion, { t: 'lista' }>).filas[0].id, W.anular('r-1'));
  const antes = textos(await responder({ t: 'anular', reservaId: 'r-1' }, m.puertos('Ana')));
  assert.match(antes, /¿Confirmas la cancelación\?/);
  assert.match(antes, /penalización/);
  assert.deepEqual(m.llamadas, []);
  assert.match(textos(await responder({ t: 'anular-ok', reservaId: 'r-1' }, m.puertos('Ana'))), /Cancelamos tu clase/);
  assert.match(textos(await responder({ t: 'anular-ok', reservaId: 'r-1' }, m.puertos('Ana'))), /ya no está/);
  assert.deepEqual(m.llamadas, ['anular:r-1']);
});

test('una reserva que no es suya no se cancela', async () => {
  const m = mundo();
  await responder({ t: 'anular-ok', reservaId: 'de-otra' }, m.puertos('Ana'));
  assert.deepEqual(m.llamadas, []);
});

test('mi bono: sesiones y caducidad; una cuota repartida no inventa un saldo', async () => {
  const bonos = [{ nombre: 'Bono 8', quedan: 1, caducaEl: '2027-02-03', repartido: false }, { nombre: 'Mix 4', quedan: 4, caducaEl: null, repartido: true }];
  const t = textos(await responder({ t: 'bono' }, mundo({ bonos }).puertos('Ana')));
  assert.match(t, /Te queda 1 sesión · caduca el 3 de febrero/);
  assert.match(t, /repartidas por actividad/);
  assert.doesNotMatch(t, /Te quedan 4/);
});

test('«cancelar mi reserva» y «cuántas sesiones me quedan» abren lo suyo sin ejecutar nada', () => {
  assert.deepEqual(pasoDeTexto('quiero cancelar mi reserva'), { t: 'reservas' });
  assert.deepEqual(pasoDeTexto('¿cuántas sesiones me quedan?'), { t: 'bono' });
});

test('solo se ofrecen clases con plaza real: la llena no sale ni como actividad ni como hora', async () => {
  const m = mundo({ plazas: { a: 0, b: 2, c: 0 } });
  const [inicio] = await responder({ t: 'inicio', modo: 'r' }, m.puertos('Ana'));
  // Solo queda Reformer (b): una sola actividad y un solo día → salta directo a las horas.
  assert.equal(inicio.t, 'lista');
  const filas = (inicio as Extract<Accion, { t: 'lista' }>).filas;
  assert.equal(filas.length, 1);
  assert.equal(filas[0].id, W.sesion('r', 'b'));
});

test('plaza fija sí lista clases llenas (se pide, no se reserva)', async () => {
  const m = mundo({ plazas: { a: 0, b: 0, c: 0 } });
  const [inicio] = await responder({ t: 'inicio', modo: 'f' }, m.puertos('Ana'));
  assert.equal(inicio.t, 'lista');
});

test('reserva con derecho: «Reserva confirmada» con fecha, hora y ubicación SOLO tras crearla', async () => {
  const m = mundo();
  const as = await responder({ t: 'confirmar', modo: 'r', sesionId: 'b' }, m.puertos('Ana'));
  assert.match(textos(as), /Reserva confirmada/);
  assert.match(textos(as), /18:00|19:00/); // hora de Madrid
  assert.match(textos(as), /Sala 1 · Centro/);
  assert.equal(m.plazas.b, 2);
  assert.deepEqual(m.llamadas, ['reservar:Ana:b:false']);
});

test('dos personas a por la última plaza: una confirma; la otra NO oye «confirmada», recibe otras horas y lista de espera sin apuntarla', async () => {
  const m = mundo({ plazas: { a: 1, b: 3 } });
  const [ana, bea] = await Promise.all([
    responder({ t: 'confirmar', modo: 'r', sesionId: 'a' }, m.puertos('Ana')),
    responder({ t: 'confirmar', modo: 'r', sesionId: 'a' }, m.puertos('Bea')),
  ]);
  const confirmadas = [ana, bea].filter((as) => /Reserva confirmada/.test(textos(as)));
  assert.equal(confirmadas.length, 1);
  const perdedora = [ana, bea].find((as) => !/Reserva confirmada/.test(textos(as)))!;
  assert.match(textos(perdedora), /se acaba de llenar/);
  assert.ok(perdedora.some((a) => a.t === 'lista' && a.filas.some((f) => f.id === W.sesion('r', 'b'))), 'ofrece otra hora con plaza');
  assert.ok(perdedora.some((a) => a.t === 'botones' && a.botones.some((b) => b.id === W.espera('a'))), 'ofrece la lista de espera');
  assert.equal(m.llamadas.filter((l) => l.endsWith(':true')).length, 0, 'nadie fue a la espera sin pedirlo');
  assert.equal(m.plazas.a, 0);
});

test('la lista de espera solo se usa cuando ella la pide, y se dice que NO tiene plaza', async () => {
  const m = mundo({ plazas: { a: 0, b: 1 } });
  const as = await responder({ t: 'espera', sesionId: 'a' }, m.puertos('Bea'));
  assert.match(textos(as), /lista de espera/);
  assert.match(textos(as), /NO tienes plaza/);
  assert.deepEqual(m.llamadas, ['reservar:Bea:a:true']);
});

test('clase llena sin lista de espera: no se ofrece espera', async () => {
  const m = mundo({ plazas: { a: 0, b: 1 }, espera: false });
  const as = await responder({ t: 'confirmar', modo: 'r', sesionId: 'a' }, m.puertos('Bea'));
  assert.ok(!as.some((a) => a.t === 'botones' && a.botones.some((b) => b.id === W.espera('a'))));
  assert.match(textos(as), /no tiene lista de espera/);
});

test('sin bono ni cuota: enlace de pago con precio y caducidad; NO dice reservada y la plaza no se descuenta', async () => {
  const m = mundo({ necesitaPagar: true });
  const as = await responder({ t: 'confirmar', modo: 'r', sesionId: 'b' }, m.puertos('Ana'));
  const enlace = as.find((a) => a.t === 'enlace') as Extract<Accion, { t: 'enlace' }>;
  assert.equal(enlace.url, 'https://t.test/whatsapp/pagar/TOKEN');
  assert.match(enlace.texto, /18,00/);
  assert.match(enlace.texto, /caduca a las/);
  assert.match(enlace.texto, /NO está reservada hasta que se confirme el pago/);
  assert.doesNotMatch(textos(as), /Reserva confirmada/);
  assert.equal(m.plazas.b, 3);
});

test('plaza fija con aprobación: «Solicitud enviada», nunca «Reserva confirmada» ni «concedida»', async () => {
  const m = mundo();
  const as = await responder({ t: 'confirmar', modo: 'f', sesionId: 'b' }, m.puertos('Ana'));
  assert.match(textos(as), /Solicitud enviada/);
  assert.doesNotMatch(textos(as), /confirmada|concedida/i);
  assert.deepEqual(m.llamadas, ['fija:b']);
});

test('reserva que el estudio debe aprobar: «Solicitud enviada», no confirmada', async () => {
  const as = await responder({ t: 'confirmar', modo: 'r', sesionId: 'b' }, mundo({ aprobacion: true }).puertos('Ana'));
  assert.match(textos(as), /Solicitud enviada/);
  assert.match(textos(as), /NO está confirmada/);
  assert.doesNotMatch(textos(as), /✅/);
});

test('falta una firma: enlace al paso web y el botón «Ya lo he hecho» conserva LA MISMA clase; no se reserva', async () => {
  const m = mundo({ puerta: 'firma' });
  const as = await responder({ t: 'confirmar', modo: 'r', sesionId: 'b' }, m.puertos('Ana'));
  assert.ok(as.some((a) => a.t === 'enlace' && a.url === 'https://t.test/portal/ficticio'));
  assert.ok(as.some((a) => a.t === 'botones' && a.botones.some((b) => b.id === W.confirmar('r', 'b'))));
  assert.equal(m.llamadas.length, 0);
});

test('suspendido o con la página oculta: se remite a la app y no se reserva', async () => {
  const m = mundo({ puerta: 'cerrado' });
  assert.match(textos(await responder({ t: 'confirmar', modo: 'r', sesionId: 'b' }, m.puertos('Ana'))), /No lo puedo hacer por aquí|no lo puedo hacer por aquí/i);
  assert.equal(m.llamadas.length, 0);
});

test('«Hablar con el estudio» pausa las respuestas automáticas', async () => {
  const m = mundo();
  const as = await responder({ t: 'humano' }, m.puertos('Ana'));
  assert.deepEqual(m.llamadas, ['humano']);
  assert.match(textos(as), /dejo de contestar automáticamente/);
  assert.equal(T.humano, textos(as));
});

test('el vínculo por «teléfono único» no vale solo: se comprueba en cada mensaje; el confirmado con su cuenta sí', async () => {
  const { vinculosFiables } = await import('./contacto.ts');
  assert.deepEqual(vinculosFiables([{ origen: 'telefono-unico', s: 1 }, { origen: 'vinculacion', s: 2 }]), [{ origen: 'vinculacion', s: 2 }]);
});

test('caso ROOM 58 (ficticio): antes de confirmar, coste, saldo por actividad y plazo; después, el saldo que devuelve el motor', async () => {
  const clase = { sesionId: 'x', tipoId: 't', tipo: 'Reformer', inicioISO: '2027-01-19T16:00:00Z' } as Parameters<typeof textoCondiciones>[0];
  const fila = (actividad: string, quedan: number) => ({ actividad, quedan, hasta: '2027-01-31' });
  const antes = textoCondiciones(clase, { cobertura: { puede: true, origen: 'cuota', nombre: 'Mix 4' }, plazoHoras: 24, reparto: [fila('Reformer', 1), fila('suelo', 2)] }, new Date('2027-01-15T10:00:00Z'));
  assert.match(antes, /Incluida en Mix 4/);
  assert.match(antes, /Te queda 1 sesión de Reformer y 2 de suelo \(hasta el 31 de enero\)/);
  assert.match(antes, /sin perderla hasta el .*\(24 h antes\)/);
  assert.equal(textoSaldoReparto([fila('Reformer', 0), fila('suelo', 2)]), 'Te quedan 0 sesiones de Reformer y 2 de suelo (hasta el 31 de enero).');
  assert.equal(textoSaldoReparto([]), null);
});

test('un rechazo del motor se dice antes de pedir confirmación', async () => {
  const m = mundo({ detalle: { cobertura: { puede: false, codigo: 'limite-semanal', error: 'Ya has usado tus clases de la semana.' }, plazoHoras: 12, reparto: [] } });
  const as = await responder({ t: 'sesion', modo: 'r', sesionId: 'b' }, m.puertos('Ana'));
  assert.match(textos(as), /Ya has usado tus clases/);
  assert.doesNotMatch(textos(as), /¿Lo confirmo\?/);
});

test('«mañana a las 18:00» saca los huecos de ese día de golpe, y cada fila es ya una clase', async () => {
  // «Hoy» es el 10-ene-2027, así que «mañana» es el día de las clases a y b.
  const hoy = new Date('2027-01-10T09:00:00Z');
  const paso = pasoDeTexto('¿hay hueco mañana a las 18:00?', hoy);
  assert.deepEqual(paso, { t: 'huecos', dia: '2027-01-11', minutos: 18 * 60 });
  const m = mundo({ plazas: { a: 1, b: 3, c: 1 } });
  const [a] = await responder(paso, m.puertos('Ana'));
  assert.equal(a.t, 'lista');
  const filas = (a as Extract<Accion, { t: 'lista' }>).filas;
  assert.deepEqual(filas.map((f) => f.id), [W.sesion('r', 'a'), W.sesion('r', 'b'), W.porActividad]);
  assert.deepEqual(m.llamadas, []);
});

test('un día sin huecos lo dice y enseña los siguientes; sin clases, ofrece hablar', async () => {
  const [a] = await responder({ t: 'huecos', dia: '2027-01-10' }, mundo({ plazas: { a: 1, b: 3, c: 1 } }).puertos('Ana'));
  assert.match(a.texto, /no quedan huecos/);
  assert.equal((a as Extract<Accion, { t: 'lista' }>).filas.length, 3);
  const [vacio] = await responder({ t: 'huecos' }, mundo({ plazas: { a: 0, b: 0 , c: 0 } }).puertos('Ana'));
  assert.equal(vacio.t, 'botones');
});

test('lo que se entiende de un texto: días, horas y lo que no es ni una cosa ni otra', () => {
  const hoy = new Date('2027-01-10T09:00:00Z'); // domingo
  assert.deepEqual(pasoDeTexto('pasado mañana', hoy), { t: 'huecos', dia: '2027-01-12' });
  assert.deepEqual(pasoDeTexto('el viernes a las 6', hoy), { t: 'huecos', dia: '2027-01-15', minutos: 18 * 60 });
  assert.deepEqual(pasoDeTexto('algo por la mañana a las 9h', hoy), { t: 'huecos', minutos: 9 * 60 });
  assert.deepEqual(pasoDeTexto('hay clase?', hoy), { t: 'inicio', modo: 'r' });
  assert.deepEqual(pasoDeTexto('tengo 2 niños', hoy), { t: 'menu' });
  assert.deepEqual(pasoDeTexto('cancelar la de mañana', hoy), { t: 'reservas' });
});

test('la confirmación enlaza a la reserva en la app y no manda ningún QR ni código', async () => {
  const [a] = await responder({ t: 'confirmar', modo: 'r', sesionId: 'a' }, mundo().puertos('Ana'));
  assert.match(a.texto, /Reserva confirmada/);
  assert.ok(a.texto.includes('https://t.test/portal/ficticio/mis-reservas'));
  assert.equal(a.t, 'botones');
});

test('«esta mañana» es hoy, no mañana', () => {
  assert.deepEqual(pasoDeTexto('hay algo esta mañana?', new Date('2027-01-10T07:00:00Z')), { t: 'huecos', dia: '2027-01-10' });
});
