// Correos de valoración sin confirmar. Lista (solo lectura) o anota lo comprobado en Resend; NUNCA envía.
//   node --import ./scripts/register-test-hooks.mjs --experimental-strip-types scripts/conciliar-valoraciones.ts
//   … scripts/conciliar-valoraciones.ts --resolver valoracion:<clase>:<socia> enviado|no_enviado
// Necesita las credenciales de servicio en el entorno: contra producción, solo con permiso expreso.
import { getSupabaseAdmin } from '../lib/db/supabase-admin.ts';
import { enviosPorConciliar, resolverEnvio } from '../lib/valoraciones/marcador-envio.ts';

const admin = getSupabaseAdmin();
if (!admin) throw new Error('Faltan las credenciales de Supabase');
const [orden, clave, resultado] = process.argv.slice(2);
if (orden === '--resolver') {
  if (!clave || (resultado !== 'enviado' && resultado !== 'no_enviado')) throw new Error('Uso: --resolver <clave> enviado|no_enviado');
  console.log(await resolverEnvio(admin, clave, resultado) ? 'anotado' : 'no hay ninguna abierta con esa clave');
} else {
  console.table(await enviosPorConciliar(admin));
}
