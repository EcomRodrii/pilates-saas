// Concilia las copias de seguridad de R2 con la tabla `backups`. SOLO LECTURA:
// lista R2 y compara con un fichero de claves; no borra nada, ni en R2 ni en la
// base de datos.
//
// 1) Saca las claves de la base de datos (en el panel SQL de Supabase):
//      select storage_key from public.backups where storage_key is not null;
//    y guárdalas como JSON: un array de textos.
// 2) Con las variables R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y
//    R2_BUCKET_UE (o R2_BUCKET) del entorno de producción:
//      node --experimental-strip-types --import ./scripts/register-test-hooks.mjs \
//        scripts/conciliar-copias-r2.ts claves.json
//
// Imprime SOLO recuentos y fechas, nunca el contenido de ninguna copia. Con
// --listar muestra además las claves huérfanas (llevan el id del estudio).
import { readFileSync } from 'node:fs';
import { listarTodasLasClaves, r2Configurado } from '../lib/r2.ts';
import { conciliarCopiasR2 } from '../lib/backups/conciliacion-r2.ts';

const [, , ruta, ...flags] = process.argv;
if (!ruta) { console.error('Uso: conciliar-copias-r2.ts <claves.json> [--listar]'); process.exit(2); }
if (!r2Configurado()) { console.error('Faltan las variables R2_* del entorno.'); process.exit(2); }

const filas = JSON.parse(readFileSync(ruta, 'utf8')) as unknown;
if (!Array.isArray(filas) || !filas.every((x): x is string => typeof x === 'string')) {
  console.error('El fichero debe ser un array JSON de textos (las storage_key).'); process.exit(2);
}

const enR2 = await listarTodasLasClaves('');
const r = conciliarCopiasR2(enR2, filas);
console.log(`Objetos en R2: ${enR2.length} (copias bajo backups/: ${r.totalEnR2}, otros: ${r.otrosObjetos})`);
console.log(`Filas de backups con fichero: ${r.totalFilas}`);
console.log(`Huérfanas (en R2 sin fila): ${r.huerfanas.length}${r.huerfanaMasAntigua ? ` · la más antigua: ${r.huerfanaMasAntigua}` : ''}`);
console.log(`Filas sin fichero en R2: ${r.filasSinFichero.length}`);
if (flags.includes('--listar')) for (const k of r.huerfanas) console.log(`  huérfana: ${k}`);
process.exit(r.huerfanas.length || r.filasSinFichero.length ? 1 : 0);
