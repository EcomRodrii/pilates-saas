// Borra de R2 las carpetas de copias (`backups/<estudio>/`) de estudios que ya
// no existen. Por defecto SOLO LISTA (no borra nada). Irreversible con --borrar.
//
// 1) Ids de los estudios que SÍ existen, del panel SQL de Supabase:
//      select id from public.studios;
//    guardados como JSON: un array de textos.
// 2) Con las variables R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y
//    R2_BUCKET_UE (y R2_BUCKET si aún existe el viejo) del entorno de producción:
//      node --experimental-strip-types --import ./scripts/register-test-hooks.mjs \
//        scripts/limpiar-copias-huerfanas-r2.ts estudios.json [--excluir=id1,id2]
//    Revisa el listado. Para borrar, repite el mismo comando añadiendo
//      --borrar --confirmo=<número de carpetas que has revisado>
//
// Imprime SOLO ids de estudio, recuentos y fechas, nunca el contenido de una copia.
import { readFileSync } from 'node:fs';
import { listarTodasLasClaves, borrarPrefijoR2, r2Configurado } from '../lib/r2.ts';
import { planLimpiezaHuerfanas } from '../lib/backups/carpetas-huerfanas-r2.ts';

const [, , ruta, ...flags] = process.argv;
if (!ruta) { console.error('Uso: limpiar-copias-huerfanas-r2.ts <estudios.json> [--excluir=a,b] [--borrar --confirmo=N]'); process.exit(2); }
if (!r2Configurado()) { console.error('Faltan las variables R2_* del entorno.'); process.exit(2); }

const ids = JSON.parse(readFileSync(ruta, 'utf8')) as unknown;
if (!Array.isArray(ids) || !ids.every((x): x is string => typeof x === 'string') || ids.length === 0) {
  console.error('El fichero debe ser un array JSON NO vacío de textos (los id de estudios).'); process.exit(2);
}
const excluir = (flags.find(f => f.startsWith('--excluir='))?.slice('--excluir='.length) ?? '').split(',').filter(Boolean);
const borrar = flags.includes('--borrar');
const confirmo = Number(flags.find(f => f.startsWith('--confirmo='))?.slice('--confirmo='.length));

const claves = await listarTodasLasClaves('backups/');
const plan = planLimpiezaHuerfanas(claves, ids, excluir);
console.log(`Objetos bajo backups/: ${claves.length} · carpetas de estudios existentes: ${plan.conservadas} · huérfanas: ${plan.huerfanas.length} · excluidas: ${plan.excluidas.length} · claves raras (no se tocan): ${plan.claveRara}`);
for (const h of plan.huerfanas) console.log(`  ${h.prefijo} · ${h.objetos} objetos · ${h.masAntigua?.slice(0, 10) ?? '?'} → ${h.masReciente?.slice(0, 10) ?? '?'}`);

if (!borrar) { console.log('Modo listado: no se ha borrado nada.'); process.exit(0); }
if (confirmo !== plan.huerfanas.length) {
  console.error(`Para borrar hay que confirmar el número exacto de carpetas: --confirmo=${plan.huerfanas.length} (has pasado ${Number.isFinite(confirmo) ? confirmo : 'nada'}). No se ha borrado nada.`);
  process.exit(2);
}
// Salvaguarda: si el listado de estudios no encaja con R2 (p. ej. fichero de otro entorno), mejor parar.
if (plan.conservadas === 0) { console.error('Ninguna carpeta de R2 corresponde a un estudio de la lista: el fichero parece de otro entorno. No se ha borrado nada.'); process.exit(2); }

for (const h of plan.huerfanas) await borrarPrefijoR2(h.prefijo);
const despues = planLimpiezaHuerfanas(await listarTodasLasClaves('backups/'), ids, excluir);
console.log(`Borrado terminado. Carpetas huérfanas que quedan: ${despues.huerfanas.length}.`);
process.exit(despues.huerfanas.length ? 1 : 0);
