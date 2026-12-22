import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barraDePremios, siguientePremio, canjesDe, creditosPorAsistir, formasDeGanar, hayGamificacion, logrosDe, nivelDe, premioPorInvitar, recompensasDe, retosDe } from './gamificacion.ts';

const niveles = [
  { id: 'n1', nombre: 'Inicio', orden: 1, umbralCreditos: 0, color: '#aaa', icono: '🌱', beneficios: null },
  { id: 'n2', nombre: 'Constante', orden: 2, umbralCreditos: 100, color: '#bbb', icono: '⭐', beneficios: null },
  { id: 'n3', nombre: 'Veterana', orden: 3, umbralCreditos: 500, color: '#ccc', icono: '🏆', beneficios: '10% en bonos' },
];

test('el nivel sale del total GANADO, no del saldo: canjear no baja de nivel', () => {
  // Ha ganado 250 históricos aunque le queden 5 de saldo: sigue en Constante.
  const v = nivelDe(250, niveles);
  assert.equal(v.actual?.nombre, 'Constante');
  assert.equal(v.siguiente?.nombre, 'Veterana');
  assert.equal(v.faltan, 250);
  assert.equal(Math.round(v.progreso * 100), 38); // (250-100)/(500-100)
});

test('sin créditos, el primer nivel si su umbral es 0; en el último, no falta nada', () => {
  assert.equal(nivelDe(0, niveles).actual?.nombre, 'Inicio');
  const tope = nivelDe(900, niveles);
  assert.equal(tope.actual?.nombre, 'Veterana');
  assert.equal(tope.siguiente, null);
  assert.equal(tope.faltan, null);
  assert.equal(tope.progreso, 1);
});

test('un estudio sin niveles configurados no tiene nivel que enseñar', () => {
  assert.deepEqual(nivelDe(300, []), { actual: null, siguiente: null, faltan: null, progreso: 0 });
});

test('si el primer umbral no es 0, por debajo aún no hay nivel', () => {
  const v = nivelDe(50, [{ id: 'x', nombre: 'Plata', orden: 1, umbralCreditos: 100, color: '#a', icono: '🥈', beneficios: null }]);
  assert.equal(v.actual, null);
  assert.equal(v.siguiente?.nombre, 'Plata');
  assert.equal(v.faltan, 50);
});

const logros = [
  { id: 'l1', nombre: 'Primeros pasos', descripcion: null, umbral: 5, icono: '👣', creditosRecompensa: 10, activo: true },
  { id: 'l2', nombre: 'Diez clases', descripcion: null, umbral: 10, icono: '🔟', creditosRecompensa: 20, activo: true },
  { id: 'l3', nombre: 'Retirado', descripcion: null, umbral: 3, icono: '🚫', creditosRecompensa: 5, activo: false },
];

test('logros: primero lo que falta y más cerca está, después lo conseguido', () => {
  const v = logrosDe(logros, [
    { achievementId: 'l1', progresoActual: 5, completado: true, completadoEn: '2026-09-01' },
    { achievementId: 'l2', progresoActual: 8, completado: false, completadoEn: null },
  ]);
  assert.deepEqual(v.map((x) => x.nombre), ['Diez clases', 'Primeros pasos']);
  assert.equal(v[0].progresoActual, 8);
  assert.equal(v[1].completado, true);
});

test('un logro desactivado no se enseña, y sin progreso empieza a cero', () => {
  const v = logrosDe(logros, []);
  assert.equal(v.length, 2);
  assert.ok(v.every((x) => x.progresoActual === 0 && !x.completado));
});

