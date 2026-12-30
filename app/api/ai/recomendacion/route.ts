import { bloqueoIaDelEstudio } from '@/lib/ai/bloqueo-ia-estudio';
import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { RECOMENDACION_SYSTEM_PROMPT, buildRecomendacionUserPrompt, type RecomendacionInput } from '@/lib/ai/recomendacion-prompt';
import { verificarSesionStaff } from '@/lib/auth-server';
import { bloqueoPorFeature } from '@/lib/billing/billing-guard';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { datosDeActividad, datosLigadosAlId, textoClaseLlena } from '@/lib/privacidad/datos-recomendacion';
import { leerSinMarketing } from '@/lib/privacidad/sin-marketing';
import { parseJsonIA } from '@/lib/ai/parse-ia';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';

const client = new Anthropic();

/** `false` sin id, sin ficha en este estudio, con oposición o si no se puede leer. */
async function puedePerfilarse(studioId: string, socioId: unknown): Promise<boolean> {
  const admin = getSupabaseAdmin();
  if (!admin || typeof socioId !== 'string' || !socioId) return false;
  const { data, error } = await admin.from('socios').select('id').eq('id', socioId).eq('studio_id', studioId).maybeSingle();
  if (error || !data) return false;
  return leerSinMarketing(admin, studioId, socioId).then(sin => !sin.has(socioId), () => false);
}

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  // Genera el texto de mensajes de marketing a socias (REACTIVACION, CROSS_SELL)
  // o de aviso a la propietaria (CLASE_LLENA) — mismo alcance que
  // /api/ai/campana-asistente: comunicación con clientas, fuera de la lista
  // blanca de instructora/recepción/manager en permisos-reglas.ts.
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede generar estas recomendaciones' }, { status: 403 });
  }
  const limited = await enforceRateLimit(req, 'ai-recomendacion', { max: 20, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;
  const bloqueoIA = await bloqueoPorFeature(sesion.studioId, 'ia');
  if (bloqueoIA) return bloqueoIA;
  const iaApagada = await bloqueoIaDelEstudio(sesion.studioId);
  if (iaApagada) return iaApagada;
  try {
    const body = await req.json() as RecomendacionInput;
    if (body.tipo !== 'REACTIVACION' && body.tipo !== 'CLASE_LLENA' && body.tipo !== 'CROSS_SELL') {
      return NextResponse.json({ error: 'tipo inválido' }, { status: 400 });
    }
    // Estos dos hablan de una persona: su oposición se mira por id y sus datos salen de ese id,
    // no de la petición (podrían ser de otra).
    let entrada: RecomendacionInput;
    if (body.tipo === 'CLASE_LLENA') {
      const admin = getSupabaseAdmin();
      const actividad = admin ? await datosDeActividad(admin, sesion.studioId, body as unknown as Record<string, unknown>) : null;
      if (!admin || !actividad) return NextResponse.json({ error: 'No se reconoce esa clase.' }, { status: 400 });
      // Con alguien que se opuso o limitó (o sin poder comprobarlo) no sale nada hacia la IA: se redacta aquí.
      const sin = await leerSinMarketing(admin, sesion.studioId).catch(() => null);
      if (!sin || sin.size > 0) return NextResponse.json({ asunto: '', mensaje: textoClaseLlena(actividad) });
      entrada = actividad;
    } else {
      const socioId = (body as { socioId?: unknown }).socioId;
      const admin = getSupabaseAdmin();
      const ligados = admin && typeof socioId === 'string' && (await puedePerfilarse(sesion.studioId, socioId))
        ? await datosLigadosAlId(admin, sesion.studioId, socioId, body as unknown as Record<string, unknown>)
        : null;
      if (!ligados) {
        return NextResponse.json({ error: 'No se puede redactar con los datos de esta persona.', codigo: 'OPOSICION' }, { status: 403 });
      }
      entrada = ligados;
    }

    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 400,
      system: RECOMENDACION_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildRecomendacionUserPrompt(entrada) }],
    });

    const raw = message.content[0].type === 'text' ? message.content[0].text : '';

    let parsed: { asunto: string; mensaje: string };
    try {
      parsed = parseJsonIA(raw);
    } catch {
      return NextResponse.json({ error: 'No se ha podido generar la recomendación automáticamente', raw }, { status: 500 });
    }

    return NextResponse.json({ asunto: parsed.asunto ?? '', mensaje: parsed.mensaje ?? '' });
  } catch (err: unknown) {
    return errorInterno('ai/recomendacion:POST', err, 'No se ha podido generar la recomendación automáticamente.');
  }
}
