import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { textoDescarga, type AceptacionDpa, type VersionDpa } from '@/lib/dpa/reglas';

// Descarga del acuerdo ACEPTADO por el estudio: constancia + texto exacto de la versión aceptada + sus subencargados.
// Solo PROPIETARIO y solo de SU estudio. Sin aceptación no hay fichero (404): no se entrega un texto sin aceptar.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'estudio-dpa-descarga', { max: 20, windowSeconds: 60 });
  if (limited) return limited;
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') return NextResponse.json({ error: 'Solo la propietaria puede descargar el acuerdo' }, { status: 403 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });
  const a = await admin.from('dpa_aceptaciones')
    .select('id, version_hash, firmante_nombre, firmante_cargo, aceptada_en, estudio_identidad, declaracion_representacion, nivel_autenticacion, email_firmante, email_verificado')
    .eq('studio_id', sesion.studioId).order('aceptada_en', { ascending: false }).limit(1).maybeSingle();
  if (a.error) return errorInterno('estudio/dpa/descarga:aceptacion', a.error, 'No se ha podido leer la aceptación.');
  if (!a.data) return NextResponse.json({ error: 'Este estudio no ha aceptado ningún acuerdo.', codigo: 'SIN_ACEPTACION' }, { status: 404 });
  const v = await admin.from('dpa_versiones').select('hash, version, texto, subencargados, publicada_en').eq('hash', a.data.version_hash as string).maybeSingle();
  if (v.error || !v.data) return errorInterno('estudio/dpa/descarga:version', v.error ?? new Error('versión no encontrada'), 'No se ha podido leer el acuerdo aceptado.');
  // La huella se RECALCULA del texto que se entrega (UTF-8, tal cual está guardado) y se compara con la registrada:
  // el fichero demuestra por sí mismo que el texto descargado es el aceptado. Si no coincidiera, no se disimula.
  const huella = createHash('sha256').update((v.data as { texto: string }).texto, 'utf8').digest('hex');
  const cuerpo = textoDescarga(a.data as unknown as AceptacionDpa, v.data as unknown as VersionDpa, huella);
  return new NextResponse(cuerpo, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Disposition': `attachment; filename="acuerdo-de-encargo-${String((v.data as { version: string }).version).replace(/[^A-Za-z0-9._-]/g, '_')}.txt"`,
      'Cache-Control': 'no-store',
      'X-Huella-SHA256': huella,
    },
  });
}
