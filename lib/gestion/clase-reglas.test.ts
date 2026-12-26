import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mensajeSolapeEquipo, textoAlAsignar, textoAlQuitar, textoConfirmarCorreccion, textoTrasCancelar } from './clase-reglas.ts';

test('el choque dice quién chocó, hablando al equipo', () => {
  assert.match(mensajeSolapeEquipo('violates sesiones_instructor_sin_solape'), /Esa instructora ya tiene una clase/);
  assert.match(mensajeSolapeEquipo('violates sesiones_sala_sin_solape'), /sala está ocupada/);
  assert.match(mensajeSolapeEquipo('otra cosa'), /choca con otra clase/);
});

// La ruta usa service-role: la RLS no está debajo, así que la puerta se ata aquí.
const RAIZ = join(import.meta.dirname, '..', '..');
const ruta = readFileSync(join(RAIZ, 'app/api/gestion/clase/route.ts'), 'utf8');

test('/api/gestion/clase: rol del equipo, nunca instructora, y la sede sale de la sesión', () => {
  assert.ok(ruta.includes('verificarSesionStaff('));
  assert.ok(ruta.includes('puedeGestionarCalendario(sesion.rol)'));
  assert.ok(ruta.includes("sesion.rol === 'INSTRUCTOR'"));
  assert.ok(ruta.includes('enforceRateLimit('));
  assert.doesNotMatch(ruta, /body\.studioId|body\.studio_id/, 'la sede no sale del body');
  assert.doesNotMatch(ruta.replace(/\/\/.*$/gm, ''), /^export (?!async function POST)/m, 'solo exporta el método HTTP');
});

