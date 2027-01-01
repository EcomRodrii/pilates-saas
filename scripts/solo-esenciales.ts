// Soporte: dejar a una cuenta propietaria solo con las comunicaciones esenciales (o revertirlo).
//
//   node --experimental-strip-types --env-file=<fichero fuera del repo> scripts/solo-esenciales.ts \
//        --estudios <id,id> --correo <dirección verificada> [--quitar] [--aplicar]
//
// Sin `--aplicar` solo comprueba y cuenta: no escribe. No imprime direcciones ni claves.
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { operarSoloEsenciales } from '../lib/comunicaciones/operacion-solo-esenciales.ts';

const { values } = parseArgs({ options: {
  estudios: { type: 'string' }, correo: { type: 'string' },
  quitar: { type: 'boolean', default: false }, aplicar: { type: 'boolean', default: false },
} });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const clave = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !clave || !values.estudios || !values.correo) {
  console.error('Faltan --estudios, --correo o las variables de Supabase.');
  process.exit(1);
}

try {
  const admin = createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } });
  const r = await operarSoloEsenciales(admin, {
    estudios: values.estudios.split(',').map(s => s.trim()).filter(Boolean),
    correo: values.correo, quitar: values.quitar, aplicar: values.aplicar,
  });
  console.log(JSON.stringify(r));
} catch (e) {
  console.error(e instanceof Error ? e.message : 'error');
  process.exit(1);
}
