import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCsv,
  detectarDelimitador,
  detectarCabeceraYFilas,
  serializeCsv,
  autoMapear,
  validarFilas, nombresExistentes,
  parsearTags,
  parsearFecha,
  emailValido,
  telefonoValido,
  autoMapearMembresia,
  validarFilasMembresia,
  normalizarEstadoMembresia,
  autoMapearPago,
  validarFilasPago,
  type CampoSocia,
  type CampoMembresia,
  type CampoPago,
} from './csv.ts';

test('detecta coma como delimitador por defecto', () => {
  assert.equal(detectarDelimitador('a,b,c\n1,2,3'), ',');
});

test('detecta punto y coma (Excel español)', () => {
  assert.equal(detectarDelimitador('nombre;email;telefono\nAna;a@b.com;600'), ';');
});

test('detecta tabulador', () => {
  assert.equal(detectarDelimitador('nombre\temail\nAna\ta@b.com'), '\t');
});

test('parsea cabeceras y filas básicas', () => {
  const r = parseCsv('nombre,email\nAna,ana@b.com\nLuis,luis@b.com');
  assert.deepEqual(r.headers, ['nombre', 'email']);
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows[0], ['Ana', 'ana@b.com']);
});

test('respeta comas dentro de comillas', () => {
  const r = parseCsv('nombre,nota\n"García, Ana","vip, mañana"');
  assert.deepEqual(r.rows[0], ['García, Ana', 'vip, mañana']);
});

test('maneja comillas escapadas y saltos de línea dentro del campo', () => {
  const r = parseCsv('nombre,nota\n"Ana ""la jefa""","línea1\nlínea2"');
  assert.deepEqual(r.rows[0], ['Ana "la jefa"', 'línea1\nlínea2']);
});

test('quita el BOM y maneja CRLF', () => {
  const r = parseCsv('﻿nombre,email\r\nAna,ana@b.com\r\n');
  assert.deepEqual(r.headers, ['nombre', 'email']);
  assert.deepEqual(r.rows[0], ['Ana', 'ana@b.com']);
});

test('ignora líneas totalmente vacías', () => {
  const r = parseCsv('nombre,email\nAna,ana@b.com\n\n\nLuis,luis@b.com\n');
  assert.equal(r.rows.length, 2);
});

test('serializeCsv escapa comas, comillas y saltos', () => {
  const csv = serializeCsv(['a', 'b'], [['x,y', 'z"w'], ['s\nt', 'u']]);
  assert.equal(csv, 'a,b\r\n"x,y","z""w"\r\n"s\nt",u');
  // round-trip
  const back = parseCsv(csv);
  assert.deepEqual(back.rows[0], ['x,y', 'z"w']);
});

test('auto-mapea cabeceras en español con acentos', () => {
  const m = autoMapear(['Nombre', 'Apellidos', 'Correo electrónico', 'Teléfono', 'DNI']);
  assert.equal(m.nombre, 0);
  assert.equal(m.apellidos, 1);
  assert.equal(m.email, 2);
  assert.equal(m.telefono, 3);
  assert.equal(m.nif, 4);
});

test('auto-mapea cabeceras en inglés', () => {
  const m = autoMapear(['First Name', 'Last Name', 'E-mail', 'Phone']);
  assert.equal(m.email, 2);
  assert.equal(m.telefono, 3);
  assert.equal(m.tags, -1); // no presente
});

test('no reutiliza la misma columna para dos campos', () => {
  const m = autoMapear(['email', 'mail']);
  assert.notEqual(m.email, -1);
  // el segundo "mail" no debe robar la asignación exacta de "email"
  assert.equal(m.email, 0);
});

test('emailValido acepta y rechaza correctamente', () => {
  assert.equal(emailValido('a@b.com'), true);
  assert.equal(emailValido('a @b.com'), false);
  assert.equal(emailValido('sin-arroba'), false);
  assert.equal(emailValido('a@b'), false);
});

test('parsearTags separa por ; | y coma', () => {
  assert.deepEqual(parsearTags('vip; mañana |reformer'), ['vip', 'mañana', 'reformer']);
  assert.deepEqual(parsearTags(''), []);
});

test('validarFilas marca falta de nombre y email inválido', () => {
  const mapeo: Record<CampoSocia, number> = { nombre: 0, apellidos: 1, email: 2, telefono: -1, nif: -1, tags: -1, fecha_alta: -1, direccion: -1, fecha_nacimiento: -1 };
  const filas = validarFilas(
    [
      ['Ana', 'García', 'ana@b.com'],
      ['', 'Pérez', 'x@b.com'], // sin nombre
      ['Luis', 'Ruiz', 'no-email'], // email inválido
    ],
    mapeo,
  );
  assert.equal(filas[0].estado, 'ok');
  assert.equal(filas[1].estado, 'error');
  assert.match(filas[1].motivo!, /nombre/i);
  assert.equal(filas[2].estado, 'error');
  assert.match(filas[2].motivo!, /email/i);
});

