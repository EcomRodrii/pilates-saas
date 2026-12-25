import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { claveRateLimit, enforceRateLimit, rateLimit } from '@/lib/rate-limit';
import { clientIp } from '@/lib/rate-limit-core';
import { errorInterno } from '@/lib/errores-servidor';
import { cuentaSinConfirmar, fijarContrasenaAlConfirmar } from '@/lib/auth/primera-confirmacion';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { accesoRevision } from '@/lib/auth/acceso-revision-servidor';

export const dynamic = 'force-dynamic';

// Verificación del código de 6 cifras del correo: el de alta (sustituye al
// enlace de confirmación) y el de entrar de una cuenta que ya existe.
//
// Por qué pasa por un endpoint propio y no `supabase.auth.verifyOtp()`
// directo desde el cliente: gotrue no lleva la cuenta de intentos fallidos
// por email (solo limita `/auth/v1/verify` por IP, 30 cada 5 min — mismo
// límite que ya tenía el proyecto en `[auth.rate_limit] token_verifications`,
// ver supabase/config.toml). Un código de 6 dígitos sin límite de intentos
// POR EMAIL es fuerza-bruteable en ~10^5 intentos de media rotando IP. Esta
// ruta añade ESE segundo cerrojo antes de reenviar la petición a gotrue, en dos
// niveles: por email desde un mismo origen, para que quien se equivoca desde un
// sitio no agote los intentos de los demás, y por email en total, que limita lo
// que se puede probar por esta ruta desde muchos (GoTrue tiene además su límite
// por IP en su propio endpoint). Usa la misma RPC atómica `rate_limit_hit`
// que el resto del proyecto (I14, lib/rate-limit.ts).
//
// El cliente de aquí usa la clave ANON (no service-role): verifyOtp es un
// endpoint público de auth, pensado para llamarse sin sesión — no hace falta
// ni se debe elevar privilegios para esto.
//
// gotrue devuelve el MISMO error ("Email link is invalid or has expired",
// `otp_expired`) tanto si el código está mal escrito como si de verdad
// caducó — a propósito, para no dar a quien prueba una pista de "casi
// aciertas". No se fabrica aquí una distinción que gotrue niega
// deliberadamente por seguridad: un único mensaje honesto cubre ambos casos.
const INTENTOS_POR_ORIGEN = { max: 6, windowSeconds: 900 };
const INTENTOS_POR_EMAIL = { max: 12, windowSeconds: 900 };
const claveEmail = (email: string) => `otp-verify-email:${email}`;
const claveOrigen = (email: string, req: Request) => `otp-verify-origen:${email}|${clientIp(req)}`;

async function soltarCerrojo(email: string, req: Request) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  for (const clave of [claveOrigen(email, req), claveEmail(email)]) {
    const opaca = await claveRateLimit(clave);
    if (opaca) await admin.from('rate_limits').delete().eq('bucket_key', opaca);
  }
}

function demasiadosIntentos(resetAt: Date | null) {
  const retryAfter = resetAt ? Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000)) : 900;
  return NextResponse.json(
    { error: 'Demasiados intentos. Solicita un código nuevo en unos minutos.', errorCode: 'DEMASIADOS_INTENTOS' },
    { status: 429, headers: { 'retry-after': String(retryAfter) } },
  );
}

