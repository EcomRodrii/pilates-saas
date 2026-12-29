import test from 'node:test';
import assert from 'node:assert/strict';
import { addDias, etiquetaDia, euros, eurosCortos, fechaCorta, fechaLarga, horaFin, hoyISO, metodoPagoTexto, relativo, saludo } from './formato.ts';

// El grupo que de verdad importa: la fecha se calcula en Madrid, no en UTC.
// El paquete de diseño usa `new Date().toISOString().slice(0,10)`, que en
// España está mal dos horas cada día — de 00:00 a 02:00 devuelve el día
// anterior. Con eso, el horario abre en el día equivocado justo cuando alguien
// mira la app por la noche.

test('hoyISO usa la zona de Madrid, no UTC', () => {
  // 23:30 UTC del 3 de septiembre = 01:30 del 4 en Madrid (verano, UTC+2).
  assert.equal(hoyISO(new Date('2026-09-03T23:30:00Z')), '2026-09-04');
  // Y en invierno (UTC+1) el corte sigue estando en la medianoche de Madrid.
  assert.equal(hoyISO(new Date('2026-12-03T23:30:00Z')), '2026-12-04');
  // A media tarde no hay duda posible.
  assert.equal(hoyISO(new Date('2026-09-03T15:00:00Z')), '2026-09-03');
});

test('addDias no se cae en el cambio de hora', () => {
  // Último domingo de octubre de 2026: el 25 se atrasa el reloj. Construir a
  // medianoche local podría tirar la fecha al día anterior.
  assert.equal(addDias('2026-10-24', 1), '2026-10-25');
  assert.equal(addDias('2026-10-25', 1), '2026-10-26');
  // Y en el adelanto de marzo.
  assert.equal(addDias('2026-03-28', 1), '2026-03-29');
  assert.equal(addDias('2026-03-29', 1), '2026-03-30');
});

test('addDias cruza mes y año', () => {
  assert.equal(addDias('2026-01-31', 1), '2026-02-01');
  assert.equal(addDias('2026-12-31', 1), '2027-01-01');
  assert.equal(addDias('2026-03-01', -1), '2026-02-28');
});

// Sentry JAVASCRIPT-NEXTJS-36/37 (29-sep, iPhone/Safari 17.3.1): una fecha que
// no reparsea tumbaba TODA la pantalla en `.format()` — no solo esa fecha, ni
// siquiera solo la de `iso` (`etiquetaDia` llama a `addDias(hoy, 1)`, y si
// `hoy` mismo saliera mal formado de `hoyISO()` en algún motor, antes no había
// ninguna guarda). Mismo motivo por el que `comoFecha` ya era defensiva desde
// #1797 — `addDias` se había quedado sin esa protección.
test('addDias con una fecha que no reparsea no revienta: devuelve la entrada tal cual', () => {
  for (const malo of ['', 'no-es-una-fecha', '2026-13-45']) {
    assert.doesNotThrow(() => addDias(malo, 1), `addDias(${JSON.stringify(malo)}, 1)`);
    assert.equal(addDias(malo, 1), malo, `addDias(${JSON.stringify(malo)}, 1)`);
  }
});

test('etiquetaDia no revienta ni siquiera si el "hoy" que le pasan está mal formado', () => {
  assert.doesNotThrow(() => etiquetaDia('2026-09-04', 'no-es-una-fecha'));
  // `iso` sigue siendo una fecha válida: cae al camino normal (ni Hoy ni Mañana).
  assert.equal(etiquetaDia('2026-09-04', 'no-es-una-fecha'), 'Vie 4');
});

test('etiquetaDia nombra hoy y mañana, y el resto por su día', () => {
  assert.equal(etiquetaDia('2026-09-03', '2026-09-03'), 'Hoy');
  assert.equal(etiquetaDia('2026-09-04', '2026-09-03'), 'Mañana');
  assert.equal(etiquetaDia('2026-09-05', '2026-09-03'), 'Sáb 5');
});

test('fechaCorta y fechaLarga en castellano', () => {
  assert.equal(fechaCorta('2026-09-04'), 'vie 4 sep');
  assert.equal(fechaLarga('2026-09-04'), 'viernes 4 de septiembre');
});

test('saludo cambia con la hora de Madrid', () => {
  assert.match(saludo('Ana', new Date('2026-09-03T07:00:00Z')), /^Buenos días, Ana$/);   // 09:00
  assert.match(saludo('Ana', new Date('2026-09-03T15:00:00Z')), /^Buenas tardes, Ana$/); // 17:00
  assert.match(saludo('Ana', new Date('2026-09-03T21:00:00Z')), /^Buenas noches, Ana$/); // 23:00
});

