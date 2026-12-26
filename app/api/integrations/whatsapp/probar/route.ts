import { NextRequest, NextResponse } from 'next/server';
import { verificarSesionStaff } from '@/lib/auth-server';
import { dbActualizarConfigWhatsapp, dbGetIntegracionConfig, dbRellenarNumeroWhatsapp } from '@/lib/db/supabase-data-admin';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { registrarSaludIntegracion } from '@/lib/integraciones/registrar-salud';
import { leerEstadoNumero, probarWhatsApp, suscribirWabaAWebhook } from '@/lib/whatsapp';
import { asegurarRegistro } from '@/lib/whatsapp-registro-servidor';
import { diagnosticoDeNumero, esAltaConMeta, estadoCoexistencia } from '@/lib/whatsapp-coexistencia';
import { sincronizarCoexistencia } from '@/lib/whatsapp-coexistencia-servidor';
import { textoPendiente } from '@/lib/whatsapp-registro';
import { suscribirParaChat } from '@/lib/whatsapp-chat/suscripcion';

// Sin decir de quién es la otra conexión.
const AVISO_SIN_SEGUIMIENTO = 'La conexión responde, pero este número ya está en otra conexión de Tentare: no podremos saber si tus mensajes llegan. Escríbenos para resolverlo.';

// Botón "Probar conexión" de WhatsApp Business en Configuración →
// Integraciones: prueba el token + ID de número que ESE ESTUDIO pegó y
// guardó — no hay secreto de plataforma.
export async function POST(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  // Mismo límite que la RLS de `integraciones` (`owner_integraciones_lectura`) y que el
  // resto de endpoints de integraciones: PROPIETARIO. Aquí faltaba, y como se
  // lee la config con el cliente de servicio, la RLS no lo cubría — cualquier
  // miembro del personal podía disparar pruebas contra la cuenta de Meta del
  // estudio.
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede probar las integraciones' }, { status: 403 });
  }

  const intg = await dbGetIntegracionConfig(sesion.studioId, 'WHATSAPP');
  const token = intg?.config.token?.trim();
  const phoneId = intg?.config.phoneId?.trim();
  if (!token || !phoneId) return NextResponse.json({ ok: false, error: 'Falta el token o el ID de número de teléfono' }, { status: 400 });

  let r: { ok: true } | { ok: false; error: string; reconectar?: boolean } = await probarWhatsApp({ token, phoneId });
  // Que Meta conteste por el número no basta: sin confirmarlo como conectado no se dice que funciona.
  if (r.ok && intg?.config.registroPendiente && (await asegurarRegistro(sesion.studioId)) !== 'confirmado') {
    r = { ok: false, error: textoPendiente((await dbGetIntegracionConfig(sesion.studioId, 'WHATSAPP'))?.config ?? intg.config) };
  }
  // En un alta hecha con Meta, contestar por el número no es estar conectado: se mira su estado. Una ya marcada como
  // desconectada o a medio activar tiene su propio texto.
  const config = intg?.config ?? {};
  if (esAltaConMeta(config) && !config.desconectadoMeta && !config.registroPendiente) {
    const diagnostico = diagnosticoDeNumero(config, await leerEstadoNumero(token, phoneId));
    // El «sin permiso» del primer intento también se arregla reconectando: se dice igual.
    if (diagnostico) r = { ok: false, ...diagnostico };
  }
  // Con Meta contestando por el número se recupera el permiso, sin reconectar. Antes de la sincronización de coexistencia,
  // que puede dejar la prueba en fallo por algo que no es el permiso.
  const recuperado = r.ok && !!config.permisoRetirado;
  if (recuperado) await dbActualizarConfigWhatsapp(sesion.studioId, token, { permisoRetirado: '' });
  if (r.ok) {
    await sincronizarCoexistencia(sesion.studioId);
    const pendiente = estadoCoexistencia((await dbGetIntegracionConfig(sesion.studioId, 'WHATSAPP'))?.config ?? {});
    if (pendiente) r = { ok: false, error: pendiente.texto };
  }
  // El botón sirve para saber si funciona: si no deja rastro, la pantalla se
  // olvida en cuanto se recarga. Es además la única forma de sacar a una
  // integración de SIN_PROBAR sin esperar al próximo recordatorio.
  const admin = getSupabaseAdmin();
  if (admin) await registrarSaludIntegracion(admin, sesion.studioId, 'WHATSAPP', r);
  if (!r.ok) return NextResponse.json({ ...r, ...(recuperado ? { permisoRecuperado: true } : {}) }, { status: 400 });
  // I118: Meta acaba de contestar por ese número con este token, así que se puede apuntar sin reconectar.
  const seguimiento = await dbRellenarNumeroWhatsapp(sesion.studioId, config.phoneId);
  // Con el chat de reservas encendido, además hay que suscribir la cuenta: sin eso Meta no entrega los mensajes y nada falla a
  // la vista. El envío (recordatorios) funciona igual, así que un problema aquí es un aviso, no un «no funciona».
  const s = await suscribirParaChat(intg?.config, token, suscribirWabaAWebhook);
  const aviso = [seguimiento === 'en-otra-conexion' ? AVISO_SIN_SEGUIMIENTO : '', s.estado === 'aviso' ? s.aviso : ''].filter(Boolean).join(' ');
  return NextResponse.json({ ...r, ...(recuperado ? { permisoRecuperado: true } : {}), ...(aviso ? { aviso } : {}), chatListo: s.estado === 'suscrita' });
}