export async function POST(req: NextRequest) {
  const porIp = await enforceRateLimit(req, 'otp-verify', { max: 30, windowSeconds: 300 });
  if (porIp) return porIp;

  const body = await req.json().catch(() => null) as { email?: string; token?: string; contrasena?: unknown } | null;
  const email = body?.email?.trim().toLowerCase();
  const token = body?.token?.trim();
  if (!email || !token || !/^\d{6}$/.test(token)) {
    return NextResponse.json({ error: 'Código inválido.', errorCode: 'INVALIDO' }, { status: 400 });
  }

  // En este orden: un origen ya frenado no sigue gastando del total del email.
  const porOrigen = await rateLimit(claveOrigen(email, req), INTENTOS_POR_ORIGEN);
  if (!porOrigen.allowed) return demasiadosIntentos(porOrigen.resetAt);
  const porEmail = await rateLimit(claveEmail(email), INTENTOS_POR_EMAIL);
  if (!porEmail.allowed) return demasiadosIntentos(porEmail.resetAt);

  const errorCodigo = () => NextResponse.json(
    {
      error: 'El código no es correcto o ha caducado. Comprueba el código o solicita uno nuevo.',
      errorCode: 'INVALIDO',
      // Los intentos que le quedan, para que la pantalla pueda decirlo. Solo
      // con un recuento de verdad (`resetAt`): si el limitador no ha podido
      // contar (fail-open), «te quedan 6» sería un número inventado.
      ...(porOrigen.resetAt ? { intentosRestantes: Math.min(porOrigen.remaining, porEmail.remaining) } : {}),
    },
    { status: 400 },
  );

  // La cuenta de demo de la revisión de Apple, con su código fijo (docs/APP-IOS.md,
  // lib/auth/acceso-revision.ts). Va DESPUÉS de los dos límites de arriba. Para
  // cualquier otro email, o sin las variables APP_REVIEW_*, no hace nada.
  const revision = await accesoRevision(email, token);
  if (revision.tipo === 'rechazado') return errorCodigo();
  if (revision.tipo === 'ok') {
    await soltarCerrojo(email, req);
    return NextResponse.json({ ok: true, session: revision.session });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const admin = getSupabaseAdmin();
  if (!url || !anonKey || !admin) {
    return NextResponse.json({ error: 'Servicio no configurado.', errorCode: 'INVALIDO' }, { status: 503 });
  }
  // Sin `autoRefreshToken: false`, este cliente se queda en memoria renovando la
  // sesión que se entrega abajo, y a la segunda renovación el testigo del móvil ya
  // no vale: la app pedía entrar otra vez a las pocas horas (I-006).
  const auth = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Antes de gastar el código: ¿es este el que confirma la cuenta? Sin saberlo no se sigue.
  const terminar = 'No hemos podido terminar. Pide un código nuevo e inténtalo otra vez.';
  let sinConfirmar: string | null;
  try {
    sinConfirmar = await cuentaSinConfirmar(admin, email);
  } catch (err) {
    return errorInterno('auth/otp/verificar:cuenta', err, 'No hemos podido comprobar el código. Inténtalo de nuevo.');
  }

  // `email`, no `signup`: con `signup` gotrue solo mira el código de ALTA
  // (`confirmation_token`), y una cuenta que ya existe no recibe ese correo sino
  // el de «entrar» (Magic Link), cuyo código vive en `recovery_token`. Desde que
  // esa plantilla manda solo el código (#2522), con `signup` ninguna alumna que
  // ya tenía cuenta podía entrar con él. `email` acepta los dos —primero el de
  // alta, luego el de entrar— (gotrue `verify.go`, verificación de OTP por correo).
  // El límite de intentos por email de arriba es el mismo para los dos.
  const { data, error } = await auth.auth.verifyOtp({ email, token, type: 'email' });
  if (error || !data.session) return errorCodigo();

  // Auditoría 22ª pasada (3-sep-2026), S-1: único sitio seguro para resetear
  // el cerrojo de intentos. Antes existía `/api/auth/otp/reenviado`, un
  // endpoint aparte que lo borraba con solo `{email}` en el cuerpo — sin
  // captcha ni prueba de que un reenvío hubiera pasado por ahí de verdad,
  // así que cualquiera podía vaciar el límite de 6 intentos/15min de
  // CUALQUIER email a voluntad. Aquí SÍ hay prueba real: `verifyOtp` ya
  // respondió con éxito dos líneas arriba. Best-effort (nunca debe tumbar un
  // login que ya tuvo éxito): si falla, el peor caso es que el cerrojo viejo
  // siga en pie unos minutos más para un email que ya no lo necesita.
  // La fila se guarda con la clave opaca (HMAC), no con el email en claro: hay
  // que recomponerla igual que la compuso `rateLimit` o el DELETE no toca nada.
  // La contraseña, lo primero: cada viaje de más antes de esto alarga el rato con la anterior puesta.
  if (sinConfirmar) {
    try {
      const puesta = await fijarContrasenaAlConfirmar({
        admin, userId: sinConfirmar, url, anonKey, token: data.session.access_token, contrasena: body?.contrasena,
      });
      if (!puesta) return NextResponse.json({ error: terminar, errorCode: 'INVALIDO' }, { status: 503 });
    } catch (err) {
      return errorInterno('auth/otp/verificar:contrasena', err, terminar);
    }
  }

  await soltarCerrojo(email, req);

  // Solo lo estrictamente necesario para que el navegador rehidrate la
  // sesión con `setSession()` — nunca se registra el token en logs (Next.js
  // no serializa el body de la petición por defecto, y aquí no se llama a
  // ningún `console.log`/Sentry con `token` ni con la sesión completa).
  return NextResponse.json({
    ok: true,
    session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
  });
}