const retos = [
  { id: 'r1', nombre: 'Septiembre activo', descripcion: null, icono: '🔥', objetivo: 12, fechaInicio: '2026-09-01', fechaFin: '2026-09-30', creditosRecompensa: 50 },
  { id: 'r2', nombre: 'Terminado', descripcion: null, icono: '⏰', objetivo: 8, fechaInicio: '2026-08-01', fechaFin: '2026-08-31', creditosRecompensa: 30 },
  { id: 'r3', nombre: 'Aún no empieza', descripcion: null, icono: '📅', objetivo: 5, fechaInicio: '2026-10-01', fechaFin: '2026-10-31', creditosRecompensa: 20 },
];

test('solo los retos vigentes hoy: ni terminados ni futuros', () => {
  const v = retosDe(retos, [], [], '2026-09-05');
  assert.deepEqual(v.map((x) => x.nombre), ['Septiembre activo']);
  assert.equal(v[0].diasRestantes, 25);
});

test('el reto lleva su progreso y si está apuntada; el que acaba antes va primero', () => {
  const dos = [...retos, { id: 'r4', nombre: 'Acaba ya', descripcion: null, icono: '⚡', objetivo: 3, fechaInicio: '2026-09-01', fechaFin: '2026-09-07', creditosRecompensa: 10 }];
  const v = retosDe(dos, [{ challengeId: 'r1', progresoActual: 7, completado: false, completadoEn: null }], ['r1'], '2026-09-05');
  assert.deepEqual(v.map((x) => x.nombre), ['Acaba ya', 'Septiembre activo']);
  const sept = v.find((x) => x.id === 'r1')!;
  assert.equal(sept.progresoActual, 7);
  assert.equal(sept.apuntada, true);
});

// G-09: el panel guarda el inicio como medianoche UTC; el reto debe verse desde el primer día.
test('un reto se ve el mismo día de su inicio aunque llegue como instante UTC', () => {
  const r = { id: 'rx', nombre: 'Hoy empieza', descripcion: null, icono: '🚀', objetivo: 3, fechaInicio: '2026-10-17T00:00:00.000Z', fechaFin: '2026-10-23T21:59:59.000Z', creditosRecompensa: 0 };
  assert.deepEqual(retosDe([r], [], [], '2026-10-17').map((x) => x.id), ['rx']);
  assert.equal(retosDe([r], [], [], '2026-10-16').length, 0);
  // El último día también se ve, y los días restantes salen de la fecha de Madrid.
  const ultimo = retosDe([r], [], [], '2026-10-23');
  assert.equal(ultimo.length, 1);
  assert.equal(ultimo[0].diasRestantes, 0);
  assert.equal(retosDe([r], [], [], '2026-10-24').length, 0);
});

test('retos: con inscripción por defecto; solo «del estudio» llega sin botón', () => {
  const base = { descripcion: null, icono: '🔥', objetivo: 3, fechaInicio: '2026-09-01', fechaFin: '2026-09-30', creditosRecompensa: 0 };
  const v = retosDe([
    { ...base, id: 'a', nombre: 'A' },
    { ...base, id: 'b', nombre: 'B', alcance: 'INSCRIPCION' },
    { ...base, id: 'c', nombre: 'C', alcance: 'ESTUDIO' },
  ], [], [], '2026-09-05');
  assert.deepEqual(v.map((x) => [x.id, x.conInscripcion]), [['a', true], ['b', true], ['c', false]]);
});

const premios = [
  { id: 'p1', nombre: 'Clase suelta', descripcion: null, costeCreditos: 100, icono: '🎟', activo: true, stock: null },
  { id: 'p2', nombre: 'Camiseta', descripcion: null, costeCreditos: 300, icono: '👕', activo: true, stock: 2 },
  { id: 'p3', nombre: 'Agotada', descripcion: null, costeCreditos: 50, icono: '🧦', activo: true, stock: 0 },
  { id: 'p4', nombre: 'Retirada', descripcion: null, costeCreditos: 10, icono: '❌', activo: false, stock: null },
];

