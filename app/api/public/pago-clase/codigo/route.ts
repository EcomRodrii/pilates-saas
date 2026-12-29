import { after, NextRequest, NextResponse } from 'next/server';
import { clientIp, enforceRateLimit, topeEstricto } from '@/lib/rate-limit';
import { retryAfterSeconds, secretoRateLimit } from '@/lib/rate-limit-core';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { captchaDeServidorListo, verificarCaptcha } from '@/lib/auth/captcha-servidor';
import { quienPaga } from '@/lib/billing/clave-checkout-embebido';
import { enviarCodigoDePago } from '@/lib/billing/codigo-pago-clase';
import { buzonDe, leerPagoConCorreo } from '@/lib/billing/codigo-pago-clase-peticion';
import { enviarEmailCodigoAcceso, envioDeCodigosListo } from '@/lib/emails/codigo-acceso-server';

// Pide el código para seguir con un pago de clase ya empezado (`pago-empezado`), sin sesión. La regla, en
// lib/billing/codigo-pago-clase.ts.
//
// Contesta lo mismo haya o no algo que mandar, y tarda lo mismo: mirar, guardar y enviar va en `after`. Los topes cuentan antes
// de mirar nada, por la misma razón. Si el correo no sale, tampoco lo sabe quien lo pide: puede pedir otro.
//
// Orden: IP → datos → captcha → topes por correo. El captcha va antes para que nadie gaste los envíos de otra persona sin
// pasarlo; donde falta su clave no se manda nada. Si Cloudflare no contesta se deja pasar (`verificarCaptcha`): quedan los topes.
const SIN_SERVICIO = 'Ahora mismo no podemos mandarte el código. Inténtalo en un rato, o escribe al estudio. En este intento no te hemos cobrado nada.';
const DEMASIADOS = 'Has pedido varios códigos seguidos. Usa el último que te haya llegado o vuelve a intentarlo más tarde.';
const HORA = 3600;
/** Códigos por hora a un mismo correo: desde un sitio, y entre todos los sitios, estudios y clases. */
const TOPE_CORREO_E_IP = 3;
const TOPE_CORREO = 6;

const responder = (cuerpo: object, status = 200, cabeceras: Record<string, string> = {}) =>
  NextResponse.json(cuerpo, { status, headers: { 'Cache-Control': 'no-store', ...cabeceras } });

export async function POST(req: NextRequest) {
  const limitado = await enforceRateLimit(req, 'pago-clase-codigo', { max: 10, windowSeconds: 900 });
  if (limitado) return limitado;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const pago = leerPagoConCorreo(body);
  if (!pago) return responder({ error: 'Falta el correo o la clase.' }, 400);

  const admin = getSupabaseAdmin();
  const secreto = secretoRateLimit(process.env);
  if (!admin || !secreto || !envioDeCodigosListo() || !captchaDeServidorListo()) return responder({ error: SIN_SERVICIO }, 503);

  const captcha = await verificarCaptcha(typeof body?.captcha === 'string' ? body.captcha : undefined, { ip: clientIp(req) });
  if (captcha !== 'ok') {
    return responder({ error: 'No hemos podido comprobar que no eres un robot. Vuelve a intentarlo; si sigue fallando, recarga la página.' }, 400);
  }

  // Cerrados si el contador falla: sin contar, esto mandaría correos sin límite a quien se escriba.
  const quien = quienPaga(null, buzonDe(pago.correo));
  for (const [clave, max] of [[`pago-clase-codigo-correo-ip:${quien}:${clientIp(req)}`, TOPE_CORREO_E_IP], [`pago-clase-codigo-correo:${quien}`, TOPE_CORREO]] as const) {
    const tope = await topeEstricto(clave, { max, windowSeconds: HORA });
    // Sin `resetAt` no se ha podido contar: no es que haya pedido muchos.
    if (!tope.allowed && !tope.resetAt) return responder({ error: SIN_SERVICIO }, 503);
    if (!tope.allowed) return responder({ error: DEMASIADOS }, 429, { 'Retry-After': String(retryAfterSeconds(tope.resetAt, HORA)) });
  }

  const reto = crypto.randomUUID();
  after(() => enviarCodigoDePago(admin, { ...pago, reto, secreto, enviar: correo => enviarEmailCodigoAcceso({ ...correo, para: 'pago-de-clase' }) }));
  return responder({ ok: true, reto });
}
