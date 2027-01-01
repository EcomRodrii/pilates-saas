import { NextRequest, NextResponse } from 'next/server';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { respuestaPreflightWidget, conCorsWidget } from '@/lib/cors-widget';
import { paginaCerradaParaPeticion } from '@/lib/publico/pagina-cerrada-peticion';
import { esToken, limpio } from '@/lib/clientas/acceso-ficha-reglas';
import {
  anularSolicitud, canjearInvitacion, estadoDeAcceso, solicitarAcceso, type ResultadoSolicitud,
} from '@/lib/clientas/acceso-ficha-servidor';

// «Ya soy cliente» e invitación personal. Siempre con sesión: el correo y la cuenta salen del token verificado y el
// estudio se comprueba. Ninguna respuesta dice nada de ninguna ficha: solo el estado de lo que ha pedido esa cuenta.

const MENSAJES: Partial<Record<ResultadoSolicitud, { error: string; status: number }>> = {
  apagado: { error: 'Esta opción todavía no está disponible. Habla con el estudio.', status: 503 },
  demasiadas: { error: 'Ahora mismo no podemos recibir tu solicitud. Habla con el estudio.', status: 429 },
  enlace_no_valido: { error: 'Este enlace ya no vale. Pide otro al estudio o marca «Ya soy cliente».', status: 410 },
};

export async function OPTIONS(req: NextRequest) {
  return respuestaPreflightWidget(req);
}

async function contexto(req: NextRequest, studioId: string | null) {
  if (!studioId) return { respuesta: NextResponse.json({ error: 'Falta el estudio' }, { status: 400 }) } as const;
  const user = await verificarUsuarioSupabase(req);
  if (!user?.email) return { respuesta: NextResponse.json({ error: 'No autorizado' }, { status: 401 }) } as const;
  const admin = getSupabaseAdmin();
  if (!admin) return { respuesta: NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 }) } as const;
  const cerrada = await paginaCerradaParaPeticion(req, studioId);
  if (cerrada) return { respuesta: cerrada } as const;
  return { admin, cuenta: { studioId, authUserId: user.userId, email: user.email } } as const;
}

export async function GET(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-acceso-ficha-estado', { max: 60, windowSeconds: 60 });
  if (limited) return limited;
  try {
    const c = await contexto(req, req.nextUrl.searchParams.get('studioId'));
    if ('respuesta' in c) return conCorsWidget(req, c.respuesta!);
    return conCorsWidget(req, NextResponse.json(await estadoDeAcceso(c.admin, c.cuenta)));
  } catch (err) {
    return conCorsWidget(req, errorInterno('public/acceso-ficha GET', err));
  }
}

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-acceso-ficha', { max: 8, windowSeconds: 60 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as
    { accion?: unknown; studioId?: unknown; nombre?: unknown; telefono?: unknown; token?: unknown } | null;
  try {
    const c = await contexto(req, typeof body?.studioId === 'string' ? body.studioId : null);
    if ('respuesta' in c) return conCorsWidget(req, c.respuesta!);
    if (body!.accion === 'anular') {
      await anularSolicitud(c.admin, c.cuenta);
      return conCorsWidget(req, NextResponse.json({ ok: true }));
    }
    const datos = { nombre: limpio(body!.nombre, 120), telefono: limpio(body!.telefono, 32) };
    let resultado: ResultadoSolicitud;
    if (body!.accion === 'solicitar') {
      if (!datos.nombre) return conCorsWidget(req, NextResponse.json({ error: 'Escribe tu nombre' }, { status: 400 }));
      resultado = await solicitarAcceso(c.admin, c.cuenta, datos);
    } else if (body!.accion === 'canjear') {
      resultado = esToken(body!.token)
        ? await canjearInvitacion(c.admin, c.cuenta, body!.token, datos)
        : 'enlace_no_valido';
    } else {
      return conCorsWidget(req, NextResponse.json({ error: 'Acción no válida' }, { status: 400 }));
    }
    const fallo = MENSAJES[resultado];
    if (fallo) return conCorsWidget(req, NextResponse.json({ error: fallo.error }, { status: fallo.status }));
    return conCorsWidget(req, NextResponse.json({ ok: true, resultado }));
  } catch (err) {
    return conCorsWidget(req, errorInterno('public/acceso-ficha POST', err));
  }
}
