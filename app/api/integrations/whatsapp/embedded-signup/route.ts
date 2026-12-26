import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import {
  intercambiarCodigoWhatsApp, unicoNumeroDeLaCuenta, numerosDeLaCuenta, validarConexionEmbeddedSignup, suscribirWabaAWebhook, leerCuentaWaba, leerNumeroConCoexistencia, leerAppsSuscritas, registrarNumeroWhatsApp,
} from '@/lib/whatsapp';
import { sincronizarPlantillas } from '@/lib/whatsapp-plantillas-servidor';
import { createHmac } from 'node:crypto';
import { verificarConexion } from '@/lib/whatsapp-chat/verificacion-conexion';
import { dbGuardarConexionWhatsappEmbeddedSignup, dbActualizarConfigWhatsapp } from '@/lib/db/supabase-data-admin';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { registrarSaludIntegracion } from '@/lib/integraciones/registrar-salud';
import { altaWhatsappAutorizada } from '@/lib/whatsapp-chat/interruptor';
import * as Sentry from '@sentry/nextjs';

// Callback de Meta WhatsApp Embedded Signup v4 (ver WHATSAPP_AUDIT.md,
// Fase B/D, y META_SETUP.md). El navegador solo manda lo que Meta le dio en
// el popup — `code` (de un solo uso, 30s) y los IDs informativos del
// postMessage `WA_EMBEDDED_SIGNUP` — pero NADA de eso se persiste sin
// validarlo aquí contra la Graph API real con el App Secret, salvo
// `businessId`: es puramente informativo (no se lee en ningún otro sitio del
// repo, ni gatea ningún permiso — RLS sigue siendo la cerradura real), así
// que se guarda tal cual llega sin una llamada extra a Meta para verificarlo.
//
// `studioId` SIEMPRE de la sesión, igual que el resto de endpoints de
// integraciones (`/api/integrations/config`, `/probar`) — nunca del payload
// del cliente, y reforzado además por el mismo `WITH CHECK` de la RLS que ya
// protege el guardado manual.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  // Mismo límite que el resto de endpoints de integraciones: solo la
  // propietaria conecta/reconecta el WhatsApp del estudio.
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede conectar WhatsApp' }, { status: 403 });
  }

  if (!altaWhatsappAutorizada(sesion.studioId)) {
    return NextResponse.json({ ok: false, error: 'La conexión con Meta aún no está disponible para tu estudio' }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as
    | { code?: string; wabaId?: string; phoneNumberId?: string; businessId?: string; coexistencia?: boolean }
    | null;
  const code = body?.code?.trim();
  const wabaId = body?.wabaId?.trim();
  let phoneNumberId = body?.phoneNumberId?.trim();
  // Van dentro de la URL que se le pide a Meta: solo cifras.
  const noEsId = (v: string | undefined) => !!v && !/^\d+$/.test(v);
  if (!code || !wabaId || noEsId(wabaId) || noEsId(phoneNumberId) || (!phoneNumberId && body?.coexistencia !== true)) {
    return NextResponse.json({ ok: false, error: 'Faltan datos de la conexión con Meta' }, { status: 400 });
  }

  const cambio = await intercambiarCodigoWhatsApp(code);
  if (!cambio.ok) {
    return NextResponse.json({ ok: false, error: 'No hemos podido conectar tu WhatsApp. Vuelve a intentarlo.' }, { status: 400 });
  }

  phoneNumberId ||= (await unicoNumeroDeLaCuenta(cambio.token, wabaId)) ?? undefined;
  if (!phoneNumberId) {
    return NextResponse.json({ ok: false, error: 'Meta no nos ha dicho qué número conectar y tu cuenta no tiene exactamente uno. No hemos cambiado nada.' }, { status: 400 });
  }

  // La validación real: ¿el token que acabamos de obtener de verdad da
  // acceso a ESE número y ESA cuenta de WhatsApp Business? Los IDs del
  // navegador son solo una pista, nunca la fuente de verdad.
  const validacion = await validarConexionEmbeddedSignup(cambio.token, phoneNumberId, wabaId);
  if (!validacion.ok) {
    return NextResponse.json({ ok: false, error: 'No hemos podido verificar tu número de WhatsApp. Vuelve a intentarlo.' }, { status: 400 });
  }

  // Y que el número sea de ESA cuenta: con acceso a los dos por separado no basta.
  if (!(await numerosDeLaCuenta(cambio.token, wabaId))?.includes(phoneNumberId)) {
    return NextResponse.json({ ok: false, error: 'Meta no confirma que ese número sea de tu cuenta de WhatsApp. No hemos cambiado nada.' }, { status: 400 });
  }

  // «Conectado» SOLO tras verificar en servidor, contra Meta: cuenta, número y suscripción del webhook (sin ella Meta no entrega
  // los mensajes y nada falla a la vista). La suscripción se pide aquí y se comprueba leyéndola de vuelta: ya no es un
  // «mejor esfuerzo» que se pierde en silencio. Si falta algo, los datos quedan guardados (se puede enviar) pero la salud NO
  // pasa a FUNCIONA y la propietaria ve qué falta.
  const sub = await suscribirWabaAWebhook(cambio.token, wabaId);
  if (!sub.ok) {
    Sentry.captureMessage('[whatsapp embedded-signup] no se pudo suscribir el WABA al webhook', {
      level: 'warning', extra: { studioId: sesion.studioId, wabaId, error: sub.error },
    });
  }
  const verificacion = await verificarConexion({
    cuenta: () => leerCuentaWaba(cambio.token, wabaId),
    numero: () => leerNumeroConCoexistencia(cambio.token, phoneNumberId),
    appsSuscritas: () => leerAppsSuscritas(cambio.token, wabaId),
  }, { appId: process.env.META_APP_ID ?? null });
  // Una conexión nueva que no llega a verificarse NO pisa la que el estudio ya tiene funcionando.
  if (!verificacion.conectado) {
    // Si no se puede saber si hay una, tampoco se guarda.
    const lectura = await getSupabaseAdmin()?.from('integraciones').select('activo')
      .eq('studio_id', sesion.studioId).eq('tipo', 'WHATSAPP').maybeSingle();
    if (!lectura || lectura.error || lectura.data?.activo) {
      return NextResponse.json({ ok: false, error: 'No hemos cambiado tu conexión actual: Meta no ha confirmado la nueva. Vuelve a intentarlo.' }, { status: 409 });
    }
  }
  const guardado = await dbGuardarConexionWhatsappEmbeddedSignup(sesion.studioId, {
    token: cambio.token,
    phoneNumberId,
    wabaId,
    businessId: body?.businessId?.trim() || null,
    displayPhoneNumber: validacion.displayPhoneNumber,
    verifiedName: validacion.verifiedName,
    coexistencia: verificacion.coexistencia,
  });
  if (!guardado.ok) {
    // 409 solo para el conflicto real (número ya conectado a otro estudio);
    // cualquier otro fallo (service role ausente, error de Postgres) es
    // nuestro, no de la propietaria — 500, para que se distinga en cualquier
    // monitorización que branchee por status code.
    return NextResponse.json({ ok: false, error: guardado.error }, { status: guardado.conflict ? 409 : 500 });
  }

  // Registrar el número, para que pueda enviar sin que nadie entre en Meta. Solo si Meta confirma que NO está también en la app
  // WhatsApp Business del móvil (ahí ya está registrado y registrarlo de nuevo se la quitaría).
  let avisoRegistro: string | null = null;
  if (verificacion.conectado && verificacion.coexistencia === 'no' && body?.coexistencia !== true
    // Se reserva ANTES de llamar a Meta, que limita los registros: de dos altas a la vez, solo una lo hace.
    && await dbActualizarConfigWhatsapp(sesion.studioId, cambio.token,
      (actual) => (actual.registrado === phoneNumberId ? null : { registrado: phoneNumberId }))) {
    // El PIN de dos pasos se deriva (no hay que guardarlo): al reconectar el mismo número sale el mismo.
    const huella = createHmac('sha256', process.env.META_APP_SECRET ?? '').update(`pin:${phoneNumberId}`).digest();
    const pin = String(huella.readUInt32BE(0) % 1_000_000).padStart(6, '0');
    const registro = await registrarNumeroWhatsApp(cambio.token, phoneNumberId, pin);
    if (!registro.ok) {
      await dbActualizarConfigWhatsapp(sesion.studioId, null, (actual) => (actual.registrado === phoneNumberId ? { registrado: '' } : null));
      avisoRegistro = 'WhatsApp está conectado, pero Meta no ha dejado activar el número para enviar. Si ya tenía un PIN de verificación en dos pasos, quítalo en WhatsApp Manager y vuelve a conectar.';
      Sentry.captureMessage('[whatsapp embedded-signup] no se pudo registrar el número', {
        level: 'warning', extra: { studioId: sesion.studioId, wabaId, error: registro.error },
      });
    }
  }
  if (verificacion.conectado && verificacion.coexistencia === 'desconocida' && body?.coexistencia !== true) {
    avisoRegistro = 'WhatsApp está guardado, pero Meta no ha dicho si el número puede enviar ya. Pulsa «Probar conexión» o vuelve a conectar.';
  }
  // Las plantillas se crean solas en su cuenta. Si falla, se reintenta al abrir WhatsApp en Configuración.
  if (verificacion.conectado) await sincronizarPlantillas(sesion.studioId);

  const aviso = verificacion.aviso ?? avisoRegistro;
  const admin = getSupabaseAdmin();
  if (admin) {
    await registrarSaludIntegracion(admin, sesion.studioId, 'WHATSAPP', verificacion.conectado && !avisoRegistro
      ? { ok: true }
      : { ok: false, error: aviso ?? 'Conexión sin verificar' });
  }

  return NextResponse.json({
    ok: true,
    connected: verificacion.conectado && !avisoRegistro,
    aviso,
    coexistencia: verificacion.coexistencia,
    displayPhoneNumber: validacion.displayPhoneNumber,
    verifiedName: validacion.verifiedName,
  });
}
