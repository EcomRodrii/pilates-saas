// Ensayo con datos ficticios: toma la fila que dejó 05-pruebas-acuerdo-baja.sql (versión + aceptación leídas de la BD)
// y comprueba que el fichero de descarga conserva EXACTOS texto, identificador, huella y constancia.
// Uso: node --experimental-strip-types 05b-verificar-descarga.ts <fila.json>
// No aprueba ningún acuerdo real: la versión es un texto de ensayo sin valor jurídico.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { constanciaAceptacion, textoDescarga } from '../../../lib/dpa/reglas.ts';

const { version: v, aceptacion: a } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const fichero = textoDescarga(a, v);
const comprobaciones: [string, boolean][] = [
  ['el texto de la versión aparece íntegro y sin cambios', fichero.includes(v.texto)],
  ['la huella SHA-256 guardada es la del texto (recalculada)', createHash('sha256').update(v.texto, 'utf8').digest('hex') === v.hash],
  ['la huella figura en el fichero', fichero.includes(v.hash)],
  ['el identificador de la aceptación figura', fichero.includes(`Referencia del registro: ${a.id}`)],
  ['versión, firmante y cargo exactos', fichero.includes(v.version) && fichero.includes(a.firmante_nombre) && fichero.includes(a.firmante_cargo)],
  ['fecha de aceptación exacta (la del servidor)', fichero.includes(a.aceptada_en)],
  ['titular (razón social, NIF, domicilio) tal como estaba en su ficha', ['razonSocial', 'nif', 'direccion'].every(k => fichero.includes(a.estudio_identidad[k]))],
  ['la constancia es la completa y va al principio', fichero.startsWith(constanciaAceptacion(a, v))],
  ['los subencargados congelados de esa versión figuran', fichero.includes(v.subencargados[0].proveedor)],
  ['advierte que no verifica el poder de representación', fichero.includes('no verifica el poder de representación')],
];
let fallos = 0;
for (const [nombre, ok] of comprobaciones) { console.log(`${ok ? 'OK ' : 'FALLA'} ${nombre}`); if (!ok) fallos++; }
assert.equal(fallos, 0);
console.log(`\n${comprobaciones.length} comprobaciones sobre datos de ensayo; no es la aprobación del acuerdo real.`);
