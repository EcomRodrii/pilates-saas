import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { COLUMNAS_POLITICA, politicaDeFila } from '@/lib/politica-datos';

// Ajustes de protección de datos del estudio (menores, salud, IA). Solo PROPIETARIO. Opt-in: por defecto
// todo apagado. La escritura se CONFIRMA leyendo la fila devuelta.
async function propietaria(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return { error: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) };
  if (sesion.rol !== 'PROPIETARIO') return { error: NextResponse.json({ error: 'Solo la propietaria puede cambiar esto' }, { status: 403 }) };
  const admin = getSupabaseAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) };
  return { sesion, admin };
}

export async function GET(req: NextRequest) {
  const g = await propietaria(req);
  if ('error' in g) return g.error;
  const { data, error } = await g.admin.from('studios').select(COLUMNAS_POLITICA).eq('id', g.sesion.studioId).maybeSingle();
  if (error) return errorInterno('estudio/politica-datos:GET', error, 'No se ha podido leer el ajuste.');
  return NextResponse.json(politicaDeFila(data as Record<string, unknown> | null));
}

export async function PUT(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'estudio-politica-datos', { max: 20, windowSeconds: 60 });
  if (limited) return limited;
  const g = await propietaria(req);
  if ('error' in g) return g.error;
  const b = await req.json().catch(() => null) as Record<string, unknown> | null;
  const cambios: Record<string, boolean> = {};
  if (typeof b?.bloquearMenores === 'boolean') {
    // Al activarlo la propietaria acepta expresamente en qué consiste: una comprobación de edad DECLARADA
    // (fecha de nacimiento o «tengo 18 años o más»), sin verificar identidad ni pedir documento, y que una
    // fecha ausente o inválida solo se rechaza cuando las pantallas envían la declaración.
    if (b.bloquearMenores === true && b.confirmaComprobacionEdad !== true) {
      return NextResponse.json({ error: 'Confirma que entiendes que es una comprobación de edad declarada, no una verificación de identidad.', codigo: 'CONFIRMACION_EDAD' }, { status: 400 });
    }
    cambios.politica_bloquear_menores = b.bloquearMenores;
  }
  if (typeof b?.saludDesactivada === 'boolean') cambios.politica_salud_desactivada = b.saludDesactivada;
  if (typeof b?.iaDesactivada === 'boolean') cambios.politica_ia_desactivada = b.iaDesactivada;
  if (typeof b?.exigirEvidenciaMandato === 'boolean') cambios.politica_exigir_evidencia_mandato = b.exigirEvidenciaMandato;
  if (typeof b?.altaMinima === 'boolean') cambios.politica_alta_minima = b.altaMinima;
  if (typeof b?.exigirAutorizacionTutor === 'boolean') cambios.politica_autorizacion_tutor = b.exigirAutorizacionTutor;
  if (Object.keys(cambios).length === 0) return NextResponse.json({ error: 'Nada que cambiar' }, { status: 400 });
  const { data, error } = await g.admin.from('studios').update(cambios).eq('id', g.sesion.studioId).select(COLUMNAS_POLITICA).single();
  if (error || !data) return errorInterno('estudio/politica-datos:PUT', error, 'No se ha podido guardar. Inténtalo de nuevo.');
  return NextResponse.json(politicaDeFila(data as Record<string, unknown>));
}
