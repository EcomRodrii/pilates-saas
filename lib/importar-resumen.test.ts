import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { autoMapear, validarFilas } from './csv.ts';
import { resumirImportacion } from './importar-resumen.ts';

const CABECERAS = ['Nombre', 'Email', 'Fecha de alta', 'Fecha de nacimiento'];
const revisar = (filas: string[][]) => validarFilas(filas, autoMapear(CABECERAS));
const LIMPIO = { importadas: 1, duplicadas: 0, errores: [] };

test('todo entra entero: «Todo limpio.»', () => {
  const r = resumirImportacion(revisar([['Ana', 'ana@b.com', '15/03/2022', '02/06/1990']]), LIMPIO);
  assert.deepEqual(r, { frase: 'Todo limpio.', problemas: [] });
});

// Una buena, un 31/02, un correo mal escrito, una sin nombre y una repetida.
test('⚠️ con un 31/02 o filas descartadas en la revisión NO dice «Todo limpio», aunque el servidor no se queje', () => {
  const r = resumirImportacion(revisar([
    ['Ana', 'ana@b.com', '', '02/06/1990'],
    ['Bea', 'bea@b.com', '', '31/02/1988'],
    ['Eva', 'sin-arroba', '', ''],
    ['', 'nadie@b.com', '', ''],
    ['Ana', 'ana@b.com', '', ''],
  ]), { ...LIMPIO, importadas: 2 });
  assert.equal(r.frase, '1 omitido por estar repetido o ya en tu lista. 2 sin importar por errores. 1 con una fecha que no es válida.');
  assert.deepEqual(r.problemas, [
    // Primero lo que no ha entrado: la lista se corta a los 50 en pantalla.
    { fila: 3, email: 'sin-arroba', motivo: 'Email no válido' },
    { fila: 4, email: 'nadie@b.com', motivo: 'Falta el nombre' },
    { fila: 2, email: 'bea@b.com', motivo: 'La fecha de nacimiento «31/02/1988» no es válida: no se importa' },
    { fila: 5, email: 'ana@b.com', motivo: 'Email repetido en el archivo: no se importa' },
  ]);
});

test('sin fecha de alta válida se dice que queda la del día de la importación', () => {
  const r = resumirImportacion(revisar([['Ana', 'ana@b.com', '31/04/2022', '']]), LIMPIO);
  assert.match(r.problemas[0].motivo, /La fecha de alta «31\/04\/2022» no es válida: se pone la del día de la importación/);
});

test('los errores del servidor llevan la fila del ARCHIVO, no la del lote enviado', () => {
  const r = resumirImportacion(revisar([
    ['', 'nadie@b.com', '', ''],      // fila 1: no se envía
    ['Bea', 'bea@b.com', '', ''],     // fila 2: la 1.ª que recibe el servidor
  ]), { importadas: 1, duplicadas: 3, errores: [{ fila: 1, email: 'bea@b.com', motivo: 'Menor de 18 años' }] });
  assert.deepEqual(r.problemas.map((p) => p.fila), [1, 2]);
  assert.equal(r.problemas[1].motivo, 'Menor de 18 años');
  assert.match(r.frase, /^3 omitidos por estar repetidos o ya en tu lista\. 2 sin importar por errores\.$/);
});

test('⚠️ de una fila que no ha entrado no se dice que ha perdido la fecha', () => {
  const filas = revisar([['Ana', 'ana@b.com', '31/04/2022', ''], ['Bea', 'bea@b.com', '31/04/2022', '']]);
  // El servidor rechaza a Ana; Bea entra sin su fecha.
  const r = resumirImportacion(filas, { importadas: 1, duplicadas: 0, errores: [{ fila: 1, email: 'ana@b.com', motivo: 'Menor de 18 años' }] });
  assert.deepEqual(r.problemas.map((p) => [p.fila, p.motivo.slice(0, 16)]), [[1, 'Menor de 18 años'], [2, 'La fecha de alta']]);
  assert.equal(r.frase, '1 sin importar por errores. 1 con una fecha que no es válida.');
  // Las dos ya estaban: se dice cuáles, y nada de fechas.
  const nada = resumirImportacion(filas, { importadas: 0, duplicadas: 2, filasDuplicadas: [1, 2], errores: [] });
  assert.equal(nada.frase, '2 omitidos por estar repetidos o ya en tu lista.');
  assert.deepEqual(nada.problemas.map((p) => [p.fila, p.motivo]), [
    [1, 'Ya existe en tu lista de clientes: no se importa'], [2, 'Ya existe en tu lista de clientes: no se importa'],
  ]);
});

test('⚠️ con repetidas de por medio, la fecha perdida se dice solo de quien ha entrado', () => {
  const filas = revisar([
    ['', 'nadie@b.com', '', ''],               // 1: no se envía
    ['Ana', 'ana@b.com', '31/04/2022', ''],    // 2: el servidor la omite (enviada 1)
    ['Bea', 'bea@b.com', '31/04/2022', ''],    // 3: entra (enviada 2)
    ['Eva', 'eva@b.com', '31/04/2022', ''],    // 4: enviada 3
  ]);
  const fechas = (s: Parameters<typeof resumirImportacion>[1]) =>
    resumirImportacion(filas, s).problemas.filter((p) => p.motivo.startsWith('La fecha')).map((p) => p.fila);
  assert.deepEqual(fechas({ importadas: 2, duplicadas: 1, filasDuplicadas: [1], errores: [] }), [3, 4]);
  // Se paró a medias tras la primera: Eva no ha entrado.
  assert.deepEqual(fechas({ importadas: 1, duplicadas: 1, filasDuplicadas: [1], errores: [] }), [3]);
  // Un servidor que no dice cuáles: no se afirma nada de nadie.
  assert.deepEqual(fechas({ importadas: 2, duplicadas: 1, errores: [] }), []);
  // El servidor sí las devuelve, en las dos respuestas (completa y a medias).
  const ruta = readFileSync(new URL('../app/api/socios/import/route.ts', import.meta.url), 'utf8');
  assert.equal(ruta.match(/duplicadas: filasDuplicadas\.length,\s+filasDuplicadas,/g)?.length, 2);
  assert.match(ruta, /filasDuplicadas\.push\(numFila\)/);
});