test('saludo sin nombre no deja una coma colgando', () => {
  // Pasa de verdad: una socia dada de alta por el webhook puede no tener nombre.
  assert.equal(saludo('', new Date('2026-09-03T07:00:00Z')), 'Buenos días');
});

test('euros con el formato español: en la app, siempre con sus dos decimales; en la web pública, solo si los hay', () => {
  assert.equal(euros(18), '18,00 €');
  assert.equal(euros(18.5), '18,50 €');
  assert.equal(euros(0), '0,00 €');
  assert.equal(eurosCortos(18), '18 €');
  assert.equal(eurosCortos(18.5), '18,5 €');
});

test('horaFin suma la duración', () => {
  assert.equal(horaFin('10:00', 55), '10:55');
  assert.equal(horaFin('23:30', 60), '00:30'); // cruzar medianoche no rompe
  assert.equal(horaFin('09:05', 50), '09:55');
});

test('relativo redondea como habla una persona', () => {
  const t = (min: number) => relativo(new Date(Date.UTC(2026, 8, 3, 12, 0) - min * 60000).toISOString(), new Date(Date.UTC(2026, 8, 3, 12, 0)));
  assert.equal(t(20), 'hace 20 min');
  assert.equal(t(0), 'hace 1 min'); // nunca «hace 0 min»
  assert.equal(t(180), 'hace 3 h');
  assert.equal(t(60 * 24), 'ayer');
  assert.equal(t(60 * 24 * 3), 'hace 3 días');
});

// ── Fechas que no son fechas ────────────────────────────────────────────────
// No es un caso hipotético: `proyectarPagos` pone `fecha: ''` cuando un recibo
// no tiene ni cobro ni vencimiento, y con eso la pantalla de Pagos enseñaba
// «undefined NaN undefined» — dos veces, en la lista y en el detalle.
// `etiquetaDia` era peor: leía `undefined[0]` y LANZABA.

test('una fecha vacía o inválida no se pinta, y sobre todo no revienta', () => {
  for (const malo of ['', '   ', 'no-es-una-fecha', '2026-13-45']) {
    assert.equal(fechaCorta(malo), '', `fechaCorta(${JSON.stringify(malo)})`);
    assert.equal(fechaLarga(malo), '', `fechaLarga(${JSON.stringify(malo)})`);
    assert.doesNotThrow(() => etiquetaDia(malo), `etiquetaDia(${JSON.stringify(malo)})`);
    assert.equal(etiquetaDia(malo), '', `etiquetaDia(${JSON.stringify(malo)})`);
  }
});

test('una fecha buena sigue saliendo igual que antes', () => {
  assert.equal(fechaCorta('2026-09-04'), 'vie 4 sep');
  assert.equal(fechaLarga('2026-09-04'), 'viernes 4 de septiembre');
  assert.equal(etiquetaDia('2026-09-04', '2026-09-10'), 'Vie 4');
});

test('el método de cobro no se le enseña al cliente en mayúsculas de enum', () => {
  // Los cinco que hay en producción hoy.
  assert.equal(metodoPagoTexto('TARJETA'), 'Tarjeta');
  assert.equal(metodoPagoTexto('EFECTIVO'), 'Efectivo');
  assert.equal(metodoPagoTexto('TRANSFERENCIA'), 'Transferencia');
  assert.equal(metodoPagoTexto('BIZUM'), 'Bizum');
  // ⚠️ «SEPA» no es solo un problema de mayúsculas: es el nombre del esquema
  // europeo de adeudos, no algo que nadie reconozca. Mismo texto que el panel.
  assert.equal(metodoPagoTexto('SEPA'), 'Domiciliación bancaria');
});

test('sin método no se inventa ninguno, y uno desconocido no se traga', () => {
  // `recibos.metodo_cobro` es NULL en 38 recibos de producción (un cobro en
  // mano que nadie marcó). `unir` se encarga de que no quede el punto colgando.
  assert.equal(metodoPagoTexto(null), '');
  assert.equal(metodoPagoTexto(undefined), '');
  assert.equal(metodoPagoTexto(''), '');
  // Un valor nuevo en la columna tiene que VERSE para poder añadirlo al mapa,
  // no desaparecer de la pantalla dejando la línea a medias.
  assert.equal(metodoPagoTexto('CRIPTO'), 'CRIPTO');
});