test('recompensas: primero lo alcanzable y barato; lo agotado al final y marcado', () => {
  const v = recompensasDe(premios, 150);
  assert.deepEqual(v.map((x) => x.nombre), ['Clase suelta', 'Camiseta', 'Agotada']);
  assert.equal(v[0].alcanzable, true);
  assert.equal(v[1].alcanzable, false);
  assert.equal(v[1].faltan, 150);
  assert.equal(v[2].agotada, true);
  assert.equal(v[2].alcanzable, false, 'agotada no es alcanzable aunque sobre saldo');
});

// ── recompensas: vigencia y límite por socia ─────────────────────────────────
const HOY = '2026-09-08';

test('la vencida NO se enseña; la que aún no empieza SÍ, pero no se puede canjear', () => {
  const v = recompensasDe([
    { id: 'viva', nombre: 'Viva', descripcion: null, costeCreditos: 10, icono: '✅', activo: true, stock: null },
    { id: 'vencida', nombre: 'Vencida', descripcion: null, costeCreditos: 10, icono: '⌛', activo: true, stock: null, disponibleHasta: '2026-09-07' },
    { id: 'futura', nombre: 'Futura', descripcion: null, costeCreditos: 10, icono: '🔜', activo: true, stock: null, disponibleDesde: '2026-10-01' },
  ], 999, HOY);

  // La vencida se va: nadie va a poder canjearla nunca más y sería ruido.
  assert.deepEqual(v.map((x) => x.nombre), ['Viva', 'Futura']);
  // La futura se queda: explica por qué no se puede pulsar y da algo por lo
  // que volver. Desaparecer solo sería un misterio.
  const futura = v.find((x) => x.id === 'futura')!;
  assert.equal(futura.aunNoDisponible, true);
  assert.equal(futura.alcanzable, false, 'con saldo de sobra, pero fuera de ventana');
});

test('el último día de la ventana todavía se enseña y se puede canjear', () => {
  const v = recompensasDe(
    [{ id: 'hoy', nombre: 'Justo hoy', descripcion: null, costeCreditos: 10, icono: '🎯', activo: true, stock: null, disponibleDesde: HOY, disponibleHasta: HOY }],
    999, HOY,
  );
  assert.equal(v.length, 1);
  assert.equal(v[0].alcanzable, true);
  assert.equal(v[0].aunNoDisponible, false);
});

test('la que ya ha canjeado hasta su tope se enseña marcada, no desaparece', () => {
  // Desaparecer daría a entender que el estudio la ha retirado, cuando otra
  // socia sí puede llevársela.
  const premio = { id: 'lim', nombre: 'Una por cabeza', descripcion: null, costeCreditos: 10, icono: '🎁', activo: true, stock: null, limitePorSocia: 1 };
  const agotadaParaElla = recompensasDe([premio], 999, HOY, { lim: 1 });
  assert.equal(agotadaParaElla.length, 1);
  assert.equal(agotadaParaElla[0].limiteAlcanzado, true);
  assert.equal(agotadaParaElla[0].alcanzable, false, 'con saldo de sobra, pero ya la tiene');

  const primeraVez = recompensasDe([premio], 999, HOY, {});
  assert.equal(primeraVez[0].limiteAlcanzado, false);
  assert.equal(primeraVez[0].alcanzable, true);
});

test('sin límite configurado, haberla canjeado veinte veces no la bloquea', () => {
  const v = recompensasDe(
    [{ id: 'libre', nombre: 'Sin tope', descripcion: null, costeCreditos: 10, icono: '♾', activo: true, stock: null }],
    999, HOY, { libre: 20 },
  );
  assert.equal(v[0].limiteAlcanzado, false);
  assert.equal(v[0].alcanzable, true);
});

