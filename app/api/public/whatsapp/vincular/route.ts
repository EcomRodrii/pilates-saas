import { after, NextRequest, NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { verificarUsuarioSupabase } from '@/lib/auth-server';
import { dbGetIntegracionConfig, socioAutenticado } from '@/lib/db/supabase-data-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { errorInterno } from '@/lib/errores-servidor';
import { whatsappDelEstudio } from '@/lib/whatsapp-estudio';
import { numeroWhatsApp } from '@/lib/whatsapp';
import { hashToken, pedidoDesde, TOKEN_VINCULACION_VALIDO } from '@/lib/whatsapp-chat/enlaces';
import { telefonoE164 } from '@/lib/decision/mensajes-socia';
import { avisarCupoAgotado, enviarAcciones, menuDisponible } from '@/lib/whatsapp-chat/reservas-servidor';
import { puedeContestar } from '@/lib/whatsapp-chat/pausa-servidor';
import { fichaVerificada } from '@/lib/whatsapp-chat/interruptor';

// Vinculación segura de un solo uso: la alumna abre el enlace que le mandó el chat, entra con SU cuenta del estudio y esta
// ruta une «este WhatsApp» con «esta ficha» dentro de ESE estudio. La ficha sale del JWT verificado (nunca del body) y el
// estudio, del propio enlace; el token se consume en una sola transacción (`consumir_vinculacion_whatsapp`): una carrera, un
// enlace usado o caducado no vincula. Y solo vale si el WhatsApp que lo pidió es el teléfono de la ficha que confirma: un
// enlace reenviado a otra persona no une ese chat con su ficha.
const MENSAJES: Record<string, { status: number; error: string }> = {
  SIN_ACTIVAR: { status: 403, error: 'Tu estudio todavía no ha activado esto para tu ficha. Habla con el estudio.' },
  OTRO_NUMERO: { status: 403, error: 'No hemos podido comprobar que ese WhatsApp sea el teléfono de tu ficha. Revisa el teléfono en tu app o habla con el estudio.' },
  NO_EXISTE: { status: 404, error: 'Este enlace no es válido. Pide uno nuevo en WhatsApp.' },
  CADUCADA: { status: 410, error: 'Este enlace ha caducado. Pide uno nuevo en WhatsApp.' },
  USADA: { status: 409, error: 'Este enlace ya se ha usado. Si necesitas otro, escríbele de nuevo al asistente.' },
  FICHA_OTRO_ESTUDIO: { status: 403, error: 'Esta cuenta no es de este estudio.' },
  CONTACTO_YA_VINCULADO: { status: 409, error: 'Este WhatsApp ya está vinculado a otra ficha. Habla con el estudio.' },
};

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'public-whatsapp-vincular', { max: 10, windowSeconds: 600 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { token?: unknown; acepto?: unknown } | null;
  const token = typeof body?.token === 'string' && TOKEN_VINCULACION_VALIDO.test(body.token) ? body.token : null;
  if (!token) return NextResponse.json({ error: MENSAJES.NO_EXISTE.error }, { status: 404 });

  if (body?.acepto !== true) return NextResponse.json({ error: 'Marca la casilla para confirmar que quieres usar este WhatsApp.' }, { status: 400 });

  const user = await verificarUsuarioSupabase(req);
  if (!user) return NextResponse.json({ error: 'Entra con tu cuenta del estudio para confirmar que eres tú.', codigo: 'sin-sesion' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  try {
    const hash = hashToken(token);
    const { data: fila } = await admin.from('whatsapp_vinculaciones').select('id, studio_id, contacto_ref').eq('token_hash', hash).maybeSingle();
    if (!fila) return NextResponse.json({ error: MENSAJES.NO_EXISTE.error }, { status: 404 });
    const studioId = fila.studio_id as string;
    const socioId = await socioAutenticado(user.userId, studioId);
    if (!socioId) return NextResponse.json({ error: MENSAJES.FICHA_OTRO_ESTUDIO.error }, { status: 403 });

    // Sin identificador estable de Meta no se une nada: un número puede acabar en otras manos.
    if (!String(fila.contacto_ref).startsWith('bsuid:') || !fichaVerificada(process.env.WHATSAPP_VINCULACION_FICHAS, socioId)) {
      return NextResponse.json({ error: MENSAJES.SIN_ACTIVAR.error }, { status: MENSAJES.SIN_ACTIVAR.status });
    }
    const { data: ficha, error: errorFicha } = await admin.from('socios').select('telefono').eq('id', socioId).eq('studio_id', studioId).maybeSingle();
    if (errorFicha) throw new Error(errorFicha.message);
    if (!pedidoDesde(token, telefonoE164(ficha?.telefono as string | null | undefined))) {
      return NextResponse.json({ error: MENSAJES.OTRO_NUMERO.error }, { status: MENSAJES.OTRO_NUMERO.status });
    }

    const { data, error } = await admin.rpc('consumir_vinculacion_whatsapp', { p_token_hash: hash, p_studio_id: studioId, p_socio_id: socioId });
    if (error) throw new Error(error.message);
    if (data !== 'OK') {
      const m = MENSAJES[String(data)] ?? { status: 400, error: 'No hemos podido vincular tu WhatsApp.' };
      return NextResponse.json({ error: m.error }, { status: m.status });
    }

    // Se lo cuenta el chat (una sola vez: la clave es el id de la vinculación).
    const ref = fila.contacto_ref as string;
    // La vinculación ya está hecha: si esto falla, solo falta el botón para volver al chat.
    const wa = await dbGetIntegracionConfig(studioId, 'WHATSAPP').then(whatsappDelEstudio).catch(() => null);
    const numero = wa ? await numeroWhatsApp(wa) : null;
    after(async () => {
      try {
        if (!wa || !await menuDisponible(admin, wa, studioId)) return;
        const creds = { token: wa.token, phoneId: wa.phoneId };
        const destino = ref.startsWith('tel:') ? ref.slice(4) : ref;
        if (!(await puedeContestar(admin, studioId, [ref], wa.phoneId, wa.topeServicio,
          () => avisarCupoAgotado(admin, studioId, creds, destino, req.nextUrl.origin)))) return;
        await enviarAcciones(admin, studioId, creds, destino, `vinc:${fila.id as string}`, [
          { t: 'botones', texto: '✅ Listo: ya sé quién eres. ¿Qué quieres hacer?', botones: [{ id: 'w:ini:r', titulo: 'Ver huecos' }, { id: 'w:menu', titulo: 'Ver el menú' }] },
        ]);
      } catch (e) {
        Sentry.captureException(e, { tags: { area: 'whatsapp', paso: 'vinculacion-aviso' } });
      }
    });
    return NextResponse.json({ ok: true, numero });
  } catch (err) {
    return errorInterno('public/whatsapp/vincular:POST', err, 'No hemos podido vincular tu WhatsApp. Inténtalo de nuevo.');
  }
}
