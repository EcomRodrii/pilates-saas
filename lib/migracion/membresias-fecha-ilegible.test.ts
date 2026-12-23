// Un bono caducado con la fecha de fin mal escrita («31/11/2026») volvía a entrar ACTIVO y con todas
// sus sesiones: la fecha ilegible se leía como celda vacía y el servidor rellenaba el hueco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { motivoFechaIlegible, parseCsv, parsearFecha, validarFilasMembresia, type CampoMembresia } from '../csv.ts';
import * as XLSX from 'xlsx';
import { cicloDeMembresiaImportada } from './membresias-ciclo.ts';
import { analizarDeterminista } from './clasificador.ts';
import { excelACsv } from './excel-a-csv.ts';
import { filasSinImportar } from './incidencias.ts';
import { aplicarMapeoPlanes, filasDelActa } from './planes.ts';

const MAPEO: Record<CampoMembresia, number> = { email: 0, plan: 1, sesiones: 2, fecha_inicio: 3, fecha_fin: 4, estado: 5 };
const HOY = '2026-12-23';
const PLANES = [
  { tipo: 'BONO' as const, sesiones: 10, validezDias: 60 },
  { tipo: 'MENSUAL' as const, sesiones: null, validezDias: null },
  { tipo: 'PUNTUAL' as const, sesiones: 1, validezDias: 30 },
];
const ILEGIBLES = ['31/11/2026', '31/02/2026', '2026-02-31', '00/11/2026', '30/11/22026', '30/11/20277', '2027-01-311', '30-novi-26', '31-nov-26', '46356', 'mañana', 'sin caducidad', '?', '??/??/????', '? ?', '-?', 'No consta'];

const revisar = (inicio: string, fin: string, estado = '') =>
  validarFilasMembresia([['ana@example.com', 'Bono 10', '', inicio, fin, estado]], MAPEO)[0];

test('un bono caducado con su fecha bien escrita entra caducado y sin saldo', () => {
  const f = revisar('20/11/2026', '30/11/2026');
  assert.equal(f.estado, 'ok');
  const c = cicloDeMembresiaImportada({
    plan: PLANES[0], fechaInicio: f.datos.fechaInicio!, fechaFinArchivo: f.datos.fechaFin ?? null, estadoArchivo: null, saldoArchivo: null, hoy: HOY,
  });
  assert.deepEqual([c.estado, c.sesionesRestantes], ['EXPIRADA', null]);
});

test('⚠️ una fecha ilegible no llega nunca a calcular el ciclo: la fila no se importa', () => {
  for (const mala of ILEGIBLES) {
    for (const [inicio, fin, cual] of [['20/11/2026', mala, 'fin'], [mala, '', 'inicio'], [mala, '30/11/2026', 'inicio']]) {
      const f = revisar(inicio, fin);
      assert.equal(f.estado, 'error', `${cual} «${mala}»`);
      assert.ok(f.motivo?.includes(`fecha de ${cual}`) && f.motivo.includes(`«${mala}»`), f.motivo);
    }
  }
});

test('da igual el estado que traiga el archivo: tampoco entra como cancelada o pausada', () => {
  for (const estado of ['ACTIVA', 'CANCELADA', 'PAUSADA', 'EXPIRADA']) assert.equal(revisar('20/11/2026', '31/11/2026', estado).estado, 'error', estado);
});

test('una celda vacía o de relleno sigue entrando como hasta ahora', () => {
  for (const nada of ['', ' ', '-', 'N/A', '0000-00-00', '00/01/1900']) {
    const f = revisar('20/11/2026', nada);
    assert.equal(f.estado, 'ok', `«${nada}»`);
    assert.equal(f.datos.fechaFin, null);
  }
});

test('las fechas americanas de Momence y Mindbody no se toman por ilegibles', () => {
  const filas = validarFilasMembresia([
    ['ana@example.com', 'Bono 10', '', '11/20/2026', '11/30/2026', ''],
    ['bea@example.com', 'Bono 10', '', '11/20/2026', '11/31/2026', ''], // no existe tampoco en ese orden
  ], MAPEO);
  assert.deepEqual(filas.map((f) => f.estado), ['ok', 'error']);
  assert.equal(filas[0].datos.fechaFin, '2026-11-30');
});