test('lo que ya no da nada baja del todo; lo canjeable manda', () => {
  const v = recompensasDe([
    { id: 'a', nombre: 'Ya canjeada', descripcion: null, costeCreditos: 10, icono: '🎁', activo: true, stock: null, limitePorSocia: 1 },
    { id: 'b', nombre: 'Futura', descripcion: null, costeCreditos: 10, icono: '🔜', activo: true, stock: null, disponibleDesde: '2026-12-01' },
    { id: 'c', nombre: 'Canjeable', descripcion: null, costeCreditos: 10, icono: '✅', activo: true, stock: null },
  ], 999, HOY, { a: 1 });
  assert.deepEqual(v.map((x) => x.nombre), ['Canjeable', 'Futura', 'Ya canjeada']);
});

test('sin `hoy` ni canjes, el catálogo se comporta como antes', () => {
  // Compatibilidad: los dos argumentos nuevos son opcionales, y quien no los
  // pase no debe empezar a ver recompensas bloqueadas de la nada.
  const v = recompensasDe([
    { id: 'x', nombre: 'Con fechas', descripcion: null, costeCreditos: 10, icono: '📅', activo: true, stock: null, disponibleDesde: '2030-01-01', limitePorSocia: 1 },
  ], 999);
  assert.equal(v.length, 1);
  assert.equal(v[0].alcanzable, true);
});

test('sin nada configurado, la pantalla no debe existir', () => {
  assert.equal(hayGamificacion({ niveles: [], logros: [], retos: [], recompensas: [] }), false);
  assert.equal(hayGamificacion({ niveles: [], logros: [1], retos: [], recompensas: [] }), true);
});

// ── Sus canjes ───────────────────────────────────────────────────────────────
// Esta proyección existe porque NO existía, y eso costó dinero: el 9-sep-2026
// el fundador canjeó una botella, no vio nada más que un aviso que se
// desvanece, y volvió a pulsar. Dos canjes, diez créditos, una botella.

const CATALOGO = [{ id: 'r1', nombre: 'Botella del estudio' }, { id: 'r2', nombre: 'Clase gratis' }];

test('canjesDe: resuelve el nombre y trae código, créditos y fecha', () => {
  const v = canjesDe(
    [{ id: 'c1', catalogItemId: 'r1', estado: 'PENDIENTE', codigo: 'TNT-AH6YDD', creditosGastados: 5, creadoEn: '2026-09-09' }],
    CATALOGO,
  );
  assert.equal(v.length, 1);
  assert.equal(v[0].recompensa, 'Botella del estudio');
  assert.equal(v[0].codigo, 'TNT-AH6YDD');
  assert.equal(v[0].creditos, 5);
  assert.equal(v[0].estado, 'PENDIENTE');
});

test('canjesDe: lo pendiente va primero, y el resto por fecha descendente', () => {
  const v = canjesDe([
    { id: 'viejo', catalogItemId: 'r1', estado: 'ENTREGADO', creadoEn: '2026-09-01' },
    { id: 'nuevo', catalogItemId: 'r1', estado: 'ENTREGADO', creadoEn: '2026-09-08' },
    { id: 'pend', catalogItemId: 'r2', estado: 'PENDIENTE', creadoEn: '2026-08-01' },
  ], CATALOGO);
  // El pendiente es lo único que le queda por hacer (pasar por el estudio),
  // aunque sea el más antiguo de los tres.
  assert.deepEqual(v.map((c) => c.id), ['pend', 'nuevo', 'viejo']);
});

test('canjesDe: un CANCELADO se sigue viendo', () => {
  // Cancelar devuelve créditos y stock. Si la fila desapareciera, a la socia le
  // faltarían créditos sin ninguna línea que lo explicara.
  const v = canjesDe([{ id: 'c1', catalogItemId: 'r1', estado: 'CANCELADO', creditosGastados: 5 }], CATALOGO);
  assert.equal(v.length, 1);
  assert.equal(v[0].estado, 'CANCELADO');
});