test('validarFilas detecta duplicados de email dentro del archivo (case-insensitive)', () => {
  const mapeo: Record<CampoSocia, number> = { nombre: 0, apellidos: -1, email: 1, telefono: -1, nif: -1, tags: -1, fecha_alta: -1, direccion: -1, fecha_nacimiento: -1 };
  const filas = validarFilas(
    [
      ['Ana', 'ana@b.com'],
      ['Ana2', 'ANA@b.com'],
    ],
    mapeo,
  );
  assert.equal(filas[0].estado, 'ok');
  assert.equal(filas[1].estado, 'duplicada');
});

test('validarFilas normaliza el email a minúsculas en los datos', () => {
  const mapeo: Record<CampoSocia, number> = { nombre: 0, apellidos: -1, email: 1, telefono: -1, nif: -1, tags: -1, fecha_alta: -1, direccion: -1, fecha_nacimiento: -1 };
  const filas = validarFilas([['Ana', 'Ana@B.com']], mapeo);
  assert.equal(filas[0].datos.email, 'ana@b.com');
});

test('validarFilas admite filas sin email y no las repite por nombre', () => {
  const mapeo: Record<CampoSocia, number> = { nombre: 0, apellidos: 1, email: 2, telefono: -1, nif: -1, tags: -1, fecha_alta: -1, direccion: -1, fecha_nacimiento: -1 };
  const ya = nombresExistentes([{ nombre: 'Marta', apellidos: 'Sanz', email: '' }, { nombre: 'Eva', apellidos: 'Gil', email: 'eva@example.com' }]);
  const filas = validarFilas(
    [
      ['Ana', 'García', ''],
      ['Luis', 'Ruiz', ''], // dos sin email no chocan entre sí
      ['ANA', 'garcia', ''], // mismo nombre, sin tildes ni mayúsculas
      ['Marta', 'Sanz', 'marta@example.com'], // ya está, sin email
      ['Eva', 'Gil', ''], // ya está, con email
      ['Eva', 'Gil', 'otra-eva@example.com'], // otra persona: tiene su email
    ],
    mapeo,
    { nombresExistentes: ya },
  );
  assert.deepEqual(filas.map((f) => f.estado), ['ok', 'ok', 'duplicada', 'duplicada', 'duplicada', 'ok']);
});

test('parsearFecha acepta europeo DD/MM/YYYY e ISO, y rechaza lo inválido', () => {
  assert.equal(parsearFecha('15/03/2022'), '2022-03-15'); // europeo
  assert.equal(parsearFecha('2022-03-15'), '2022-03-15'); // ISO
  assert.equal(parsearFecha('2/6/1990'), '1990-06-02');   // sin ceros
  assert.equal(parsearFecha('01.12.2020'), '2020-12-01'); // puntos
  assert.equal(parsearFecha(''), null);
  assert.equal(parsearFecha('   '), null);
  assert.equal(parsearFecha('no es fecha'), null);
  assert.equal(parsearFecha('31/02/2022'), null); // 31 de febrero no existe
  assert.equal(parsearFecha('15/13/2022'), null); // mes 13
});

test('auto-mapea y valida los campos de migración (fecha alta, dirección, nacimiento)', () => {
  const m = autoMapear(['Nombre', 'Email', 'Miembro desde', 'Domicilio', 'Fecha de nacimiento']);
  assert.equal(m.fecha_alta, 2);
  assert.equal(m.direccion, 3);
  assert.equal(m.fecha_nacimiento, 4);

  const filas = validarFilas([['Ana', 'ana@b.com', '15/03/2022', 'C/ Mayor 3', '02/06/1990']], m);
  assert.equal(filas[0].estado, 'ok');
  assert.equal(filas[0].datos.fechaAlta, '2022-03-15');
  assert.equal(filas[0].datos.direccion, 'C/ Mayor 3');
  assert.equal(filas[0].datos.fechaNacimiento, '1990-06-02');
});

test('detectarCabeceraYFilas se salta título y filas de separadores antes de la cabecera (usado también por el lector de Excel)', () => {
  const r = detectarCabeceraYFilas([
    ['Listado de clientes 2026'],
    ['', ''],
    ['Nombre', 'Email'],
    ['Ana', 'ana@b.com'],
  ]);
  assert.deepEqual(r.headers, ['Nombre', 'Email']);
  assert.deepEqual(r.rows, [['Ana', 'ana@b.com']]);
});

