import { test } from 'node:test';
import assert from 'node:assert/strict';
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
  ]), LIMPIO);
  assert.equal(r.frase, '1 omitido por estar repetido o ya en tu lista. 2 sin importar por errores. 1 con una fecha que no es válida.');
  assert.deepEqual(r.problemas, [
    // Primero lo que no ha entrado: la lista se corta a los 50 en pantalla.
    { fila: 3, email: 'sin-arroba', motivo: 'Email no válido' },
    { fila: 4, email: 'nadie@b.com', motivo: 'Falta el nombre' },
    { fila: 2, email: 'bea@b.com', motivo: 'La fecha de nacimiento «31/02/1988» no es válida: no se importa' },
  ]);
});

test('sin fecha de alta válida se dice que queda la del día de la importación', () => {
  const r = resumirImportacion(revisar([['Ana', 'ana@b.com', '31/04/2022', '']]), LIMPIO);
  assert.match(r.problemas[0].motivo, /La fecha de alta «31\/04\/2022» no es válida: una ficha nueva lleva la del día de la importación/);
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
  // Las dos ya estaban (o falló todo): nada de fechas.
  const nada = resumirImportacion(filas, { importadas: 0, duplicadas: 2, errores: [] });
  assert.deepEqual(nada, { frase: '2 omitidos por estar repetidos o ya en tu lista.', problemas: [] });
});