test('canjesDe: una recompensa retirada del catálogo no borra su canje', () => {
  // El estudio puede retirar una recompensa; sus canjes viejos siguen
  // existiendo. Esconder la fila dejaría los créditos gastados sin explicar.
  const v = canjesDe([{ id: 'c1', catalogItemId: 'borrada', estado: 'ENTREGADO', creditosGastados: 5 }], CATALOGO);
  assert.equal(v.length, 1);
  assert.match(v[0].recompensa, /retirada/i);
});

test('canjesDe: un estado que no conocemos se trata como pendiente, no se pierde', () => {
  // Un estado nuevo en la base no puede hacer desaparecer un canje de la
  // pantalla: la socia pagó por él.
  const v = canjesDe([{ id: 'c1', catalogItemId: 'r1', estado: 'LO_QUE_SEA' }], CATALOGO);
  assert.equal(v[0].estado, 'PENDIENTE');
});

test('canjesDe: sin canjes, lista vacía y sin reventar', () => {
  assert.deepEqual(canjesDe([], CATALOGO), []);
});

// ── Cómo se ganan ────────────────────────────────────────────────────────────

const regla = (trigger: string, creditos: number, extra: { activa?: boolean; unidadEuros?: number | null; topeMensual?: number | null } = {}) =>
  ({ trigger, creditos, activa: true, unidadEuros: null, topeMensual: null, ...extra });

test('formasDeGanar: solo reglas activas con créditos, en el orden de la pantalla', () => {
  const f = formasDeGanar([
    regla('COMPRA', 1, { unidadEuros: 10 }),
    regla('RENOVACION_PLAN', 40, { activa: false }),
    regla('ASISTENCIA_CLASE', 10),
    regla('PRIMERA_RESERVA', 0),
    regla('INVENTADO', 99),
  ]);
  assert.deepEqual(f.map((x) => x.trigger), ['ASISTENCIA_CLASE', 'COMPRA']);
  assert.deepEqual(f[0], { trigger: 'ASISTENCIA_CLASE', titulo: 'Asistir a una clase', detalle: null, creditos: 10, porCadaEuros: null, topeMensual: null });
  assert.equal(f[1].detalle, 'Por cada 10 € que gastes en el estudio');
  assert.equal(f[1].porCadaEuros, 10);
});

test('formasDeGanar: compra sin unidad es por cada euro; el referido dice su tope', () => {
  assert.equal(formasDeGanar([regla('COMPRA', 2)])[0].detalle, 'Por cada euro que gastes en el estudio');
  assert.equal(formasDeGanar([regla('COMPRA', 2, { unidadEuros: 2.5 })])[0].detalle, 'Por cada 2,5 € que gastes en el estudio');
  assert.equal(formasDeGanar([regla('REFERIDO_AMIGO', 50, { topeMensual: 1 })])[0].detalle,
    'Cuando venga a su primera clase · hasta 1 amiga al mes');
  assert.equal(formasDeGanar([regla('REFERIDO_AMIGO', 50, { topeMensual: 3 })])[0].detalle,
    'Cuando venga a su primera clase · hasta 3 amigas al mes');
  assert.equal(formasDeGanar([regla('REFERIDO_AMIGO', 50)])[0].detalle, 'Cuando venga a su primera clase');
});

test('formasDeGanar: «semana completa» dice lo que premia de verdad (la primera clase de la semana)', () => {
  const [s] = formasDeGanar([regla('SEMANA_COMPLETA', 30)]);
  assert.equal(s.titulo, 'Venir a clase cada semana');
  assert.equal(s.detalle, 'Con tu primera clase de la semana');
});

test('formasDeGanar: como la RPC, vale la primera regla ACTIVA de cada disparador', () => {
  const f = formasDeGanar([regla('ASISTENCIA_CLASE', 5, { activa: false }), regla('ASISTENCIA_CLASE', 10)]);
  assert.equal(f.length, 1);
  assert.equal(f[0].creditos, 10);
});