test('detectarCabeceraYFilas no toca la fila 1 si ya es tan ancha como el resto', () => {
  const r = detectarCabeceraYFilas([
    ['Nombre', 'Email'],
    ['Ana', 'ana@b.com'],
  ]);
  assert.deepEqual(r.headers, ['Nombre', 'Email']);
});

test('telefonoValido acepta 9 dígitos con/sin prefijo internacional, rechaza el resto', () => {
  assert.equal(telefonoValido('600111222'), true);
  assert.equal(telefonoValido('600 111 222'), true);
  assert.equal(telefonoValido('600-111-222'), true);
  assert.equal(telefonoValido('+34600111222'), true);
  assert.equal(telefonoValido('0034600111222'), true);
  assert.equal(telefonoValido('12345'), false);
  assert.equal(telefonoValido('abc'), false);
});

test('validarFilas marca avisoTelefono (no bloqueante) si el teléfono no parece válido', () => {
  const mapeo: Record<CampoSocia, number> = { nombre: 0, apellidos: -1, email: 1, telefono: 2, nif: -1, tags: -1, fecha_alta: -1, direccion: -1, fecha_nacimiento: -1 };
  const filas = validarFilas(
    [
      ['Ana', 'ana@b.com', '600111222'], // válido
      ['Luis', 'luis@b.com', '12345'],   // raro, pero no bloquea
      ['Marta', 'marta@b.com', ''],      // sin teléfono, sin aviso
    ],
    mapeo,
  );
  assert.equal(filas[0].estado, 'ok');
  assert.equal(filas[0].avisoTelefono, undefined);
  assert.equal(filas[1].estado, 'ok');
  assert.equal(filas[1].avisoTelefono, true);
  assert.equal(filas[2].estado, 'ok');
  assert.equal(filas[2].avisoTelefono, undefined);
});

test('validarFilas marca duplicada contra emailsExistentes con motivo distinto del duplicado de archivo', () => {
  const mapeo: Record<CampoSocia, number> = { nombre: 0, apellidos: -1, email: 1, telefono: -1, nif: -1, tags: -1, fecha_alta: -1, direccion: -1, fecha_nacimiento: -1 };
  const filas = validarFilas(
    [
      ['Ana', 'ana@b.com'],
      ['Ana2', 'ANA@b.com'],   // duplicada dentro del archivo
      ['Lucía', 'ya@b.com'],   // ya existe en el estudio
    ],
    mapeo,
    { emailsExistentes: new Set(['ya@b.com']) },
  );
  assert.equal(filas[0].estado, 'ok');
  assert.equal(filas[1].estado, 'duplicada');
  assert.match(filas[1].motivo!, /repetido en el archivo/i);
  assert.equal(filas[2].estado, 'duplicada');
  assert.match(filas[2].motivo!, /ya existe/i);
});

test('validarFilas deja fechaAlta null si la columna no se mapea o es ilegible (lenient)', () => {
  const sinFecha: Record<CampoSocia, number> = { nombre: 0, apellidos: -1, email: 1, telefono: -1, nif: -1, tags: -1, fecha_alta: -1, direccion: -1, fecha_nacimiento: -1 };
  assert.equal(validarFilas([['Ana', 'ana@b.com']], sinFecha)[0].datos.fechaAlta, null);

  const conFechaMala: Record<CampoSocia, number> = { nombre: 0, apellidos: -1, email: 1, telefono: -1, nif: -1, tags: -1, fecha_alta: 2, direccion: -1, fecha_nacimiento: -1 };
  const f = validarFilas([['Ana', 'ana@b.com', 'ayer']], conFechaMala);
  assert.equal(f[0].estado, 'ok'); // una fecha ilegible NO invalida la fila
  assert.equal(f[0].datos.fechaAlta, null);
});

test('⚠️ una fecha que no existe no invalida la fila, pero queda señalada (31/02/1988)', () => {
  const m = autoMapear(['Nombre', 'Email', 'Fecha de alta', 'Fecha de nacimiento']);
  const [mala, buena, vacia, relleno, excel] = validarFilas([
    ['Ana', 'ana@b.com', '15/03/2022', '31/02/1988'],
    ['Bea', 'bea@b.com', '16/03/2022', '29/02/1988'], // bisiesto: existe
    ['Eva', 'eva@b.com', '', ''],
    ['Iris', 'iris@b.com', 'N/A', '0000-00-00'],
    ['Olga', 'olga@b.com', 'No consta', '00/01/1900'], // Excel, celda de fecha vacía
  ], m);
  assert.equal(mala.estado, 'ok');
  assert.equal(mala.datos.fechaNacimiento, null);
  assert.deepEqual(mala.fechasDescartadas, [{ campo: 'fecha_nacimiento', valor: '31/02/1988' }]);
  assert.equal(buena.datos.fechaNacimiento, '1988-02-29');
  for (const f of [buena, vacia, relleno, excel]) assert.equal(f.fechasDescartadas, undefined, f.datos.nombre);
});

