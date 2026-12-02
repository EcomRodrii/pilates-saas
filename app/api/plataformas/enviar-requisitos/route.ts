import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { enforceRateLimit } from '@/lib/rate-limit';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { plataformaDePeticion } from '@/lib/plataformas/pedir-acceso';
import { tieneRequisitos } from '@/lib/plataformas/requisitos';
import { correoRequisitosPlataforma } from '@/lib/emails/tentare/requisitos-plataforma';

// Le manda a la propietaria, por correo, lo que necesita y lo que tiene que hacer para empezar con Wellhub o con Urban Sports Club
// (`lib/plataformas/requisitos.ts`): lo mismo que ve en pantalla al conectarla.
//
// Solo la PROPIETARIA, como el resto de Conexiones. El estudio y la dirección salen de la SESIÓN, nunca del body: aquí el body solo
// elige la plataforma, y a quién se escribe no se puede cambiar (si no, sería un relay para escribir a cualquiera). Tres envíos
// por estudio y plataforma al día: activar y desactivar el interruptor no puede llenar un buzón.

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'plataformas-requisitos-ip', { max: 20, windowSeconds: 60 });
  if (limited) return limited;

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo la propietaria puede conectar una plataforma' }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { plataforma?: unknown } | null;
  const plataforma = plataformaDePeticion(body?.plataforma);
  if (!plataforma || !tieneRequisitos(plataforma)) return NextResponse.json({ error: 'Plataforma no válida' }, { status: 400 });

  const repetida = await enforceRateLimit(
    req, `plataformas-requisitos-${plataforma.toLowerCase()}`, { max: 3, windowSeconds: 86_400 }, sesion.studioId,
  );
  if (repetida) {
    return NextResponse.json({ error: 'Ya te lo hemos mandado hoy. Revisa tu correo.', yaEnviado: true }, { status: 429 });
  }

  // Sin dirección en la cuenta o sin servicio de correo no se ha mandado nada, y la pantalla no debe decir que sí.
  if (!sesion.email) return NextResponse.json({ ok: true, enviado: false, motivo: 'sin-correo' });
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.startsWith('re_XXXX')) return NextResponse.json({ ok: true, enviado: false, motivo: 'sin-servicio' });

  const admin = getSupabaseAdmin();
  const { data: fila } = admin
    ? await admin.from('studios').select('nombre').eq('id', sesion.studioId).maybeSingle()
    : { data: null };
  const estudioNombre = ((fila?.nombre as string | null | undefined) ?? '').trim().slice(0, 120);

  const pestana = plataforma === 'URBAN_SPORTS_CLUB' ? 'urban-sports-club' : 'wellhub';
  const correo = correoRequisitosPlataforma({
    plataforma, estudioNombre, urlConexiones: `${req.nextUrl.origin}/apps/integraciones?pestana=${pestana}`,
  });

  try {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({
      from: process.env.RESEND_FROM || 'Tentare <onboarding@resend.dev>',
      to: [sesion.email],
      subject: correo.asunto,
      html: correo.html,
    });
    if (error) {
      console.error('[plataformas-enviar-requisitos]', error);
      return NextResponse.json({ error: 'No se ha podido enviar. Inténtalo de nuevo en un rato.' }, { status: 502 });
    }
  } catch (err) {
    console.error('[plataformas-enviar-requisitos]', err);
    return NextResponse.json({ error: 'No se ha podido enviar. Inténtalo de nuevo en un rato.' }, { status: 502 });
  }

  return NextResponse.json({ ok: true, enviado: true });
}
