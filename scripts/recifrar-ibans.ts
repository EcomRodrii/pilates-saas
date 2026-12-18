// Recifrado masivo de los IBAN (mandatos SEPA y cuenta acreedora del estudio). Ver lib/billing/recifrado-iban.ts.
//
//   Simulación (por defecto; no cambia ningún dato, solo deja auditoría):
//     node --experimental-strip-types scripts/recifrar-ibans.ts
//   Verificación de estado de claves (no escribe):
//     node --experimental-strip-types scripts/recifrar-ibans.ts --verificar [--copias-verificadas="referencia de la comprobación"]
//   Ejecución REAL (solo con autorización expresa de quien administra los datos):
//     RECIFRADO_AUTORIZADO=si node --experimental-strip-types scripts/recifrar-ibans.ts --ejecutar \
//       --autorizado-por="nombre" --copia-previa="referencia de la copia/punto de restauración" --confirmar-host=<host de la base>
//   Reanudar tras una parada: repetir el mismo comando (es idempotente) o añadir --desde-mandatos=<id> --desde-studios=<id>.
//
// Entorno: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SEPA_CLAVE_CIFRADO (y SEPA_CLAVE_CIFRADO_ANTERIOR durante la rotación).
// No imprime ni guarda ningún IBAN ni ninguna clave.
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { clavesIbanDelEntorno } from '../lib/billing/iban-cifrado.ts';
import { ejecutarRecifrado, verificarEstado } from '../lib/billing/recifrado-iban.ts';
import { almacenSupabase } from '../lib/billing/recifrado-iban-supabase.ts';

const args = new Map(process.argv.slice(2).map(a => { const [k, ...v] = a.replace(/^--/, '').split('='); return [k!, v.join('=') || 'true'] as const; }));
const fallar = (m: string): never => { console.error(`recifrar-ibans: ${m}`); process.exit(2); };

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) fallar('faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
const host = new URL(url!).host;
const claves = clavesIbanDelEntorno();
if (!claves.actual || claves.malformada) fallar('SEPA_CLAVE_CIFRADO no está o no es una clave válida de 32 bytes en base64');

const admin = createClient(url!, key!, { auth: { persistSession: false } });
const almacen = almacenSupabase(admin);

if (args.has('verificar')) {
  const e = await verificarEstado({ almacen, claves, copiasVerificadas: args.get('copias-verificadas') ?? null });
  console.log(JSON.stringify({ host, ...e }, null, 2));
  process.exit(e.claveAnteriorRetirable ? 0 : 1);
}

const ejecutar = args.has('ejecutar');
if (ejecutar) {
  if (process.env.RECIFRADO_AUTORIZADO !== 'si') fallar('la ejecución real exige RECIFRADO_AUTORIZADO=si');
  if (!args.get('autorizado-por') || !args.get('copia-previa')) fallar('la ejecución real exige --autorizado-por y --copia-previa');
  if (args.get('confirmar-host') !== host) fallar(`--confirmar-host debe ser exactamente ${host}`);
}
const resumen = await ejecutarRecifrado({
  almacen, claves, modo: ejecutar ? 'EJECUCION' : 'SIMULACION', ejecucionId: `recifrado-${new Date().toISOString().slice(0, 19)}-${randomUUID().slice(0, 8)}`,
  desde: { mandatos_sepa: args.get('desde-mandatos') ?? null, studios: args.get('desde-studios') ?? null },
  maxFilas: args.has('max') ? Number(args.get('max')) : undefined,
});
if (ejecutar) {
  // Deja constancia de quién autorizó y con qué copia previa (sin datos bancarios).
  await admin.from('banco_accesos_auditoria').insert({
    studio_id: 'plataforma', operacion: 'RECIFRADO', objeto: 'CUENTA_ACREEDORA', objeto_id: resumen.ejecucionId,
    cantidad: resumen.recifradas + resumen.cifradasLegado, finalidad: `Recifrado masivo autorizado por ${args.get('autorizado-por')}; copia previa: ${args.get('copia-previa')}`, origen: 'scripts/recifrar-ibans.ts',
  });
}
console.log(JSON.stringify({ host, ...resumen }, null, 2));
process.exit(resumen.errores > 0 || resumen.conflictos > 0 || !resumen.completo ? 1 : 0);
