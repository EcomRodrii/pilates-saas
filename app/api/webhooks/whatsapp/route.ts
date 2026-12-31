// Webhook entrante de Meta WhatsApp Business Platform (Fase E, ver
// WHATSAPP_AUDIT.md / META_SETUP.md §6). No es un inbox: procesa
// actualizaciones de ESTADO de los mensajes salientes que ya manda el cron de
// recordatorios (sent/delivered/read/failed → lib/integraciones/salud.ts,
// mismo indicador que ya pinta la tarjeta de Integraciones). Los mensajes
// ENTRANTES se reconocen (200, para que Meta no reintente) y, SOLO en los
// estudios que encendieron «reservar y cancelar por WhatsApp» (config
// `chatReservas`), los atiende lib/whatsapp-chat. No es un inbox: no se guarda
// ninguna conversación, y lo que no es un texto o un botón se ignora.
//
// Configurar en el App Dashboard de Meta → WhatsApp → Configuración →
// Webhooks: https://<dominio>/api/webhooks/whatsapp
import { after, NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { firmaMetaValida } from '@/lib/meta-firma';
import { reclamarWebhookEvent, reclamarWebhookEventSeguro, marcarWebhookProcesado, claveWebhook } from '@/lib/webhook-idempotencia';
import { registrarSaludIntegracion } from '@/lib/integraciones/registrar-salud';
import { acumuladorSalud } from '@/lib/integraciones/salud';
import * as Sentry from '@sentry/nextjs';
import { dbGetIntegracionConfig } from '@/lib/db/supabase-data-admin';
import { whatsappDelEstudio } from '@/lib/whatsapp-estudio';
import { atenderMensajeWhatsApp } from '@/lib/whatsapp-chat/servidor';
import type { MensajeEntrante } from '@/lib/whatsapp-chat/dialogo';
import { hashDestino } from '@/lib/whatsapp-chat/enlaces';
import { contactoDeMensaje, esBaja, refsDeBusqueda, type ContactoWebhook, refsAnuladasPorAviso, type MensajeSistema } from '@/lib/whatsapp-chat/contacto';
import { reservasWhatsappAutorizadas } from '@/lib/whatsapp-chat/interruptor';
import { anularPorAvisoDeMeta, avisarCupoAgotado, menuDisponible, retirarPorBaja } from '@/lib/whatsapp-chat/reservas-servidor';
import { pausarPorEcos, puedeContestar } from '@/lib/whatsapp-chat/pausa-servidor';
import type { EcoMensaje } from '@/lib/whatsapp-chat/pausa';
import { anotarEntregado } from '@/lib/whatsapp-chat/contador-servidor';
import { leerAvisoDeCuenta } from '@/lib/whatsapp-coexistencia';
import { desconectarPorAviso } from '@/lib/whatsapp-coexistencia-servidor';

interface CambioWhatsapp {
  field?: string;
  value?: {
    metadata?: { phone_number_id?: string };
    statuses?: { id?: string; status?: string; timestamp?: string; recipient_id?: string; pricing?: { category?: string; type?: string } }[];
    messages?: MensajeEntrante[];
    message_echoes?: EcoMensaje[];
    event?: string;
    waba_info?: { waba_id?: string };
    disconnection_info?: { reason?: string };
    contacts?: ContactoWebhook[];
  };
}

// Verificación inicial: Meta hace un GET con estos tres parámetros al dar de
// alta la URL en el dashboard, y espera EXACTAMENTE el valor de
// `hub.challenge` de vuelta si el token coincide.
export async function GET(req: NextRequest) {
  const modo = req.nextUrl.searchParams.get('hub.mode');
  const token = req.nextUrl.searchParams.get('hub.verify_token');
  const challenge = req.nextUrl.searchParams.get('hub.challenge');
  const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN;

  if (modo === 'subscribe' && verifyToken && token === verifyToken && challenge) {
    return new NextResponse(challenge, { status: 200 });
  }
  return NextResponse.json({ error: 'Verificación de webhook fallida' }, { status: 403 });
}

export async function POST(req: NextRequest) {
  const appSecret = process.env.META_APP_SECRET;
  // Sin App Secret no hay forma de validar la firma — nunca aceptar un
  // webhook sin verificar (fail-closed, mismo criterio que
  // app/api/webhooks/twilio-inbound). 503 y no 403: es un fallo de
  // configuración nuestro que se arregla desplegando, y Meta reintenta en
  // 5xx — interesa que lo vuelva a intentar cuando esté puesto.
  if (!appSecret) {
    Sentry.captureMessage('[whatsapp webhook] META_APP_SECRET no configurado', { level: 'warning' });
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  // La firma se calcula sobre el CUERPO CRUDO — hay que leerlo como texto
  // antes de parsear JSON, o el hash no coincide nunca.
  const raw = await req.text();
  const firma = req.headers.get('x-hub-signature-256');
  if (!firmaMetaValida(appSecret, raw, firma)) {
    Sentry.captureMessage('[whatsapp webhook] firma no válida', { level: 'warning', extra: { traeFirma: !!firma } });
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const payload = JSON.parse(raw) as { object?: string; entry?: { id?: string; time?: number; changes?: CambioWhatsapp[] }[] };
  // Meta manda notificaciones de otros productos (Instagram, Messenger...) al
  // mismo endpoint si la app está suscrita a varios — lo que no es de
  // WhatsApp se reconoce sin procesar.
  if (payload.object !== 'whatsapp_business_account') {
    return NextResponse.json({ ok: true });
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    Sentry.captureMessage('[whatsapp webhook] service role no configurada', { level: 'warning' });
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  // Un acierto GANA a los fallos de la MISMA tanda, por estudio — mismo
  // criterio que ya usa el barrido de recordatorios (acumuladorSalud, ver
  // lib/notificaciones/recordatorio-clase.ts::barrerRecordatoriosClase). Sin
  // esto, un solo número mal escrito entre 20 recordatorios pintaría el
  // estudio ENTERO como "Con problemas" aunque el token/WABA estén sanos:
  // se acumula por studio_id y se escribe UNA vez al final, no por status.
  const saludPorStudio = new Map<string, ReturnType<typeof acumuladorSalud>>();
  const acumuladorDe = (studioId: string) => {
    let acc = saludPorStudio.get(studioId);
    if (!acc) { acc = acumuladorSalud(); saludPorStudio.set(studioId, acc); }
    return acc;
  };

  for (const entry of payload.entry ?? []) {
    for (const cambio of entry.changes ?? []) {
      // Contactos e historial de la coexistencia: se reconocen y se tiran. No se leen, no se guardan y no se registran.
      if (cambio.field === 'history' || cambio.field === 'smb_app_state_sync') continue;
      const value = cambio.value ?? {};
      // Desconexión desde el móvil: no trae número, va antes de buscarlo. Si no se puede aplicar, Meta lo repite.
      if (cambio.field === 'account_update') {
        const aviso = leerAvisoDeCuenta(entry, value);
        if (aviso && !(await desconectarPorAviso(admin, aviso))) return NextResponse.json({ ok: false }, { status: 503 });
        // Incompleto o de otro tipo: no se aplica, pero queda rastro (solo el nombre del evento, sin datos de nadie).
        if (!aviso) {
          const evento = typeof value.event === 'string' && /^[A-Z_]{1,60}$/.test(value.event) ? value.event : 'DESCONOCIDO';
          Sentry.captureMessage('[whatsapp webhook] aviso de cuenta sin aplicar', { level: 'info', extra: { evento } });
        }
        continue;
      }
      const phoneNumberId = value.metadata?.phone_number_id;
      // Sin phone_number_id no hay forma segura de resolver a qué estudio
      // pertenece este evento — se descarta en vez de adivinar.
      if (!phoneNumberId) continue;

      // `studio_id` SIEMPRE resuelto contra la columna phone_number_id (Fase
      // D), nunca contra nada que traiga el payload aparte de este ID —
      // mismo principio de no confiar en datos externos sin cruzar contra lo
      // que Tentare ya tiene guardado. `activo` filtrado aquí: una fila
      // desconectada (Desconectar no borra phone_number_id, solo apaga
      // `activo`) no debe resucitar en la UI ni bloquear una reconexión.
      const { data: fila, error: errorFila } = await admin
        .from('integraciones')
        .select('studio_id')
        .eq('tipo', 'WHATSAPP')
        .eq('phone_number_id', phoneNumberId)
        .eq('activo', true)
        .maybeSingle();
      // Sin poder leer no se sabe de quién es: se pide el reintento en vez de dar el aviso por atendido.
      if (errorFila) return NextResponse.json({ ok: false }, { status: 503 });
      // Número que no reconocemos (desconectado, o de otra plataforma que
      // comparte el mismo App): se ignora, no es un error.
      if (!fila) continue;
      const studioId = fila.studio_id as string;

      // El estudio contestó desde su móvil: el bot calla en ese chat. Antes de contestar el 200 y sin reclamar el evento:
      // si falla, Meta lo repite, y repetirlo no cambia nada.
      if (cambio.field === 'smb_message_echoes' && value.message_echoes?.length
        && reservasWhatsappAutorizadas(process.env.WHATSAPP_RESERVAS_ACTIVO, studioId)) {
        await pausarPorEcos(admin, studioId, value.message_echoes);
      }

      // Desconectado desde el móvil: un estado rezagado no puede volver a pintar «Funciona».
      // Si no se puede leer, tampoco se anota: mejor sin dato que «Funciona» sin saberlo.
      const conexion = value.statuses?.length ? await dbGetIntegracionConfig(studioId, 'WHATSAPP') : null;
      const desconectado = !!value.statuses?.length && (!conexion || !!conexion.config.desconectadoMeta);

      for (const status of value.statuses ?? []) {
        if (!status.id || !status.status) continue;
        // El cupo del mes, antes de reclamar el estado: la fila es única por mensaje, así que repetir no suma.
        if (reservasWhatsappAutorizadas(process.env.WHATSAPP_RESERVAS_ACTIVO, studioId)) {
          try {
            await anotarEntregado(admin, studioId, phoneNumberId, status);
          } catch (e) {
            Sentry.captureMessage('[whatsapp webhook] no se pudo anotar un mensaje entregado', {
              level: 'error', extra: { error: e instanceof Error ? e.message : String(e) },
            });
            // Sin anotarlo, el tope del mes se quedaría corto: que Meta lo repita (anotar dos veces no suma).
            return NextResponse.json({ ok: false }, { status: 503 });
          }
        }
        // Idempotencia compartida con el resto del repo (0032/M10): un mismo
        // wamid pasa por varios estados (sent→delivered→read), así que la
        // clave incluye el estado, no solo el id del mensaje.
        const clave = claveWebhook('whatsapp', `${status.id}:${status.status}`);
        const reclamado = await reclamarWebhookEvent(admin, clave, `whatsapp_status_${status.status}`);
        if (!reclamado) continue;

        // Conciliación de campañas (migración 20261220192943): si un envío quedó INCIERTO (timeout, proceso caído tras
        // reservar) y Meta confirma ahora que lo entregó, se anota como ENVIADO sin reenviar; con 0 o varias
        // coincidencias no se toca nada. Mejor esfuerzo: un fallo aquí no puede romper el 200 que espera Meta.
        if (status.recipient_id) {
          try {
            const ts = Number(status.timestamp);
            const { error } = await admin.rpc('conciliar_envio_campana_whatsapp', {
              p_studio_id: studioId,
              p_destino: status.recipient_id,
              p_wamid: status.id,
              p_estado: status.status,
              p_ts: new Date((Number.isFinite(ts) && ts > 0 ? ts : Date.now() / 1000) * 1000).toISOString(),
            });
            if (error) throw new Error(error.message);
          } catch (e) {
            Sentry.captureMessage('[whatsapp webhook] no se pudo conciliar el envío de una campaña', {
              level: 'warning', extra: { error: e instanceof Error ? e.message : String(e) },
            });
          }
        }

        // Conciliación de los mensajes del chat de reservas: un envío INCIERTO a ese destino pasa a ENVIADO (sin reenviar) si es la
        // única coincidencia. Mejor esfuerzo, igual que arriba. Solo en los estudios autorizados: en los demás ese chat no ha enviado
        // nada que conciliar. Con el estudio autorizado, un fallo SÍ avisa (también si falta la función en la base de datos).
        if (reservasWhatsappAutorizadas(process.env.WHATSAPP_RESERVAS_ACTIVO, studioId)
          && status.recipient_id && ['sent', 'delivered', 'read'].includes(status.status)) {
          try {
            const { error } = await admin.rpc('conciliar_salida_whatsapp', {
              p_studio_id: studioId, p_destino_hash: hashDestino(status.recipient_id), p_wamid: status.id, p_estado: status.status,
            });
            if (error) throw new Error(error.message);
          } catch (e) {
            Sentry.captureMessage('[whatsapp webhook] no se pudo conciliar un envío del chat', {
              level: 'warning', extra: { error: e instanceof Error ? e.message : String(e) },
            });
          }
        }

        // `failed` es la única señal que de verdad importa para la salud: es
        // exactamente el caso que la tarjeta de Integraciones existe para
        // enseñar (token revocado, plantilla rechazada, número inválido) sin
        // esperar al próximo recordatorio fallido del cron. Se acumula, no
        // se escribe aquí — un `failed` de UN destinatario no puede pintar
        // el estudio entero en rojo si otros del mismo lote sí entregaron.
        if (!desconectado) acumuladorDe(studioId).anota(
          status.status === 'failed'
            ? { ok: false, error: `Meta marcó un mensaje como no entregado (${status.id})` }
            : { ok: true },
        );
        await marcarWebhookProcesado(admin, clave);
      }

      // Cambio de número o de usuario (aviso de sistema de Meta) y bajas que pide la propia persona: la confirmación anterior
      // deja de valer. Antes de contestar el 200 y sin reclamar el evento (borrar dos veces no hace nada); si falla, se pide el
      // reintento. La baja se aplica TAMBIÉN con el interruptor apagado o el chat en pausa: si no, el vínculo revivía al encender.
      try {
        if (reservasWhatsappAutorizadas(process.env.WHATSAPP_RESERVAS_ACTIVO, studioId)) {
          await anularPorAvisoDeMeta(admin, studioId, (value.messages ?? []).flatMap((m) => refsAnuladasPorAviso(m as MensajeSistema)));
        }
        for (const m of value.messages ?? []) {
          const contacto = m.type === 'text' && esBaja(m.text?.body) ? contactoDeMensaje(m, value.contacts) : null;
          if (contacto) await retirarPorBaja(admin, studioId, contacto);
        }
      } catch (e) {
        Sentry.captureException(e, { tags: { area: 'whatsapp', paso: 'aviso-cambio' } });
        return NextResponse.json({ ok: false }, { status: 503 });
      }

      // Mensajes entrantes: solo si el estudio encendió el chat de reservas. Cada mensaje se reclama por su id (Meta
      // repite entregas) y se atiende DESPUÉS de contestar, porque Meta espera el 200 en pocos segundos y reservar o
      // cancelar habla con la base de datos y con la API de WhatsApp.
      const mensajes = (value.messages ?? []).filter((m) => m.id && (m.type === 'text' || m.type === 'interactive'));
      if (mensajes.length > 0) {
        const cfg = await dbGetIntegracionConfig(studioId, 'WHATSAPP');
        // La fila se acaba de encontrar: `null` aquí es que no se ha podido leer.
        if (!cfg) return NextResponse.json({ ok: false }, { status: 503 });
        const wa = whatsappDelEstudio(cfg);
        // Con el móvil en uso y sin el menú (que respeta lo que contesta el estudio), el bot no habla encima.
        // Sin poder leer el plan, 503 antes de reclamar nada: Meta repite la entrega.
        const hayMenu = !!wa && await menuDisponible(admin, wa, studioId).catch((e: unknown) => {
          Sentry.captureException(e, { tags: { area: 'whatsapp', paso: 'plan' } });
          return null;
        });
        if (hayMenu === null) return NextResponse.json({ ok: false }, { status: 503 });
        if (wa?.chatReservas && (!wa.enElMovil || hayMenu)) {
          const baseUrl = req.nextUrl.origin;
          for (const mensaje of mensajes) {
            const clave = claveWebhook('whatsapp', `msg:${mensaje.id}`);
            const reclamado = await reclamarWebhookEventSeguro(admin, clave, 'whatsapp_mensaje');
            if (reclamado === null) return NextResponse.json({ ok: false }, { status: 503 });
            if (!reclamado) continue;
            // Quién escribe, por teléfono o por BSUID (Meta puede mandar solo el BSUID). Sin ninguno de los dos no hay a quién contestar.
            const contacto = contactoDeMensaje(mensaje, value.contacts);
            const conMenu = hayMenu && contacto
              ? { contacto } : undefined;
            after(async () => {
              // Vale para los dos chats (con menú y el anterior). Con el interruptor apagado no toca las tablas nuevas.
              if (contacto && reservasWhatsappAutorizadas(process.env.WHATSAPP_RESERVAS_ACTIVO, studioId)
                && !(await puedeContestar(admin, studioId, refsDeBusqueda(contacto), phoneNumberId, wa.topeServicio,
                  mensaje.type === 'text' && esBaja(mensaje.text?.body) ? undefined : () => avisarCupoAgotado(admin, studioId, { token: wa.token, phoneId: wa.phoneId }, contacto.destino, baseUrl)))) {
                await marcarWebhookProcesado(admin, clave);
                return;
              }
              await atenderMensajeWhatsApp(admin, {
                studioId, creds: { token: wa.token, phoneId: wa.phoneId }, mensaje, baseUrl, saludoNuevas: wa.saludoNuevas,
                nombrePerfil: value.contacts?.find((x) => x.wa_id === mensaje.from)?.profile?.name ?? null,
                reservasMenu: conMenu,
              });
              await marcarWebhookProcesado(admin, clave);
            });
          }
        }
      }
    }
  }

  // Una escritura de salud por estudio implicado en esta tanda, no una por
  // status — mismo principio que `registrarSaludIntegracion` ya documenta
  // para el cron: acumular durante el bucle y guardar el resultado final.
  for (const [studioId, acc] of saludPorStudio) {
    const resultado = acc.resultado();
    if (resultado) await registrarSaludIntegracion(admin, studioId, 'WHATSAPP', resultado);
  }

  return NextResponse.json({ ok: true });
}
