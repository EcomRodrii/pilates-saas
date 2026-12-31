import { conservacionPermite } from '@/lib/socios/conservacion-acceso';
import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { validarTrazo, NOMBRE_ACUERDOS_ESTUDIO } from '@/lib/firma-acuerdos';
import { cuando } from '@/lib/firma-acuerdos-panel';
import { paginaImprimible } from '@/lib/firma-acuerdos-impresion';

export const dynamic = 'force-dynamic';

// Copia imprimible de una firma (fase 3c). SOLO la propietaria, como «Firmas recibidas»: lleva el trazo, que es
// la prueba. Se pide con el token de la sesión (no es un enlace público) y no se guarda en ningún sitio.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo la propietaria puede descargar las firmas.' }, { status: 403 });
  }
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const { id } = await params;
  try {
    // Segregada tras una supresión: fuera de la lectura ordinaria, también con la clave de servicio.
    if (!await conservacionPermite(admin, sesion.studioId, 'firmas_acuerdos', id, sesion.rol)) {
      return NextResponse.json({ error: 'Firma no encontrada' }, { status: 404 });
    }
    const consulta = (columnas: string) => admin.from('firmas_acuerdos').select(columnas)
      .eq('studio_id', sesion.studioId).eq('id', id).maybeSingle();
    let r = await consulta('id, socio_id, texto_hash, plantilla_id, firmado_en, trazo, origen');
    // Sin las columnas nuevas (código antes que migración): firma del texto de siempre y sin origen conocido.
    if (r.error && ['42703', 'PGRST204'].includes(r.error.code ?? '')) r = await consulta('id, socio_id, texto_hash, firmado_en, trazo');
    if (r.error) throw r.error;
    if (!r.data) return NextResponse.json({ error: 'Firma no encontrada' }, { status: 404 });
    const f = r.data as unknown as {
      socio_id: string; texto_hash: string; plantilla_id?: string | null; firmado_en: string; trazo: unknown; origen?: string | null;
    };

    const [socio, version, plantilla, estudio] = await Promise.all([
      admin.from('socios').select('nombre, apellidos').eq('studio_id', sesion.studioId).eq('id', f.socio_id).maybeSingle(),
      admin.from('acuerdos_firma_versiones').select('texto').eq('studio_id', sesion.studioId).eq('hash', f.texto_hash).maybeSingle(),
      f.plantilla_id
        ? admin.from('plantillas_acuerdos').select('nombre').eq('studio_id', sesion.studioId).eq('id', f.plantilla_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      admin.from('studios').select('nombre').eq('id', sesion.studioId).maybeSingle(),
    ]);
    for (const x of [socio, version, plantilla, estudio]) if (x.error) throw x.error;
    if (!version.data) return NextResponse.json({ error: 'No se encuentra el texto que se firmó.' }, { status: 404 });

    const t = validarTrazo(f.trazo);
    const html = paginaImprimible({
      estudio: (estudio.data?.nombre as string | undefined) ?? '',
      documento: f.plantilla_id ? ((plantilla.data?.nombre as string | undefined) ?? 'Documento') : NOMBRE_ACUERDOS_ESTUDIO,
      clienta: [socio.data?.nombre, socio.data?.apellidos].filter(Boolean).join(' ').trim() || 'Sin nombre',
      firmadoEn: cuando(f.firmado_en),
      origen: f.origen === 'recepcion' || f.origen === 'app' ? f.origen : null,
      hash: f.texto_hash,
      texto: version.data.texto as string,
      trazo: t.ok ? t.trazo : null,
    });
    return new NextResponse(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  } catch (err) {
    return errorInterno('firmas-acuerdos/imprimir:GET', err, 'No se ha podido preparar la copia.');
  }
}
