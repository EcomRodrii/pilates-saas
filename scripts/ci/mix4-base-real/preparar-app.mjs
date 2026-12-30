// El job `build` monta la app con los valores de relleno del workflow incrustados en el JS. Aquí se cambian por los
// del Supabase local en la copia descargada, para no montarla dos veces.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

if (process.env.CI !== 'true') throw new Error('Solo en CI: reescribe .next');
const cambios = [
  [process.env.NEXT_PUBLIC_SUPABASE_URL_RELLENO, process.env.SUPABASE_LOCAL_URL],
  [process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY_RELLENO, process.env.SUPABASE_LOCAL_ANON_KEY],
];
// Solo con Stripe TEST: el navegador necesita la clave publicable del mismo sandbox.
if (process.env.STRIPE_TEST_PUBLICABLE) cambios.push([process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY, process.env.STRIPE_TEST_PUBLICABLE]);
const hechos = cambios.map(() => 0);
for (const f of readdirSync('.next', { recursive: true })) {
  if (!String(f).endsWith('.js')) continue;
  const ruta = path.join('.next', String(f));
  const antes = readFileSync(ruta, 'utf8');
  let ahora = antes;
  cambios.forEach(([de, a], i) => { const trozos = ahora.split(de); hechos[i] += trozos.length - 1; ahora = trozos.join(a); });
  if (ahora !== antes) writeFileSync(ruta, ahora);
}
console.log(`cambios: dirección ${hechos[0]} · clave anónima ${hechos[1]}`);
if (hechos.some((n) => !n)) throw new Error('El build no traía los valores de relleno esperados');
