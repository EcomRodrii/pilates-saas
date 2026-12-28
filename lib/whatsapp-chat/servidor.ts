import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { enviarWhatsAppBotones, enviarWhatsAppEnlace, enviarWhatsAppTexto, type WhatsAppCredenciales } from '../whatsapp.ts';
import { telefonoE164 } from '../decision/mensajes-socia.ts';
import { rutaApp, rutaPaginaReservas, urlAbsoluta } from '../enlaces-estudio.ts';
import { tarifasPublicas } from '../descubrir/ficha-google.ts';
import { conVentaCerrada } from '../planes/venta-cerrada.ts';
import { estudiosEnPausa } from '../publico/estudio-en-pausa.ts';
import { emitirConsultaContacto } from '../notifications/emit.ts';
import { uid } from '../utils.ts';
import { createHash } from 'node:crypto';
import { aplicarRateLimit, claveOpaca, secretoRateLimit } from '../rate-limit-core.ts';
import { bloqueoPorSuspension } from '../billing/billing-guard.ts';
import {
  interpretarMensaje, textos, type ClaseResumen, type MensajeEntrante,
  interpretarNueva, textosNueva, botonesBienvenida, anadirAConsulta, ORIGEN_CHAT, MENSAJE_CONSULTA, MARCA_SIN_VERIFICAR,
} from './dialogo.ts';

// El chat de botones de WhatsApp (ver `dialogo.ts` para el diseño sin estado).
//
// SEGURIDAD: el teléfono no identifica a nadie. Aquí no se lee ninguna ficha ni se enseñan, reservan o cancelan clases: para
// eso se manda a la app del estudio, donde se entra con la cuenta. Lo demás es lo que ya es público y las consultas.
// El webhook ya verificó la firma de Meta y resolvió el ESTUDIO por el `phone_number_id` guardado (nunca por el payload).

const HORIZONTE_RESERVAR_DIAS = 7;

type Contexto = {
  admin: SupabaseClient; studioId: string; creds: WhatsAppCredenciales; de: string;
  estudio: string; urlApp: string | null;
};

/** Las clases (sesiones) con su nombre de tipo, en el orden pedido. */
async function resumenesDeSesiones(admin: SupabaseClient, studioId: string, sesionIds: string[]): Promise<Map<string, ClaseResumen>> {
  const mapa = new Map<string, ClaseResumen>();
  if (sesionIds.length === 0) return mapa;
  const { data: ses } = await admin.from('sesiones')
    .select('id, inicio, cancelada, tipo_clase_id').eq('studio_id', studioId).in('id', sesionIds);
  const tipoIds = [...new Set((ses ?? []).map((s) => s.tipo_clase_id as string | null).filter((t): t is string => !!t))];
  const nombres = new Map<string, string>();
  if (tipoIds.length) {
    const { data: tipos } = await admin.from('tipos_clase').select('id, nombre').eq('studio_id', studioId).in('id', tipoIds);
    for (const t of tipos ?? []) nombres.set(t.id as string, t.nombre as string);
  }
  for (const s of ses ?? []) {
    if (s.cancelada) continue;
    mapa.set(s.id as string, {
      sesionId: s.id as string, inicioISO: s.inicio as string,
      nombre: (s.tipo_clase_id ? nombres.get(s.tipo_clase_id as string) : null) ?? 'Clase',
    });
  }
  return mapa;
}

// ── Lo público y las consultas ──────────────────────────────────────────────

interface Consulta { id: string; mensaje: string; origen: string | null }

/**
 * La última consulta que este número abrió por el chat en las últimas 24 h y que el estudio aún no ha atendido; con `nombre`,
 * solo la de ese nombre de perfil. Para un número sin verificar solo decide QUÉ se le contesta: nunca se escribe en ella.
 */
async function consultaAbierta(c: Contexto, telefono: string, nombre?: string, soloVerificadas = false): Promise<Consulta | null> {
  let q = c.admin.from('consultas_contacto')
    .select('id, mensaje, origen').eq('studio_id', c.studioId).eq('canal', 'WHATSAPP').eq('telefono', telefono);
  if (nombre !== undefined) q = q.eq('nombre', nombre);
  if (soloVerificadas) q = q.not('mensaje', 'like', `${MARCA_SIN_VERIFICAR}%`);
  const { data, error } = await q
    .eq('estado', 'nueva').like('origen', 'chat-%').gt('creada_en', new Date(Date.now() - 86_400_000).toISOString())
    .order('creada_en', { ascending: false }).limit(1);
  if (error) throw new Error(`whatsapp: consulta abierta: ${error.message}`);
  return (data?.[0] as Consulta | undefined) ?? null;
}

