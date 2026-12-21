import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { puedeGestionarCalendario } from '@/lib/permisos-reglas';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { plazasLibresEncendido } from '@/lib/interruptor-por-estudio';
import { rangoDePlazasLibres } from '@/lib/calendario/plazas-libres';
import { contarPlazasLibres } from '@/lib/calendario/plazas-libres-servidor';
import { lecturasPlazasLibres } from '@/lib/calendario/plazas-libres-lecturas';
import { errorInterno } from '@/lib/errores-servidor';
import { finDelDiaEstudio, hoyEnEstudio, inicioDelDiaEstudio } from '@/lib/utils';

export const dynamic = 'force-dynamic';

// «Plazas libres» del Calendario (P3.9). Sin `desde`/`hasta` es la sonda
// (`{ disponible }`); con ellos, las cifras de cada clase del rango (como mucho
// un mes). Todo se cuenta en el servidor: con un mes, `/api/calendario` cortaría
// las reservas a mil filas en silencio y la pantalla diría que hay sitio en una
// clase llena. Solo ids y cifras: los nombres los pone el panel.
//
// ⚠️ El estudio sale SIEMPRE de la sesión y el rol se comprueba AQUÍ (las
// lecturas van con service-role): el mismo permiso que gestionar el calendario.
// Apagado mientras el interruptor `CALENDARIO_PLAZAS_LIBRES` no lo encienda.
// Qué se hace con los datos (y por qué falla cerrado) vive en
// `lib/calendario/plazas-libres-servidor.ts`, con sus pruebas; las lecturas,
// en `lib/calendario/plazas-libres-lecturas.ts`.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeGestionarCalendario(sesion.rol)) return NextResponse.json({ error: 'No tienes permiso para esto' }, { status: 403 });
  const encendido = plazasLibresEncendido(sesion.studioId);

  const params = req.nextUrl.searchParams;
  if (!params.has('desde') && !params.has('hasta')) {
    return NextResponse.json({ disponible: encendido }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (!encendido) return NextResponse.json({ disponible: false }, { headers: { 'Cache-Control': 'no-store' } });

  const hoy = hoyEnEstudio();
  const rango = rangoDePlazasLibres(params.get('desde'), params.get('hasta'), hoy);
  if (!rango.ok) return NextResponse.json({ error: rango.error }, { status: 400 });

  const limited = await enforceRateLimit(req, 'calendario-plazas-libres', { max: 30, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const lecturas = lecturasPlazasLibres(admin, sesion.studioId);

  try {
    const ahora = new Date();
    const desdeIso = new Date(Math.max(new Date(inicioDelDiaEstudio(rango.desde)).getTime(), ahora.getTime())).toISOString();
    const { ofertaOcupa, sesiones } = await contarPlazasLibres(lecturas, { desdeIso, hastaIso: finDelDiaEstudio(rango.hasta), ahoraMs: ahora.getTime() });
    // `ofertaOcupa` va en la respuesta para que la leyenda diga la verdad en cada estudio;
    // `contadoEn`, para decir de cuándo es la foto.
    return NextResponse.json(
      { disponible: true, hoy, desde: rango.desde, hasta: rango.hasta, ofertaOcupa, contadoEn: ahora.toISOString(), sesiones },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    return errorInterno('calendario/plazas-libres:GET', err, 'No se han podido contar las plazas libres.');
  }
}