// ── Importación de membresías ────────────────────────────────────────────────

test('autoMapearMembresia reconoce email, plan, saldo y fechas (ES/EN)', () => {
  const m = autoMapearMembresia(['Email', 'Tarifa', 'Sesiones restantes', 'Fecha de inicio', 'Vencimiento', 'Estado']);
  assert.equal(m.email, 0);
  assert.equal(m.plan, 1);
  assert.equal(m.sesiones, 2);
  assert.equal(m.fecha_inicio, 3);
  assert.equal(m.fecha_fin, 4);
  assert.equal(m.estado, 5);
});

test('normalizarEstadoMembresia mapea sinónimos al enum de suscripciones', () => {
  assert.equal(normalizarEstadoMembresia('activa'), 'ACTIVA');
  assert.equal(normalizarEstadoMembresia('active'), 'ACTIVA');
  assert.equal(normalizarEstadoMembresia('BAJA'), 'CANCELADA');
  assert.equal(normalizarEstadoMembresia('expired'), 'EXPIRADA');
  assert.equal(normalizarEstadoMembresia(''), null);
  assert.equal(normalizarEstadoMembresia('cualquier cosa'), null);
});

test('validarFilasMembresia exige email válido y plan; parsea saldo y fechas', () => {
  const m: Record<CampoMembresia, number> = { email: 0, plan: 1, sesiones: 2, fecha_inicio: 3, fecha_fin: -1, estado: 4 };
  const filas = validarFilasMembresia(
    [
      ['ana@b.com', 'Bono 10', '7', '01/02/2024', 'ACTIVA'],
      ['sin-plan@b.com', '', '', '', ''],          // falta plan
      ['no-email', 'Bono 10', '', '', ''],         // email inválido
    ],
    m,
  );
  assert.equal(filas[0].estado, 'ok');
  assert.equal(filas[0].datos.sesiones, 7);
  assert.equal(filas[0].datos.fechaInicio, '2024-02-01');
  assert.equal(filas[0].datos.estado, 'ACTIVA');
  assert.equal(filas[1].estado, 'error');
  assert.match(filas[1].motivo!, /plan/i);
  assert.equal(filas[2].estado, 'error');
  assert.match(filas[2].motivo!, /email/i);
});

test('validarFilasMembresia deja saldo null si no es numérico o no se mapea', () => {
  const m: Record<CampoMembresia, number> = { email: 0, plan: 1, sesiones: 2, fecha_inicio: -1, fecha_fin: -1, estado: -1 };
  const filas = validarFilasMembresia([['ana@b.com', 'Mensual', 'ilimitado']], m);
  assert.equal(filas[0].estado, 'ok');
  assert.equal(filas[0].datos.sesiones, null);
  assert.equal(filas[0].datos.estado, null);
});

test('autoMapearPago reconoce email, fecha e importe (ES/EN)', () => {
  const m = autoMapearPago(['Email', 'Fecha del pago', 'Importe', 'Concepto', 'Método de pago']);
  assert.equal(m.email, 0);
  assert.equal(m.fecha, 1);
  assert.equal(m.importe, 2);
  assert.equal(m.concepto, 3);
  assert.equal(m.medio_pago, 4);
});

test('validarFilasPago exige email, fecha e importe; rechaza importe negativo', () => {
  const m: Record<CampoPago, number> = { email: 0, fecha: 1, importe: 2, concepto: 3, medio_pago: 4 };
  const filas = validarFilasPago(
    [
      ['ana@b.com', '01/02/2024', '49,90', 'Mensual', 'Tarjeta'],
      ['no-email', '01/02/2024', '10', '', ''],   // email inválido
      ['ana@b.com', '', '10', '', ''],             // sin fecha
      ['ana@b.com', '01/02/2024', '-5', '', ''],   // importe negativo
    ],
    m,
  );
  assert.equal(filas[0].estado, 'ok');
  assert.equal(filas[0].datos.fecha, '2024-02-01');
  assert.equal(filas[0].datos.importe, 49.9);
  assert.equal(filas[0].datos.medioPago, 'Tarjeta');
  assert.equal(filas[1].estado, 'error');
  assert.match(filas[1].motivo!, /email/i);
  assert.equal(filas[2].estado, 'error');
  assert.match(filas[2].motivo!, /fecha/i);
  assert.equal(filas[3].estado, 'error');
  assert.match(filas[3].motivo!, /negativo/i);
});