async function insertarConsulta(c: Contexto, id: string, telefono: string, nombre: string, origen: string, mensaje: string): Promise<void> {
  // La tabla exige saber quién registra lo que no viene del formulario web (`procedencia`): lo registra el chat de la
  // propietaria, así que va a su nombre.
  const { data: st } = await c.admin.from('studios').select('owner_auth_user_id').eq('id', c.studioId).maybeSingle();
  const { error } = await c.admin.from('consultas_contacto').insert({
    id, studio_id: c.studioId, nombre, email: null, telefono, mensaje, origen, canal: 'WHATSAPP',
    registrada_por: st?.owner_auth_user_id as string, estado: 'nueva',
  });
  // 23505: este mismo mensaje ya se había anotado (el id sale del evento).
  if (error && error.code !== '23505') throw new Error(`whatsapp: apuntar consulta: ${error.message}`);
}

/**
 * Remitente sin verificar: cada mensaje es SU consulta, marcada. Nada se junta por teléfono ni por nombre, que no identifican
 * a nadie. El id sale del mensaje de Meta, así que repetir el evento no la duplica.
 */
async function apuntarSinVerificar(
  c: Contexto, evento: string | null | undefined, telefono: string, nombre: string, origen: string, mensaje: string,
): Promise<string> {
  const id = evento ? `wa-${createHash('sha256').update(`${c.studioId}|${evento}`).digest('hex').slice(0, 32)}` : uid();
  await insertarConsulta(c, id, telefono, nombre, origen, `${MARCA_SIN_VERIFICAR}\n${mensaje}`.slice(0, 2000));
  return id;
}

/**
 * Un solo aviso al estudio por remitente cada 24 h desde el primero; lo demás queda en la bandeja. La ventana la lleva el
 * contador atómico de `rate_limits`, así que dos mensajes a la vez no avisan dos veces. Si el contador falla, se avisa; si el
 * aviso no llega a crearse, se suelta la ventana para que lo intente el mensaje siguiente.
 */
async function avisarPrimera(c: Contexto, remitente: string, consultaId: string): Promise<void> {
  const clave = `wa-aviso:${c.studioId}:${remitente}`;
  const secreto = secretoRateLimit(process.env);
  const ventana = await aplicarRateLimit(
    async (p_key, p_max, p_window_seconds) => await c.admin.rpc('rate_limit_hit', { p_key, p_max, p_window_seconds }),
    secreto, clave, { max: 1, windowSeconds: 86_400 },
  );
  if (!ventana.allowed) return;
  if (await emitirConsultaContacto({ studioId: c.studioId, consultaId }) || !secreto) return;
  await c.admin.from('rate_limits').delete().eq('bucket_key', await claveOpaca(clave, secreto));
}

/** Persona VERIFICADA: una consulta abierta por número y nombre, no una por botón pulsado. */
async function apuntarConsulta(c: Contexto, telefono: string, nombre: string, origen: string, mensaje: string): Promise<string | null> {
  const abierta = await consultaAbierta(c, telefono, nombre, true);
  if (abierta) {
    if (abierta.origen === origen) return null;
    const { error } = await c.admin.from('consultas_contacto')
      .update({ origen, mensaje: anadirAConsulta(abierta.mensaje, mensaje) }).eq('studio_id', c.studioId).eq('id', abierta.id);
    if (error) throw new Error(`whatsapp: actualizar consulta: ${error.message}`);
    return abierta.id;
  }
  const id = uid();
  await insertarConsulta(c, id, telefono, nombre, origen, mensaje);
  return id;
}