test('creditosPorAsistir: null si el estudio no premia la asistencia', () => {
  assert.equal(creditosPorAsistir([regla('ASISTENCIA_CLASE', 10)]), 10);
  assert.equal(creditosPorAsistir([regla('ASISTENCIA_CLASE', 10, { activa: false })]), null);
  assert.equal(creditosPorAsistir([regla('RENOVACION_PLAN', 40)]), null);
  assert.equal(creditosPorAsistir([]), null);
});

test('hayGamificacion: un estudio que solo da créditos, o un saldo que ya tiene, también cuentan', () => {
  const vacio = { niveles: [], logros: [], retos: [], recompensas: [] };
  assert.equal(hayGamificacion({ ...vacio, formasDeGanar: [1] }), true);
  assert.equal(hayGamificacion({ ...vacio, saldo: 30 }), true);
  assert.equal(hayGamificacion({ ...vacio, formasDeGanar: [], saldo: 0 }), false);
});


// ── Lo que gana por invitar: UNA frase para la ficha y Perfil ─────────────────
// El premio lo paga el check-in de la PRIMERA clase de la amiga, solo si se dio de alta con el enlace y es nueva
// (`decidirPremioReferido`), con el tope mensual de la regla. «Si se apunta, ganas» prometía de más.

test('premioPorInvitar: la condición real, el nombre de los créditos del estudio y el tope si lo hay', () => {
  assert.equal(
    premioPorInvitar(formasDeGanar([regla('REFERIDO_AMIGO', 100, { topeMensual: 3 })]), 'créditos'),
    'Si es nueva y crea su cuenta con tu enlace, ganas 100 créditos cuando venga a su primera clase · hasta 3 amigas al mes',
  );
  assert.equal(
    premioPorInvitar(formasDeGanar([regla('REFERIDO_AMIGO', 50, { topeMensual: 1 })]), 'puntos'),
    'Si es nueva y crea su cuenta con tu enlace, ganas 50 puntos cuando venga a su primera clase · hasta 1 amiga al mes',
  );
  // Sin tope, sin la coletilla.
  assert.equal(
    premioPorInvitar(formasDeGanar([regla('REFERIDO_AMIGO', 20)]), 'créditos'),
    'Si es nueva y crea su cuenta con tu enlace, ganas 20 créditos cuando venga a su primera clase',
  );
  assert.equal(formasDeGanar([regla('REFERIDO_AMIGO', 20, { topeMensual: 2 })])[0].topeMensual, 2);
});

test('premioPorInvitar: sin la regla activa, o a 0 créditos, no promete nada', () => {
  assert.equal(premioPorInvitar(formasDeGanar([]), 'créditos'), null);
  assert.equal(premioPorInvitar(formasDeGanar([regla('REFERIDO_AMIGO', 100, { activa: false })]), 'créditos'), null);
  assert.equal(premioPorInvitar(formasDeGanar([regla('REFERIDO_AMIGO', 0)]), 'créditos'), null);
  assert.equal(premioPorInvitar(formasDeGanar([regla('ASISTENCIA_CLASE', 10)]), 'créditos'), null);
});

test('la barra de premios reparte las marcas a la misma distancia y la frase mira lo siguiente', () => {
  const r = recompensasDe([
    { id: 'a', nombre: 'Botella', descripcion: null, costeCreditos: 10, icono: '', activo: true, stock: null },
    { id: 'b', nombre: 'Camiseta', descripcion: null, costeCreditos: 500, icono: '', activo: true, stock: null },
    { id: 'c', nombre: 'Agotada', descripcion: null, costeCreditos: 20, icono: '', activo: true, stock: 0 },
  ], 255);
  assert.deepEqual(barraDePremios(r, 255), { hitos: [10, 500], pct: 0.75 });
  assert.equal(barraDePremios(r, 900).pct, 1);
  assert.equal(siguientePremio(r, 'puntos'), 'Te faltan 245 puntos para «Camiseta»');
  assert.equal(siguientePremio([], 'puntos'), null);
});