test('Manager no usa useStudio() (decisión D4): ni el formulario de clase ni el cliente', () => {
  for (const rel of ['components/manager/HojaClase.tsx', 'lib/gestion/cliente.ts', 'lib/gestion/clase-servidor.ts']) {
    assert.doesNotMatch(readFileSync(join(RAIZ, rel), 'utf8'), /useStudio\(/, rel);
  }
});

test('mover avisa con el mismo envío que el panel', () => {
  assert.ok(ruta.includes('enviarAvisoCambioClase('));
  assert.ok(readFileSync(join(RAIZ, 'app/api/clases/avisar-cambio-clase/route.ts'), 'utf8').includes('enviarAvisoCambioClase('));
});

const base = { reservasCanceladas: 0, porCorreo: 0, sinCorreo: 0, correoFallido: 0, bonosSinDevolver: 0 };

test('cancelar: se dice lo que salió, por canal, sin prometer más', () => {
  assert.deepEqual(textoTrasCancelar(base), { texto: 'Clase cancelada · nadie tenía reserva.', error: false });
  assert.equal(textoTrasCancelar({ ...base, reservasCanceladas: 1, porCorreo: 1 }).texto, 'Clase cancelada · 1 reserva cancelada · avisos: 1 por correo');
  assert.equal(
    textoTrasCancelar({ ...base, reservasCanceladas: 5, porCorreo: 3, sinCorreo: 2 }).texto,
    'Clase cancelada · 5 reservas canceladas · avisos: 3 por correo, 2 sin correo',
  );
  assert.equal(textoTrasCancelar({ ...base, reservasCanceladas: 2 }).texto, 'Clase cancelada · 2 reservas canceladas');
});

test('cancelar: lo que queda por arreglar va primero, en rojo, y aclara que la clase sí está cancelada', () => {
  const a = textoTrasCancelar({ ...base, reservasCanceladas: 3, porCorreo: 1, correoFallido: 2, bonosSinDevolver: 1 });
  assert.equal(a.error, true);
  assert.match(a.texto, /^No hemos podido devolver la sesión al bono de una clienta: revísalo desde el ordenador\. A 2 clientas no les ha llegado el correo: avísalas\. La clase sí está cancelada\.$/);
  const b = textoTrasCancelar({ ...base, reservasCanceladas: 3, bonosSinDevolver: 2 });
  assert.match(b.texto, /^No hemos podido devolver la sesión al bono de 2 clientas/);
  assert.match(textoTrasCancelar({ ...base, reservasCanceladas: 1, correoFallido: 1 }).texto, /^A 1 clienta no le ha llegado el correo: avísala\./);
});

test('/api/gestion/clase: cancelar pasa por el mismo guardián de rol y sede, y por el reclamo atómico del servidor', () => {
  assert.ok(ruta.includes("'cancelar'"));
  assert.ok(ruta.includes('cancelarClaseGestion('));
  assert.ok(ruta.indexOf('puedeGestionarCalendario(sesion.rol)') < ruta.indexOf('cancelarClaseGestion('), 'el rol se comprueba antes de cancelar');
  const servidor = readFileSync(join(RAIZ, 'lib/gestion/clase-servidor.ts'), 'utf8');
  const cuerpo = servidor.slice(servidor.indexOf('export async function cancelarClaseGestion'));
  assert.match(cuerpo, /\.or\('cancelada\.is\.null,cancelada\.eq\.false'\)/, 'reclama la cancelación solo si sigue sin cancelar');
  assert.match(cuerpo, /\.gt\('inicio'/, 'y solo si no ha empezado');
  assert.match(cuerpo, /\.eq\('studio_id', p\.studioId\)/, 'siempre dentro de la sede de la sesión');
  assert.match(cuerpo, /motivo: 'estudio_cancela'/, 'a mano: sin motivo de sistema');
});

test('cancelar con asistencias: se pide confirmar diciendo lo que pasa, y después se cuenta lo corregido y lo que queda por revisar', () => {
  assert.match(textoConfirmarCorreccion({ asistidas: 1, noVino: 0 }), /^Esta clase tiene 1 asistencia registrada\. Al cancelarla se corrigen: pasan a canceladas/);
  assert.match(textoConfirmarCorreccion({ asistidas: 2, noVino: 1 }), /^Esta clase tiene 2 asistencias registradas y 1 «No vino»\./);
  // Con un cobro en curso se dice, sin importes y sin prometer reembolso ni anulación.
  const enCurso = textoConfirmarCorreccion({ asistidas: 0, noVino: 1, penalizacionesConRecibo: 1, cobroEnCurso: 1 });
  assert.match(enCurso, /una penalización con un cobro en curso/);
  assert.match(enCurso, /no se anula ni se reembolsa nada automáticamente/);
  assert.doesNotMatch(enCurso, /€|\d+,\d{2}/);
  assert.match(textoConfirmarCorreccion({ asistidas: 0, noVino: 1, penalizacionesConRecibo: 2, cobroEnCurso: 0 }), /2 penalizaciones tienen recibo: se conserva y no se vuelve a cobrar/);
  assert.equal(textoConfirmarCorreccion({ asistidas: 1, noVino: 0 }).includes('cobro en curso'), false);
  assert.match(textoConfirmarCorreccion({ asistidas: 0, noVino: 3 }), /sesión vuelve al bono según la política del estudio.*penalizaciones sin cobrar se anulan.*historial se conserva/);
  assert.equal(
    textoTrasCancelar({ ...base, reservasCanceladas: 3, porCorreo: 3, asistenciasCorregidas: 1, noVinoCorregidas: 1 }).texto,
    'Clase cancelada · 3 reservas canceladas · 2 asistencias corregidas · avisos: 3 por correo',
  );
  // Una penalización ya cobrada o en cobro NO se devuelve sola: se dice, en rojo, y la clase sí queda cancelada.
  const r = textoTrasCancelar({ ...base, reservasCanceladas: 1, noVinoCorregidas: 1, penalizacionesARevisar: 1 });
  assert.equal(r.error, true);
  assert.match(r.texto, /tenía un cobro hecho, en marcha o devuelto por el banco: no se ha tocado, revísala en Cobros\. La clase sí está cancelada\.$/);
  const w = textoTrasCancelar({ ...base, reservasCanceladas: 1, asistenciasSinCorregir: 2, plataformaConVisita: 1 });
  assert.equal(w.error, true);
  assert.match(w.texto, /No hemos podido corregir 2 asistencias registradas/);
  assert.match(w.texto, /Wellhub tenía la visita ya validada|reserva de Wellhub tenía la visita ya validada/);
  // La gerencia no ve cifras de dinero: solo que hay algo por revisar y a quién avisar.
  const g = textoTrasCancelar({ ...base, reservasCanceladas: 1, noVinoCorregidas: 1, cobrosPorRevisar: true });
  assert.equal(g.error, true);
  assert.match(g.texto, /avisa a recepción o a la propietaria\. La clase sí está cancelada\.$/);
});

test('cancelar con asistencias: el servidor pide confirmar ANTES de reclamar la clase y corrige siempre después del reclamo', () => {
  const servidor = readFileSync(join(RAIZ, 'lib/gestion/clase-servidor.ts'), 'utf8');
  const cuerpo = servidor.slice(servidor.indexOf('export async function cancelarClaseGestion'));
  const puerta = cuerpo.indexOf('requiereConfirmacion');
  const reclamo = cuerpo.indexOf(".update({ cancelada: true, cancelada_motivo: null })");
  assert.ok(puerta > 0 && reclamo > puerta, 'la confirmación se pide antes de marcar la clase como cancelada');
  assert.match(cuerpo, /if \(!p\.confirmarCorreccion\)/);
  // La corrección va SIEMPRE puesta tras el reclamo (también en el barrido final), con o sin confirmación previa.
  assert.equal((cuerpo.match(/corregirAsistencias: true/g) ?? []).length, 2);
  assert.match(cuerpo, /ESTADOS_A_CANCELAR/);
  assert.ok(ruta.includes('confirmarCorreccion'));
});

test('al quitar a alguien se dice lo que ha decidido el servidor, sin suponer que la sesión vuelve', () => {
  assert.equal(textoAlQuitar({ bonoDevuelto: true }, 'CONFIRMADA', null), 'Quitada de la clase · la sesión vuelve a su bono.');
  assert.equal(textoAlQuitar({ tardia: true }, 'CONFIRMADA', null), 'Quitada de la clase · fuera de plazo: se aplica tu política de cancelación.');
  // Con una cuota no hay sesión que devolver: no se dice nada de ella.
  assert.equal(textoAlQuitar({}, 'CONFIRMADA', null), 'Quitada de la clase.');
  assert.match(textoAlQuitar({}, 'CONFIRMADA', 'fija'), /sigue con su clase fija/);
  assert.match(textoAlQuitar({ recuperacionCreada: true, recuperacionCaducaEl: '2027-01-31' }, 'CONFIRMADA', 'fija'), /clase para recuperar hasta el/);
  assert.equal(textoAlQuitar({}, 'LISTA_ESPERA', null), 'Fuera de la lista de espera.');
  // Repetir una petición que ya había entrado no anuncia otra cancelación.
  assert.equal(textoAlQuitar({ yaCancelada: true, bonoDevuelto: false }, 'CONFIRMADA', null), 'Ya no estaba en la clase.');
});

test('al cambiar quién da la clase, el recuento de avisos es el del servidor', () => {
  assert.equal(textoAlAsignar('Noa', { total: 4, avisadas: 3 }), 'La clase la da Noa · avisados 3 de 4 clientes.');
  assert.equal(textoAlAsignar('Noa', { total: 0, desactivado: true }), 'La clase la da Noa · a los clientes no se les ha avisado: lo tienes apagado.');
  assert.equal(textoAlAsignar('Noa', null), 'La clase la da Noa.');
});

test('quitar desde Manager: si alguien la ha cambiado a la vez no se quita, y repetir lo ya hecho no falla', () => {
  const ruta = readFileSync(join(RAIZ, 'app/api/reservas/cancelar/route.ts'), 'utf8');
  const permiso = ruta.indexOf('puedeGestionarCalendario(sesion.rol)');
  const yaCancelada = ruta.indexOf("previa?.estado === 'CANCELADA'");
  const siSigue = ruta.indexOf('previa?.estado !== body.siSigue');
  const cancela = ruta.indexOf('await ejecutarCancelacionReserva(');
  assert.ok(permiso > 0 && yaCancelada > permiso && siSigue > yaCancelada && cancela > siSigue);
});

test('la espera, lo que falta por aprobar y quién da la clase son del equipo: la app del instructor no lo recibe', () => {
  const servidor = readFileSync(join(RAIZ, 'lib/portal-instructora/lista-servidor.ts'), 'utf8');
  assert.match(servidor, /p\.tipo === 'equipo' \? \[\.\.\.CON_PLAZA, 'LISTA_ESPERA', 'PENDIENTE_APROBACION'\] : CON_PLAZA/);
  assert.match(servidor, /const delEquipo = p\.tipo === 'equipo'\s+\? await Promise\.all\(\[quienNoTienePlaza[\s\S]*?: \{\};/);
  const ruta = readFileSync(join(RAIZ, 'app/api/gestion/lista/route.ts'), 'utf8');
  assert.ok(ruta.indexOf("sesion.rol === 'INSTRUCTOR'") < ruta.indexOf('porAprobarDelEstudio(sesion.studioId)'));
});