/** Lo que se le enseña a quien quiere probar: lo mismo que ya es público en su página. Con la página cerrada, nada. */
async function escaparate(c: Contexto, slug: string | null, baseUrl: string) {
  const nada = { clases: [] as ClaseResumen[], tarifas: [], enlace: null };
  const { data: st, error } = await c.admin.from('studios')
    .select('pagina_publica_oculta, pagina_publica_clave_hash, bonos_combinados_venta_abierta').eq('id', c.studioId).maybeSingle();
  if (error || !st || st.pagina_publica_oculta || st.pagina_publica_clave_hash) return nada;
  if (await bloqueoPorSuspension(c.studioId)) return nada;
  if ((await estudiosEnPausa(c.admin, c.studioId)).has(c.studioId)) return nada;
  const desde = new Date().toISOString();
  const hasta = new Date(Date.now() + HORIZONTE_RESERVAR_DIAS * 86_400_000).toISOString();
  const [ses, planes] = await Promise.all([
    c.admin.from('sesiones').select('id').eq('studio_id', c.studioId).eq('cancelada', false)
      .gt('inicio', desde).lt('inicio', hasta).order('inicio', { ascending: true }).limit(5),
    c.admin.from('planes_tarifa').select('nombre, precio, tipo, sesiones, activo, es_prueba, archivado_en, reparto_sesiones').eq('studio_id', c.studioId),
  ]);
  const idsSesion = (ses.data ?? []).map((s) => s.id as string);
  const resumenes = await resumenesDeSesiones(c.admin, c.studioId, idsSesion);
  return {
    clases: idsSesion.map((id) => resumenes.get(id)).filter((x): x is ClaseResumen => !!x),
    tarifas: tarifasPublicas(conVentaCerrada(planes.data ?? [], st.bonos_combinados_venta_abierta).filter((p) => !p.archivado_en).map((p) => ({
      nombre: p.nombre as string, precio: Number(p.precio), tipo: p.tipo as string,
      sesiones: p.sesiones as number | null, activo: p.activo === true, esPrueba: p.es_prueba === true,
    }))).slice(0, 5),
    enlace: slug ? urlAbsoluta(baseUrl, rutaPaginaReservas(slug)) : null,
  };
}

async function atenderNueva(c: Contexto, p: {
  mensaje: MensajeEntrante; slug: string | null; baseUrl: string; nombrePerfil: string | null; saludo: string | null;
}) {
  const telefono = telefonoE164(c.de) ?? c.de.slice(0, 30);
  const nombre = p.nombrePerfil?.trim().slice(0, 120) || 'Contacto de WhatsApp';
  const bienvenida = () => enviarWhatsAppBotones(c.creds, c.de, textosNueva.bienvenida(c.estudio, p.saludo), botonesBienvenida);
  const pide = interpretarNueva(p.mensaje);
  // El chat de botones no verifica a nadie: cada consulta va aparte.
  const anotar = (origen: string, mensaje: string) => apuntarSinVerificar(c, p.mensaje.id, telefono, nombre, origen, mensaje);
  switch (pide.tipo) {
    case 'menu': await bienvenida(); return;
    case 'probar': {
      await avisarPrimera(c, telefono, await anotar(ORIGEN_CHAT.probar, MENSAJE_CONSULTA.probar));
      await enviarWhatsAppTexto(c.creds, c.de, textosNueva.probar({ estudio: c.estudio, ...await escaparate(c, p.slug, p.baseUrl) }));
      return;
    }
    case 'ya-voy': return; // ya se contestó antes con el enlace a la app
    case 'otra':
      // El aviso al estudio sale cuando escriba la consulta, no ahora.
      await anotar(ORIGEN_CHAT.dudaPendiente, MENSAJE_CONSULTA.dudaPendiente);
      await enviarWhatsAppTexto(c.creds, c.de, textosNueva.pideConsulta);
      return;
    case 'texto': {
      const previa = await consultaAbierta(c, telefono, nombre);
      const habia = previa ?? await consultaAbierta(c, telefono);
      await avisarPrimera(c, telefono, await anotar(ORIGEN_CHAT.duda, anadirAConsulta('Consulta por WhatsApp:', pide.texto)));
      if (!habia) { await bienvenida(); return; }
      // Ya está hablando con el estudio: lo que escriba después se guarda sin contestarle otra vez.
      if (previa && previa.origen !== ORIGEN_CHAT.dudaPendiente) return;
      await enviarWhatsAppTexto(c.creds, c.de, textosNueva.consultaRecibida(c.estudio));
      return;
    }
  }
}

/**
 * «Hablar con el estudio». Verificada: una consulta abierta por persona (no una por pulsación). Sin verificar: una por
 * mensaje y un aviso por remitente cada 24 h.
 */
