// Borra de R2 las carpetas de copias (`backups/<estudio>/`) de estudios que ya
// no existen. Por defecto SOLO LISTA (no borra nada). Irreversible con --borrar.
//
// 1) Lista de estudios que SÍ existen, del panel SQL de Supabase (mismo entorno):
//      select json_build_object('generadoEn', now(), 'ids', json_agg(id)) from public.studios;
//    guardada como JSON `{ "generadoEn": "<ISO>", "ids": ["id1", ...] }`.
//    (Un array simple solo sirve para listar; para borrar hace falta `generadoEn`, máx. 12 h.)
// 2) Con las variables R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y
//    R2_BUCKET_UE (y R2_BUCKET si aún existe el viejo) del entorno de producción:
//      node --experimental-strip-types --import ./scripts/register-test-hooks.mjs \
//        scripts/limpiar-copias-huerfanas-r2.ts estudios.json [--excluir=id1,id2]
//    Revisa el listado: al final imprime la HUELLA del inventario exacto (claves por
//    bucket + entorno + lista de estudios). Para borrar, repite el mismo comando con
//      --borrar --confirmo=<esa huella>
//    Aborta, sin borrar nada, si algo cambió desde la revisión (otras claves aunque el
//    total coincida, otro entorno, otra lista), si la lista tiene más de 12 h o si una
//    carpeta tiene copias dentro de la retención (90 días): exclúyela con --excluir.
//
// Imprime SOLO ids de estudio, recuentos y fechas, nunca el contenido de una copia.
import { readFileSync } from 'node:fs';
import { inventarioR2, borrarClavesExactasR2, r2Configurado } from '../lib/r2.ts';
import { planLimpiezaHuerfanas } from '../lib/backups/carpetas-huerfanas-r2.ts';
import { inventarioABorrar, huellaBorrado, confirmacionDe, motivosParaAbortar, type InventarioBucket } from '../lib/backups/borrado-huerfanas-r2.ts';

const [, , ruta, ...flags] = process.argv;
if (!ruta) { console.error('Uso: limpiar-copias-huerfanas-r2.ts <estudios.json> [--excluir=a,b] [--borrar --confirmo=<huella>]'); process.exit(2); }
if (!r2Configurado()) { console.error('Faltan las variables R2_* del entorno.'); process.exit(2); }

const crudo = JSON.parse(readFileSync(ruta, 'utf8')) as unknown;
const esIds = (x: unknown): x is string[] => Array.isArray(x) && x.length > 0 && x.every(i => typeof i === 'string');
const objeto = crudo && typeof crudo === 'object' && !Array.isArray(crudo) ? crudo as { ids?: unknown; generadoEn?: unknown } : null;
const ids = esIds(crudo) ? crudo : objeto && esIds(objeto.ids) ? objeto.ids : null;
if (!ids) { console.error('El fichero debe ser { "generadoEn": ISO, "ids": [..] } con ids NO vacío (o un array de textos solo para listar).'); process.exit(2); }
const generadoEn = typeof objeto?.generadoEn === 'string' ? objeto.generadoEn : '';
const fuente = { ids, generadoEn };
const excluir = (flags.find(f => f.startsWith('--excluir='))?.slice('--excluir='.length) ?? '').split(',').filter(Boolean);
const borrar = flags.includes('--borrar');
const confirmo = flags.find(f => f.startsWith('--confirmo='))?.slice('--confirmo='.length).trim();

/** Inventario real de todos los buckets, plan y huella, en un solo paso. */
async function leerEstado() {
  const buckets: InventarioBucket[] = await inventarioR2('backups/');
  const unidas = [...new Set(buckets.flatMap(b => b.claves))];
  const plan = planLimpiezaHuerfanas(unidas, ids!, excluir);
  const inventario = inventarioABorrar(plan, buckets);
  return { buckets, unidas, plan, inventario, huella: huellaBorrado(inventario, fuente) };
}

const e = await leerEstado();
console.log(`Buckets: ${e.buckets.map(b => `${b.etiqueta} (${b.claves.length} objetos)`).join(' · ')}`);
console.log(`Carpetas de estudios existentes: ${e.plan.conservadas} · huérfanas: ${e.plan.huerfanas.length} · excluidas: ${e.plan.excluidas.length} · claves raras (no se tocan): ${e.plan.claveRara}`);
for (const h of e.plan.huerfanas) console.log(`  ${h.prefijo} · ${h.objetos} objetos · ${h.masAntigua?.slice(0, 10) ?? '?'} → ${h.masReciente?.slice(0, 10) ?? '?'}`);
console.log(`Huella del inventario: ${confirmacionDe(e.huella)}`);

if (!borrar) { console.log('Modo listado: no se ha borrado nada. Para borrar: --borrar --confirmo=<huella>'); process.exit(0); }

const motivos = motivosParaAbortar({ plan: e.plan, fuente, ahora: new Date(), confirmoOperador: confirmo, huellaActual: e.huella });
if (motivos.length) { console.error('ABORTADO, no se ha borrado nada:\n- ' + motivos.join('\n- ')); process.exit(2); }

// Segunda lectura inmediatamente antes de borrar: si algo se movió, parar.
const e2 = await leerEstado();
if (e2.huella !== e.huella) { console.error('ABORTADO: el inventario cambió mientras se preparaba el borrado. No se ha borrado nada.'); process.exit(2); }

for (const b of e.inventario) await borrarClavesExactasR2(b.etiqueta, b.claves);
const despues = await leerEstado();
console.log(`Borrado terminado. Carpetas huérfanas que quedan: ${despues.plan.huerfanas.length}.`);
process.exit(despues.plan.huerfanas.length ? 1 : 0);
