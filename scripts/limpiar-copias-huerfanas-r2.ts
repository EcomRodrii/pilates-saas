// Borra de R2 las carpetas de copias (`backups/<estudio>/`) de estudios que ya
// no existen. Por defecto SOLO LISTA (no borra nada). Irreversible con --borrar.
//
// 1) La lista de estudios se lee EN DIRECTO, solo lectura (GET), del proyecto de
//    producción esperado, y se comprueba completa contra el total que declara
//    Supabase. Entorno: SUPABASE_URL (o NEXT_PUBLIC_SUPABASE_URL) y la clave de
//    servicio SUPABASE_SERVICE_ROLE_KEY; el script no escribe nada en Supabase.
//    Un fichero JSON de ids solo sirve para LISTAR: con él no se puede borrar.
// 2) Con las variables R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y
//    R2_BUCKET_UE (y R2_BUCKET si aún existe el viejo) del entorno de producción:
//      node --experimental-strip-types --import ./scripts/register-test-hooks.mjs \
//        scripts/limpiar-copias-huerfanas-r2.ts --desde-supabase [--excluir=id1,id2]
//    Revisa el listado: al final imprime la HUELLA del inventario exacto (claves por
//    bucket + entorno + lista de estudios). Para borrar, repite el mismo comando con
//      --borrar --confirmo=<esa huella>
//    Aborta, sin borrar nada, si algo cambió desde la revisión (otras claves aunque el
//    total coincida, otro entorno, otra lista), si el origen no es el proyecto de
//    producción, si la lista está incompleta o si una carpeta tiene copias dentro de
//    la retención (90 días): exclúyela con --excluir.
//
// Imprime SOLO ids de estudio, recuentos y fechas, nunca el contenido de una copia.
import { readFileSync } from 'node:fs';
import { inventarioR2, borrarClavesExactasR2, r2Configurado } from '../lib/r2.ts';
import { planLimpiezaHuerfanas } from '../lib/backups/carpetas-huerfanas-r2.ts';
import { leerEstudiosEnLectura } from '../lib/backups/fuente-estudios.ts';
import { inventarioABorrar, huellaBorrado, confirmacionDe, motivosParaAbortar, type InventarioBucket, type FuenteEstudios } from '../lib/backups/borrado-huerfanas-r2.ts';

const args = process.argv.slice(2);
const flags = args.filter(a => a.startsWith('--'));
const ruta = args.find(a => !a.startsWith('--'));
const borrar = flags.includes('--borrar');
const desdeSupabase = flags.includes('--desde-supabase');
if (!desdeSupabase && !ruta) { console.error('Uso: limpiar-copias-huerfanas-r2.ts --desde-supabase [--excluir=a,b] [--borrar --confirmo=<huella>]  (o <estudios.json> solo para listar)'); process.exit(2); }
if (borrar && !desdeSupabase) { console.error('BLOQUEADO: para borrar, la lista de estudios debe leerse en directo con --desde-supabase; un fichero local no demuestra su origen ni que esté completa.'); process.exit(2); }
if (!r2Configurado()) { console.error('Faltan las variables R2_* del entorno.'); process.exit(2); }

const excluir = (flags.find(f => f.startsWith('--excluir='))?.slice('--excluir='.length) ?? '').split(',').filter(Boolean);
const confirmo = flags.find(f => f.startsWith('--confirmo='))?.slice('--confirmo='.length).trim();

/** Lista de estudios: en directo (cada lectura la vuelve a pedir) o, solo para listar, de fichero. */
async function obtenerFuente(): Promise<FuenteEstudios> {
  if (desdeSupabase) {
    const l = await leerEstudiosEnLectura(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '', process.env.SUPABASE_SERVICE_ROLE_KEY || '');
    return { ids: l.ids, generadoEn: l.generadoEn, proyecto: l.proyecto, total: l.total };
  }
  const crudo = JSON.parse(readFileSync(ruta!, 'utf8')) as unknown;
  const ids = Array.isArray(crudo) ? crudo : (crudo as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((i): i is string => typeof i === 'string')) throw new Error('El fichero debe ser un array JSON NO vacío de textos, o { ids: [...] }.');
  return { ids, generadoEn: new Date().toISOString() };
}

/** Inventario real de todos los buckets, plan y huella, en un solo paso. */
async function leerEstado() {
  const fuente = await obtenerFuente();
  const ids = fuente.ids as string[];
  const buckets: InventarioBucket[] = await inventarioR2('backups/');
  const unidas = [...new Set(buckets.flatMap(b => b.claves))];
  const plan = planLimpiezaHuerfanas(unidas, ids, excluir);
  const inventario = inventarioABorrar(plan, buckets);
  return { fuente, buckets, unidas, plan, inventario, huella: huellaBorrado(inventario, fuente) };
}

let e: Awaited<ReturnType<typeof leerEstado>>;
try { e = await leerEstado(); } catch (err) { console.error(`ABORTADO: ${(err as Error).message}`); process.exit(2); }
if (desdeSupabase) console.log(`Estudios leídos del proyecto de producción: ${e.fuente.total} (lista completa).`);
else console.log('AVISO: lista de fichero, sin origen verificado: solo vale para listar.');
console.log(`Buckets: ${e.buckets.map(b => `${b.etiqueta} (${b.claves.length} objetos)`).join(' · ')}`);
console.log(`Carpetas de estudios existentes: ${e.plan.conservadas} · huérfanas: ${e.plan.huerfanas.length} · excluidas: ${e.plan.excluidas.length} · claves raras (no se tocan): ${e.plan.claveRara}`);
for (const h of e.plan.huerfanas) console.log(`  ${h.prefijo} · ${h.objetos} objetos · ${h.masAntigua?.slice(0, 10) ?? '?'} → ${h.masReciente?.slice(0, 10) ?? '?'}`);
console.log(`Huella del inventario: ${confirmacionDe(e.huella)}`);

if (!borrar) { console.log('Modo listado: no se ha borrado nada. Para borrar: --borrar --confirmo=<huella>'); process.exit(0); }

const motivos = motivosParaAbortar({ plan: e.plan, fuente: e.fuente, ahora: new Date(), confirmoOperador: confirmo, huellaActual: e.huella });
if (motivos.length) { console.error('ABORTADO, no se ha borrado nada:\n- ' + motivos.join('\n- ')); process.exit(2); }

// Segunda lectura inmediatamente antes de borrar: si algo se movió, parar.
let e2: Awaited<ReturnType<typeof leerEstado>>;
try { e2 = await leerEstado(); } catch (err) { console.error(`ABORTADO al releer: ${(err as Error).message}`); process.exit(2); }
if (e2.huella !== e.huella) { console.error('ABORTADO: el inventario cambió mientras se preparaba el borrado. No se ha borrado nada.'); process.exit(2); }

for (const b of e.inventario) await borrarClavesExactasR2(b.etiqueta, b.claves);
const despues = await leerEstado();
console.log(`Borrado terminado. Carpetas huérfanas que quedan: ${despues.plan.huerfanas.length}.`);
process.exit(despues.plan.huerfanas.length ? 1 : 0);