export async function avisarHablarConEstudio(
  admin: SupabaseClient,
  p: { studioId: string; telefono: string | null; contactoRef: string; nombre: string; verificada?: boolean; evento?: string | null },
): Promise<void> {
  const c = { admin, studioId: p.studioId } as Contexto;
  // Con teléfono se usa tal cual (como las demás consultas del chat); sin él (solo BSUID), la propia referencia.
  const telefono = p.telefono ?? p.contactoRef.slice(0, 30);
  const nombre = p.nombre.slice(0, 120);
  if (p.verificada) {
    const id = await apuntarConsulta(c, telefono, nombre, ORIGEN_CHAT.humano, MENSAJE_CONSULTA.humano);
    if (id) await emitirConsultaContacto({ studioId: p.studioId, consultaId: id });
    return;
  }
  const id = await apuntarSinVerificar(c, p.evento, telefono, nombre, ORIGEN_CHAT.humano, MENSAJE_CONSULTA.humano);
  await avisarPrimera(c, p.telefono ?? p.contactoRef, id);
}

/**
 * Atiende UN mensaje entrante. Nunca lanza: lo que falle se anota y se le dice a la alumna que no ha podido (un webhook que
 * da 500 hace que Meta reintente el mensaje, y reintentar una reserva a medias es lo que no queremos).
 */
export async function atenderMensajeWhatsApp(admin: SupabaseClient, p: {
  studioId: string; creds: WhatsAppCredenciales; mensaje: MensajeEntrante; baseUrl: string;
  nombrePerfil?: string | null; saludoNuevas?: string | null;
  /** Reservas con menú (apagadas de serie): trae quién escribe, ya normalizado, y la configuración del estudio. */
  reservasMenu?: { contacto: import('./contacto.ts').Contacto };
}): Promise<void> {
  if (p.reservasMenu) {
    const { atenderReservasWhatsApp } = await import('./reservas-servidor.ts');
    const { contacto } = p.reservasMenu;
    await atenderReservasWhatsApp(admin, {
      studioId: p.studioId, creds: p.creds, mensaje: p.mensaje, contacto, baseUrl: p.baseUrl,
      avisarConsulta: ({ contacto: c, nombre, verificada }) => avisarHablarConEstudio(admin, {
        studioId: p.studioId, telefono: c.telefono, contactoRef: c.ref, nombre, verificada, evento: p.mensaje.id,
      }),
    });
    return;
  }
  const de = p.mensaje.from;
  if (!de) return;
  try {
    const { data: st } = await admin.from('studios').select('nombre, slug').eq('id', p.studioId).maybeSingle();
    const slug = (st?.slug as string | null | undefined) ?? null;
    const c: Contexto = {
      admin, studioId: p.studioId, creds: p.creds, de,
      estudio: (st?.nombre as string | undefined) ?? 'tu estudio',
      urlApp: slug ? urlAbsoluta(p.baseUrl, rutaApp(slug)) : null,
    };
    // «Cancelar», «reservar», un botón de antes o «Ya voy a clase»: a la app. Si lo ha ESCRITO, además sigue lo de siempre:
    // puede ser alguien que quiere probar (bienvenida) o que está escribiendo una consulta (se guarda en ella).
    const boton = p.mensaje.type === 'interactive';
    if (interpretarMensaje(p.mensaje).tipo !== 'menu' || interpretarNueva(p.mensaje).tipo === 'ya-voy') {
      if (c.urlApp) await enviarWhatsAppEnlace(c.creds, de, textos.enTuApp(c.estudio), 'Entrar en mi app', c.urlApp);
      else await enviarWhatsAppTexto(c.creds, de, textos.sinApp(c.estudio));
      if (boton) return;
    }
    return await atenderNueva(c, {
      mensaje: p.mensaje, slug, baseUrl: p.baseUrl, nombrePerfil: p.nombrePerfil ?? null, saludo: p.saludoNuevas ?? null,
    });
  } catch (e) {
    // Nunca el cuerpo ni el número en el log: son datos personales de la alumna.
    Sentry.captureException(e, { tags: { area: 'whatsapp', paso: 'chat' } });
    await enviarWhatsAppTexto(p.creds, de, textos.fallo).catch(() => undefined);
  }
}
