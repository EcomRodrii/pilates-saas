import { bloqueoIaDelEstudio } from '@/lib/ai/bloqueo-ia-estudio';
import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { verificarSesionStaff } from '@/lib/auth-server';
import { bloqueoPorFeature } from '@/lib/billing/billing-guard';
import { bloqueoIaDatosDeSalud } from '@/lib/ai/ia-datos-de-salud';
import { parseJsonIA } from '@/lib/ai/parse-ia';
import { FICHA_CLINICA_CLASE_SYSTEM_PROMPT, buildFichaClinicaClaseUserPrompt } from '@/lib/ai/ficha-clinica-clase-prompt';
import type { ResumenClaseSalud } from '@/lib/ficha-clinica';
import { errorInterno } from '@/lib/errores-servidor';
import { enforceRateLimit } from '@/lib/rate-limit';
import { puedeVerFichaClinica } from '@/lib/permisos-reglas';
import { comprobarAccesoSaludClase } from '@/lib/datos-salud/acceso-servidor';

const client = new Anthropic();

export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeVerFichaClinica(sesion.rol)) {
    return NextResponse.json({ error: 'No tienes permiso para ver la ficha clínica' }, { status: 403 });
  }
  const limited = await enforceRateLimit(req, 'ai-ficha-clinica-clase', { max: 20, windowSeconds: 60 }, sesion.studioId);
  if (limited) return limited;
  const bloqueoIA = await bloqueoPorFeature(sesion.studioId, 'ia');
  if (bloqueoIA) return bloqueoIA;
  const iaApagada = await bloqueoIaDelEstudio(sesion.studioId);
  if (iaApagada) return iaApagada;
  // Datos de salud: no salen hacia la IA mientras no haya acuerdo con el proveedor.
  const bloqueoSalud = bloqueoIaDatosDeSalud();
  if (bloqueoSalud) return bloqueoSalud;
  try {
    // El cliente envía el agregado ANÓNIMO ya calculado (resumenSaludClase) y
    // la clase de la que sale. No llegan nombres — la IA solo redacta (§9).
    const { sesionId, ...resumen } = (await req.json()) as ResumenClaseSalud & { sesionId?: unknown };
    if (typeof resumen?.totalAlumnas !== 'number') {
      return NextResponse.json({ error: 'Resumen inválido' }, { status: 400 });
    }
    // Una instructora solo prepara las clases que imparte (sus alumnas por
    // definición); la propietaria, cualquiera de su estudio.
    const acceso = await comprobarAccesoSaludClase(sesion, sesionId);
    if (!acceso.ok) return NextResponse.json({ error: acceso.error }, { status: acceso.status });

    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 600,
      system: FICHA_CLINICA_CLASE_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildFichaClinicaClaseUserPrompt(resumen) }],
    });

    const raw = message.content[0].type === 'text' ? message.content[0].text : '';

    let parsed: { resumen: string; evitar: string[]; variantes: string[] };
    try {
      parsed = parseJsonIA(raw);
    } catch {
      return NextResponse.json({ error: 'Respuesta IA inválida', raw }, { status: 500 });
    }

    return NextResponse.json({
      resumen: parsed.resumen ?? '',
      evitar: Array.isArray(parsed.evitar) ? parsed.evitar : [],
      variantes: Array.isArray(parsed.variantes) ? parsed.variantes : [],
    });
  } catch (err: unknown) {
    return errorInterno('ai/ficha-clinica-clase:POST', err, 'No se ha podido generar el resumen con IA.');
  }
}