// Lo que hace el servidor con una fila que la revisión da por buena.
const cicloDe = (f: ReturnType<typeof revisar>, hoy: string) => cicloDeMembresiaImportada({
  plan: PLANES[0], fechaInicio: f.datos.fechaInicio ?? hoy, fechaFinArchivo: f.datos.fechaFin ?? null, estadoArchivo: null, saldoArchivo: null, hoy,
});

test('⚠️ la errata de una fila no reactiva el bono caducado de OTRA', () => {
  // Archivo americano: el bono de Ana acabó el 10 de febrero. Leído como 2 de octubre seguiría vigente.
  const filas = validarFilasMembresia([
    ['ana@example.com', 'Bono 10', '', '12/10/2025', '2/10/2026', ''],
    ['bea@example.com', 'Bono 10', '', '12/20/2025', '2/18/2026', ''],
    ['eva@example.com', 'Bono 10', '', '12/10/2025', '31/11/2026', ''],
  ], MAPEO);
  assert.deepEqual(filas.map((f) => f.estado), ['ok', 'ok', 'error']);
  assert.equal(filas[0].datos.fechaFin, '2026-02-10');
  assert.deepEqual([cicloDe(filas[0], '2026-08-15').estado, cicloDe(filas[0], '2026-08-15').sesionesRestantes], ['EXPIRADA', null]);
});

test('una fecha imposible tampoco vuelve americana una columna española', () => {
  for (const mala of ['00/13/2026', '25/13/2026', '31/31/2026', '13/13/2026']) {
    const filas = validarFilasMembresia([
      ['ana@example.com', 'Bono 10', '', '10/12/2025', '10/02/2026', ''],
      ['bea@example.com', 'Bono 10', '', '10/12/2025', mala, ''],
    ], MAPEO);
    assert.equal(filas[0].datos.fechaFin, '2026-02-10', mala);
    assert.equal(cicloDe(filas[0], '2026-08-15').estado, 'EXPIRADA', mala);
    assert.equal(filas[1].estado, 'error', mala);
  }
});

test('⚠️ corregir la fecha como dice el aviso y volver a subir el archivo no cambia las demás filas', () => {
  // La de Eva es la ÚNICA pista de que el archivo es americano: el ejemplo del aviso tiene que conservarla.
  const subir = (deEva: string) => validarFilasMembresia([
    ['ana@example.com', 'Bono 10', '', '12/10/2025', '2/10/2026', ''],
    ['eva@example.com', 'Bono 10', '', '12/10/2025', deEva, ''],
  ], MAPEO);
  const antes = subir('11/31/2026');
  const ejemplo = antes[1].motivo!.match(/Escríbela como (\S+)/)![1];
  assert.equal(ejemplo, '12/25/2026');
  const despues = subir('11/30/2026');
  assert.deepEqual(despues.map((f) => f.estado), ['ok', 'ok']);
  assert.equal(despues[1].datos.fechaFin, '2026-11-30');
  assert.deepEqual(despues[0].datos, antes[0].datos, 'mismas fechas: el servidor la reconoce como repetida');
  assert.equal(cicloDe(despues[0], '2026-08-15').estado, 'EXPIRADA');
});

test('la fecha corta de un Excel llega sin ambigüedad: un bono caducado sigue caducado', async () => {
  const hoja = XLSX.utils.aoa_to_sheet([
    ['Email', 'Plan', 'Fecha de inicio', 'Fecha de fin'],
    ['ana@example.com', 'Bono 10', 46001, 46063], // 10/12/2025 y 10/02/2026
    ['bea@example.com', 'Bono 10', 46001, 46063.375], // con hora: las 9:00
    ['eva@example.com', 'Bono 10', 46001, '31/11/2026'],
  ]);
  for (const celda of ['C2', 'D2', 'C3', 'C4']) hoja[celda].z = 'm/d/yy';
  hoja.D3.z = 'm/d/yy h:mm';
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Bonos');
  const [archivo] = await excelACsv('bonos.xlsx', XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  assert.equal(archivo.nombre, 'bonos.xlsx');
  const filas = validarFilasMembresia(parseCsv(archivo.contenido).rows, { ...MAPEO, sesiones: -1, fecha_inicio: 2, fecha_fin: 3, estado: -1 });
  assert.deepEqual(filas.map((f) => f.datos.fechaFin), ['2026-02-10', '2026-02-10', null], archivo.contenido);
  assert.deepEqual(filas.map((f) => f.estado), ['ok', 'ok', 'error']);
  for (const f of filas.slice(0, 2)) assert.equal(cicloDe(f, '2026-08-15').estado, 'EXPIRADA', f.datos.email);
});

test('en un archivo español el aviso pide año-mes-día', () => {
  assert.ok(revisar('20/11/2026', '31/11/2026').motivo?.includes('Escríbela como 2026-12-25 (año-mes-día)'));
});

test('un número que Excel no puede pintar como fecha no llega vacío', async () => {
  const hoja = XLSX.utils.aoa_to_sheet([['Email', 'Plan', 'Fecha de fin'], ['ana@example.com', 'Bono 10', 20261130], ['eva@example.com', 'Bono 10', -5]]);
  hoja.C2.z = 'm/d/yy'; hoja.C3.z = 'm/d/yy h:mm';
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Bonos');
  const [archivo] = await excelACsv('bonos.xlsx', XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  const filas = validarFilasMembresia(parseCsv(archivo.contenido).rows, { ...MAPEO, sesiones: -1, fecha_inicio: -1, fecha_fin: 2, estado: -1 });
  assert.deepEqual(filas.map((f) => f.estado), ['error', 'error'], archivo.contenido);
});

test('un Excel con el calendario de 1904 (Mac antiguos) no pierde cuatro años', async () => {
  const hoja = XLSX.utils.aoa_to_sheet([['Email', 'Plan', 'Fecha de fin'], ['ana@example.com', 'Bono 10', 46063.375 - 1462]]);
  hoja.C2.z = 'm/d/yy h:mm';
  const libro = XLSX.utils.book_new();
  libro.Workbook = { WBProps: { date1904: true } };
  XLSX.utils.book_append_sheet(libro, hoja, 'Bonos');
  const [archivo] = await excelACsv('bonos.xlsx', XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
  assert.ok(archivo.contenido.includes('2026-02-10 09:00'), archivo.contenido);
});

test('«30-nov-26», la fecha corta de Excel, se entiende', () => {
  for (const [escrita, iso] of [['30-nov-26', '2026-11-30'], ['30-Nov-2026', '2026-11-30'], ['10-Dec-25', '2025-12-10'], ['30 nov. 2026', '2026-11-30'], ['30/ago/2026', '2026-08-30']]) {
    assert.equal(revisar('20/11/2025', escrita).datos.fechaFin, iso, escrita);
  }
  assert.equal(parsearFecha('30-nov-26 10:00'), '2026-11-30');
  for (const sinAnio of ['mar 12-14', '15 mar 10:30', '12 ene 10-11', '24 dic 10.30']) assert.equal(parsearFecha(sinAnio), null, sinAnio);
});

const fin = (i: number, malas: number) => (i < malas ? '31/11/2026' : '2026-12-30');
const bonosDe = (csv: string[]) => analizarDeterminista([{ nombre: 'export.csv', contenido: csv.join('\n') }]).archivos.find((a) => a.entidad === 'membresias');

test('un archivo con muchas fechas mal sigue siendo de bonos: las filas buenas se importan', () => {
  for (const malas of [3, 10]) {
    const a = bonosDe(['Email,Plan,Sesiones restantes,Fecha de inicio,Fecha de fin',
      ...Array.from({ length: 10 }, (_, i) => `c${i}@example.com,Bono 10,4,2026-11-20,${fin(i, malas)}`)]);
    assert.deepEqual([a?.ok, a?.errores], [10 - malas, malas]);
    assert.ok(a!.avisos.some((t) => t.startsWith(`Solo ${(10 - malas) * 10}%`)), a!.avisos.join(' | '));
  }
});

test('ni desaparecen los bonos que vienen en el archivo de clientes', () => {
  const a = bonosDe(['First Name,Last Name,Email,Pricing Option,Remaining,Expiration Date',
    ...Array.from({ length: 10 }, (_, i) => `Clienta${i},Ficticia,c${i}@example.com,Bono 10,4,${fin(i, 3)}`)]);
  assert.deepEqual([a?.ok, a?.errores], [7, 3]);
});

test('lo que no entra se cuenta con la fila del archivo, no con la del envío', () => {
  const validadas = [
    { fila: 1, estado: 'error', motivo: 'fecha', datos: { email: 'ana@example.com' } },
    { fila: 2, estado: 'ok', datos: { email: 'bea@example.com' } },
    { fila: 3, estado: 'ok', datos: { email: 'eva@example.com' } },
  ];
  assert.deepEqual(filasSinImportar(validadas, [{ fila: 2, email: 'eva@example.com', motivo: 'plan' }]).map((f) => [f.fila, f.motivo]), [[1, 'fecha'], [3, 'plan']]);
  assert.deepEqual(filasSinImportar([], []), []);
});

test('el acta no responde de lo que se decidió no traer, ni de las clientas sin bono', () => {
  const validadas = validarFilasMembresia([
    ['ana@example.com', 'Drop-in', '', '', '', ''],
    ['bea@example.com', 'Drop-in', '', '', '31/11/2026', ''],
    ['eva@example.com', '', '', '', '', ''],
    ['sol@example.com', 'Bono X', '', '', '', ''],
  ], MAPEO);
  const mapeo = { 'drop-in': '' };
  const delActa = filasDelActa(validadas, mapeo, true);
  assert.deepEqual(delActa.map((f) => f.fila), [4]);
  // Lo que se envía y lo que cuenta el acta son las mismas filas: el error del servidor cae en su fila.
  assert.equal(aplicarMapeoPlanes(validadas.filter((f) => f.estado === 'ok').map((f) => f.datos), mapeo, []).length, 1);
  assert.deepEqual(filasSinImportar(delActa, [{ fila: 1, email: 'sol@example.com', motivo: 'plan' }]).map((f) => f.fila), [4]);
  // En un archivo solo de bonos, una fila sin plan sí es una incidencia.
  assert.deepEqual(filasDelActa(validadas, mapeo, false).map((f) => f.fila), [3, 4]);
});

test('por qué se rechaza: rellenar el hueco lo dejaba vigente', () => {
  assert.equal(parsearFecha('31/11/2026'), null);
  for (const plan of PLANES.slice(0, 2)) {
    const c = cicloDeMembresiaImportada({ plan, fechaInicio: '2026-11-20', fechaFinArchivo: parsearFecha('31/11/2026'), estadoArchivo: null, saldoArchivo: null, hoy: HOY });
    assert.equal(c.estado, 'ACTIVA', plan.tipo);
  }
});

test('lo que recibe el servidor: fechas ya en ISO, nulas o ausentes', () => {
  assert.equal(motivoFechaIlegible('2026-11-20', '2026-11-30'), null);
  assert.equal(motivoFechaIlegible(null, undefined), null);
  assert.match(motivoFechaIlegible('2026-11-20', '2026-11-31') ?? '', /fecha de fin «2026-11-31»/);
  assert.match(motivoFechaIlegible('2026-13-01', null) ?? '', /fecha de inicio «2026-13-01»/);
});

test('⚠️ el servidor lo rechaza por su cuenta, antes de rellenar nada ni de mirar repetidas', () => {
  const s = readFileSync(new URL('../../app/api/suscripciones/import/route.ts', import.meta.url), 'utf8');
  const rechazo = s.indexOf('motivoFechaIlegible(f.fechaInicio, f.fechaFin)');
  assert.ok(rechazo > 0, 'falta la comprobación en el servidor');
  for (const despues of ['?? hoy', 'duplicadas++', 'cicloDeMembresiaImportada({', "from('suscripciones').insert("]) {
    assert.ok(rechazo < s.indexOf(despues), despues);
  }
});
