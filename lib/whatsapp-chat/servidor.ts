import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { enviarWhatsAppBotones, enviarWhatsAppLista, enviarWhatsAppTexto, type WhatsAppCredenciales } from '../whatsapp.ts';
import { telefonoE164 } from '../decision/mensajes-socia.ts';
import { rutaApp, rutaPaginaReservas, urlAbsoluta } from '../enlaces-estudio.ts';
import { tarifasPublicas } from '../descubrir/ficha-google.ts';
import { estudiosEnPausa } from '../publico/estudio-en-pausa.ts';
import { emitirConsultaContacto } from '../notifications/emit.ts';
import { uid } from '../utils.ts';
import { cancelarReservaPublica, crearReservaPublica } from '../db/supabase-data-admin.ts';
import { bloqueoPorSuspension } from '../billing/billing-guard.ts';
import { bloqueoPorPreguntasAlta } from '../db/preguntas-alta-admin.ts';
import { bloqueoPorFirmaAcuerdos } from '../db/firma-acuerdos-admin.ts';
import {
  ids, interpretarMensaje, textos, cuandoCorto, type ClaseResumen, type Intencion, type MensajeEntrante,
  interpretarNueva, textosNueva, botonesBienvenida, anadirAConsulta, ORIGEN_CHAT, MENSAJE_CONSULTA,
} from './dialogo.ts';

// Reservar y cancelar por el chat de WhatsApp (ver `dialogo.ts` para el diseño sin estado).
//
// SEGURIDAD — quién escribe:
//  · El webhook ya verificó la firma de Meta y resolvió el ESTUDIO por el `phone_number_id` guardado (nunca por el
//    payload). El remitente (`from`) lo certifica WhatsApp: es el número de quien escribe.
//  · A la alumna se la reconoce por ese número contra `socios.telefono` DEL ESTUDIO, normalizados los dos a E.164. Si el
//    número casa con más de una ficha no se toca nada (una familia que comparte móvil: elegir una sería actuar sobre la
//    reserva de otra persona).
//  · Un `id` de botón NUNCA autoriza: cada acción vuelve a comprobar que la reserva es de ESTA alumna y de ESTE estudio.
//
// DINERO — por dónde pasa lo que escribe: `crearReservaPublica` y `cancelarReservaPublica`, las MISMAS funciones que la app
// de la alumna (`/api/public/reserva`). Nada de reglas paralelas: aforo, bono, ventana de cancelación, penalización y
// avisos son los de siempre. Lo único que se repite aquí son las puertas que esa ruta aplica antes de CREAR (suspensión,
// página oculta, preguntas del alta), porque viven en la ruta y no en la función.

const HORIZONTE_RESERVAR_DIAS = 7;
const MAX_FILAS = 10; // el máximo de una lista de WhatsApp

interface Socia { id: string; nombre: string | null; authUserId: string | null }
type Contexto = {
  admin: SupabaseClient; studioId: string; creds: WhatsAppCredenciales; de: string;
  estudio: string; urlApp: string | null;
};

async function resolverSocia(admin: SupabaseClient, studioId: string, de: string): Promise<Socia | 'ninguna' | 'repetida'> {
  const buscado = telefonoE164(de);
  if (!buscado) return 'ninguna';
  // `telefono` se guarda como lo teclea el estudio («612 34 56 78»): se normaliza en memoria. Una consulta por mensaje de un
  // estudio de cientos de alumnas es barata; si algún día pesa, columna normalizada con índice (decisión aparte).
  const { data } = await admin.from('socios')
    .select('id, nombre, telefono, auth_user_id')
    .eq('studio_id', studioId).is('borrado_en', null).not('telefono', 'is', null).limit(5000);
  const coinciden = (data ?? []).filter((s) => telefonoE164(s.telefono as string) === buscado);
  if (coinciden.length === 0) return 'ninguna';
  if (coinciden.length > 1) return 'repetida';
  const s = coinciden[0];
  return { id: s.id as string, nombre: (s.nombre as string | null) ?? null, authUserId: (s.auth_user_id as string | null) ?? null };
}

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

interface ReservaProxima { reservaId: string; clase: ClaseResumen }

async function proximasReservas(admin: SupabaseClient, studioId: string, socioId: string): Promise<ReservaProxima[]> {
  const { data: res } = await admin.from('reservas')
    .select('id, sesion_id, estado').eq('studio_id', studioId).eq('socio_id', socioId).in('estado', ['CONFIRMADA', 'LISTA_ESPERA']);
  const porSesion = new Map((res ?? []).map((r) => [r.sesion_id as string, r.id as string]));
  const clases = await resumenesDeSesiones(admin, studioId, [...porSesion.keys()]);
  const ahora = Date.now();
  return [...clases.values()]
    .filter((c) => new Date(c.inicioISO).getTime() > ahora)
    .sort((a, b) => a.inicioISO.localeCompare(b.inicioISO))
    .map((clase) => ({ reservaId: porSesion.get(clase.sesionId)!, clase }));
}

async function menu(c: Contexto, socia: Socia) {
  await enviarWhatsAppBotones(c.creds, c.de, textos.saludo(socia.nombre, c.estudio), [
    { id: ids.listarReservables, titulo: 'Reservar una clase' },
    { id: ids.listarCancelables, titulo: 'Cancelar mi clase' },
  ]);
}

async function listarCancelables(c: Contexto, socia: Socia) {
  const proximas = (await proximasReservas(c.admin, c.studioId, socia.id)).slice(0, MAX_FILAS);
  if (proximas.length === 0) {
    await enviarWhatsAppBotones(c.creds, c.de, textos.sinReservas, [
      { id: ids.listarReservables, titulo: 'Reservar una clase' }, { id: ids.menu, titulo: 'Volver al menú' },
    ]);
    return;
  }
  await enviarWhatsAppLista(c.creds, c.de, textos.elegirCancelar, 'Ver mis clases',
    proximas.map((p) => ({ id: ids.cancelarConfirmar(p.reservaId), titulo: p.clase.nombre, descripcion: cuandoCorto(p.clase.inicioISO) })));
}

async function listarReservables(c: Contexto, socia: Socia) {
  const desde = new Date().toISOString();
  const hasta = new Date(Date.now() + HORIZONTE_RESERVAR_DIAS * 86_400_000).toISOString();
  const { data: ses } = await c.admin.from('sesiones')
    .select('id').eq('studio_id', c.studioId).eq('cancelada', false).gt('inicio', desde).lt('inicio', hasta)
    .order('inicio', { ascending: true }).limit(60);
  const yaTiene = new Set((await proximasReservas(c.admin, c.studioId, socia.id)).map((p) => p.clase.sesionId));
  const candidatas = (ses ?? []).map((s) => s.id as string).filter((id) => !yaTiene.has(id));
  const clases = await resumenesDeSesiones(c.admin, c.studioId, candidatas);
  const filas = candidatas.map((id) => clases.get(id)).filter((x): x is ClaseResumen => !!x).slice(0, MAX_FILAS);
  if (filas.length === 0) {
    await enviarWhatsAppBotones(c.creds, c.de, textos.sinClases, [{ id: ids.menu, titulo: 'Volver al menú' }]);
    return;
  }
  await enviarWhatsAppLista(c.creds, c.de, textos.elegirReservar, 'Ver clases',
    filas.map((f) => ({ id: ids.reservar(f.sesionId), titulo: f.nombre, descripcion: cuandoCorto(f.inicioISO) })));
}

/** La reserva TIENE que ser de esta alumna y de este estudio: el id del botón no autoriza nada. */
async function reservaDeLaSocia(c: Contexto, socia: Socia, reservaId: string): Promise<{ estado: string; clase: ClaseResumen | null } | null> {
  const { data } = await c.admin.from('reservas')
    .select('id, sesion_id, estado').eq('id', reservaId).eq('studio_id', c.studioId).eq('socio_id', socia.id).maybeSingle();
  if (!data) return null;
  const clase = (await resumenesDeSesiones(c.admin, c.studioId, [data.sesion_id as string])).get(data.sesion_id as string) ?? null;
  return { estado: data.estado as string, clase };
}

async function cancelarConfirmar(c: Contexto, socia: Socia, reservaId: string) {
  const r = await reservaDeLaSocia(c, socia, reservaId);
  if (!r || !r.clase) { await enviarWhatsAppTexto(c.creds, c.de, textos.sinReservas); return; }
  if (r.estado === 'CANCELADA') { await enviarWhatsAppTexto(c.creds, c.de, textos.yaCancelada); return; }
  await enviarWhatsAppBotones(c.creds, c.de, textos.confirmarCancelacion(r.clase), [
    { id: ids.cancelarEjecutar(reservaId), titulo: 'Sí, cancelar' },
    { id: ids.mantener, titulo: 'No, mantenerla' },
  ]);
}

async function cancelarEjecutar(c: Contexto, socia: Socia, reservaId: string) {
  const r = await reservaDeLaSocia(c, socia, reservaId);
  if (!r || !r.clase) { await enviarWhatsAppTexto(c.creds, c.de, textos.sinReservas); return; }
  // Idempotente: un doble toque (o un botón viejo) no cancela dos veces ni avisa dos veces.
  if (r.estado === 'CANCELADA') { await enviarWhatsAppTexto(c.creds, c.de, textos.yaCancelada); return; }
  const res = await cancelarReservaPublica({ studioId: c.studioId, reservaId, socioId: socia.id, authUserId: socia.authUserId });
  if ('error' in res) { await enviarWhatsAppTexto(c.creds, c.de, res.error); return; }
  await enviarWhatsAppBotones(c.creds, c.de, textos.cancelada(r.clase, { tardia: res.tardia, bonoDevuelto: res.bonoDevuelto }), [
    { id: ids.menu, titulo: 'Volver al menú' },
  ]);
}

/** Las puertas que `/api/public/reserva` aplica antes de CREAR y que no viven en `crearReservaPublica`. */
async function puedeReservarPorAqui(c: Contexto, socia: Socia, sesionId: string): Promise<boolean> {
  if (await bloqueoPorSuspension(c.studioId)) return false;
  const { data: st } = await c.admin.from('studios').select('pagina_publica_oculta').eq('id', c.studioId).maybeSingle();
  // Con la página oculta no se reserva desde fuera de Tentare (decisión ya tomada para el widget): tampoco por aquí.
  if (!st || st.pagina_publica_oculta) return false;
  if (await bloqueoPorPreguntasAlta(c.studioId, socia.id, 'reservar')) return false;
  // La firma se hace con el dedo en la app: por WhatsApp no se reserva si el estudio la exige y falta.
  if (await bloqueoPorFirmaAcuerdos(c.studioId, socia.id, sesionId)) return false;
  return true;
}

async function reservar(c: Contexto, socia: Socia, sesionId: string) {
  if (!(await puedeReservarPorAqui(c, socia, sesionId))) { await enviarWhatsAppTexto(c.creds, c.de, textos.noSePuedeAqui(c.urlApp)); return; }
  const clase = (await resumenesDeSesiones(c.admin, c.studioId, [sesionId])).get(sesionId);
  if (!clase) { await enviarWhatsAppTexto(c.creds, c.de, textos.sinClases); return; }
  const res = await crearReservaPublica({ studioId: c.studioId, sesionId, socioId: socia.id, authUserId: socia.authUserId });
  if ('error' in res) {
    // El texto del rechazo ya es el que ve la alumna en su app («Esta clase está completa», «No tienes un plan que cubra
    // esta clase»…). Si lo que le falta es comprar algo, la salida es la app: por aquí no se cobra.
    await enviarWhatsAppTexto(c.creds, c.de, `${res.error}${c.urlApp ? `\n\nSi necesitas un plan o un bono, lo tienes en tu app: ${c.urlApp}` : ''}`);
    return;
  }
  const enEspera = res.estado === 'LISTA_ESPERA';
  await enviarWhatsAppBotones(c.creds, c.de, enEspera ? textos.enListaDeEspera(clase) : textos.reservada(clase), [
    { id: ids.menu, titulo: 'Volver al menú' },
  ]);
}

// ── Quien escribe y no tiene ficha ──────────────────────────────────────────

interface Consulta { id: string; mensaje: string; origen: string | null }

/** La consulta que este número abrió por el chat en las últimas 24 h y que el estudio aún no ha atendido. */
async function consultaAbierta(c: Contexto, telefono: string): Promise<Consulta | null> {
  const { data, error } = await c.admin.from('consultas_contacto')
    .select('id, mensaje, origen').eq('studio_id', c.studioId).eq('canal', 'WHATSAPP').eq('telefono', telefono)
    .eq('estado', 'nueva').like('origen', 'chat-%').gt('creada_en', new Date(Date.now() - 86_400_000).toISOString())
    .order('creada_en', { ascending: false }).limit(1);
  if (error) throw new Error(`whatsapp: consulta abierta: ${error.message}`);
  return (data?.[0] as Consulta | undefined) ?? null;
}

/** Una consulta abierta por número, no una por botón pulsado. */
async function apuntarConsulta(c: Contexto, telefono: string, nombre: string, origen: string, mensaje: string): Promise<string | null> {
  const abierta = await consultaAbierta(c, telefono);
  if (abierta) {
    if (abierta.origen === origen) return null;
    const { error } = await c.admin.from('consultas_contacto')
      .update({ origen, mensaje: anadirAConsulta(abierta.mensaje, mensaje) }).eq('studio_id', c.studioId).eq('id', abierta.id);
    if (error) throw new Error(`whatsapp: actualizar consulta: ${error.message}`);
    return abierta.id;
  }
  // La tabla exige saber quién registra lo que no viene del formulario web (`procedencia`): lo registra el chat de la
  // propietaria, así que va a su nombre.
  const { data: st } = await c.admin.from('studios').select('owner_auth_user_id').eq('id', c.studioId).maybeSingle();
  const id = uid();
  const { error } = await c.admin.from('consultas_contacto').insert({
    id, studio_id: c.studioId, nombre, email: null, telefono, mensaje, origen, canal: 'WHATSAPP',
    registrada_por: st?.owner_auth_user_id as string, estado: 'nueva',
  });
  if (error) throw new Error(`whatsapp: apuntar consulta: ${error.message}`);
  return id;
}

/** Lo que se le enseña a quien quiere probar: lo mismo que ya es público en su página. Con la página cerrada, nada. */
async function escaparate(c: Contexto, slug: string | null, baseUrl: string) {
  const nada = { clases: [] as ClaseResumen[], tarifas: [], enlace: null };
  const { data: st, error } = await c.admin.from('studios')
    .select('pagina_publica_oculta, pagina_publica_clave_hash').eq('id', c.studioId).maybeSingle();
  if (error || !st || st.pagina_publica_oculta || st.pagina_publica_clave_hash) return nada;
  if (await bloqueoPorSuspension(c.studioId)) return nada;
  if ((await estudiosEnPausa(c.admin, c.studioId)).has(c.studioId)) return nada;
  const desde = new Date().toISOString();
  const hasta = new Date(Date.now() + HORIZONTE_RESERVAR_DIAS * 86_400_000).toISOString();
  const [ses, planes] = await Promise.all([
    c.admin.from('sesiones').select('id').eq('studio_id', c.studioId).eq('cancelada', false)
      .gt('inicio', desde).lt('inicio', hasta).order('inicio', { ascending: true }).limit(5),
    c.admin.from('planes_tarifa').select('nombre, precio, tipo, sesiones, activo, es_prueba, archivado_en').eq('studio_id', c.studioId),
  ]);
  const idsSesion = (ses.data ?? []).map((s) => s.id as string);
  const resumenes = await resumenesDeSesiones(c.admin, c.studioId, idsSesion);
  return {
    clases: idsSesion.map((id) => resumenes.get(id)).filter((x): x is ClaseResumen => !!x),
    tarifas: tarifasPublicas((planes.data ?? []).filter((p) => !p.archivado_en).map((p) => ({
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
  const avisar = (consultaId: string | null) => (consultaId ? emitirConsultaContacto({ studioId: c.studioId, consultaId }) : null);
  switch (pide.tipo) {
    case 'menu': await bienvenida(); return;
    case 'probar': {
      await avisar(await apuntarConsulta(c, telefono, nombre, ORIGEN_CHAT.probar, MENSAJE_CONSULTA.probar));
      await enviarWhatsAppTexto(c.creds, c.de, textosNueva.probar({ estudio: c.estudio, ...await escaparate(c, p.slug, p.baseUrl) }));
      return;
    }
    case 'ya-voy':
      await avisar(await apuntarConsulta(c, telefono, nombre, ORIGEN_CHAT.yaVoy, MENSAJE_CONSULTA.yaVoy));
      await enviarWhatsAppTexto(c.creds, c.de, textosNueva.yaVoy(c.estudio, c.urlApp));
      return;
    case 'otra':
      // El aviso al estudio sale cuando escriba la consulta, no ahora.
      await apuntarConsulta(c, telefono, nombre, ORIGEN_CHAT.dudaPendiente, MENSAJE_CONSULTA.dudaPendiente);
      await enviarWhatsAppTexto(c.creds, c.de, textosNueva.pideConsulta);
      return;
    case 'texto': {
      const abierta = await consultaAbierta(c, telefono);
      if (!abierta) { await bienvenida(); return; }
      const pendiente = abierta.origen === ORIGEN_CHAT.dudaPendiente;
      const { error } = await c.admin.from('consultas_contacto').update({
        mensaje: anadirAConsulta(abierta.mensaje.replace(MENSAJE_CONSULTA.dudaPendiente, 'Consulta por WhatsApp:'), pide.texto),
        ...(pendiente ? { origen: ORIGEN_CHAT.duda } : {}),
      }).eq('studio_id', c.studioId).eq('id', abierta.id);
      if (error) throw new Error(`whatsapp: guardar consulta: ${error.message}`);
      // Ya está hablando con el estudio: lo que escriba después se guarda sin contestarle otra vez con el menú.
      if (!pendiente) return;
      await avisar(abierta.id);
      await enviarWhatsAppTexto(c.creds, c.de, textosNueva.consultaRecibida(c.estudio));
      return;
    }
  }
}

/** «Hablar con el estudio»: una consulta abierta por persona (no una por pulsación) y aviso al estudio. */
export async function avisarHablarConEstudio(
  admin: SupabaseClient, p: { studioId: string; telefono: string | null; contactoRef: string; nombre: string },
): Promise<void> {
  const c = { admin, studioId: p.studioId } as Contexto;
  // Con teléfono se usa tal cual (como las demás consultas del chat); sin él (solo BSUID), la propia referencia.
  const id = await apuntarConsulta(c, p.telefono ?? p.contactoRef.slice(0, 30), p.nombre.slice(0, 120), ORIGEN_CHAT.humano, MENSAJE_CONSULTA.humano);
  if (id) await emitirConsultaContacto({ studioId: p.studioId, consultaId: id });
}

/**
 * Atiende UN mensaje entrante. Nunca lanza: lo que falle se anota y se le dice a la alumna que no ha podido (un webhook que
 * da 500 hace que Meta reintente el mensaje, y reintentar una reserva a medias es lo que no queremos).
 */
export async function atenderMensajeWhatsApp(admin: SupabaseClient, p: {
  studioId: string; creds: WhatsAppCredenciales; mensaje: MensajeEntrante; baseUrl: string;
  nombrePerfil?: string | null; saludoNuevas?: string | null;
  /** Reservas con menú (apagadas de serie): trae quién escribe, ya normalizado, y la configuración del estudio. */
  reservasMenu?: { contacto: import('./contacto.ts').Contacto; numeroId: string; tope: number };
}): Promise<void> {
  if (p.reservasMenu) {
    const { atenderReservasWhatsApp } = await import('./reservas-servidor.ts');
    const { contacto } = p.reservasMenu;
    const lo_atendio = await atenderReservasWhatsApp(admin, {
      studioId: p.studioId, creds: p.creds, mensaje: p.mensaje, contacto, baseUrl: p.baseUrl, numeroId: p.reservasMenu.numeroId, tope: p.reservasMenu.tope,
      avisarConsulta: ({ contacto: c, nombre }) => avisarHablarConEstudio(admin, { studioId: p.studioId, telefono: c.telefono, contactoRef: c.ref, nombre }),
    });
    if (lo_atendio) return;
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
    const socia = await resolverSocia(admin, p.studioId, de);
    if (socia === 'ninguna') {
      return await atenderNueva(c, {
        mensaje: p.mensaje, slug, baseUrl: p.baseUrl, nombrePerfil: p.nombrePerfil ?? null, saludo: p.saludoNuevas ?? null,
      });
    }
    if (socia === 'repetida') { await enviarWhatsAppTexto(c.creds, de, textos.numeroRepetido(c.estudio)); return; }

    const intencion: Intencion = interpretarMensaje(p.mensaje);
    switch (intencion.tipo) {
      case 'menu': return await menu(c, socia);
      case 'listar-cancelables': return await listarCancelables(c, socia);
      case 'listar-reservables': return await listarReservables(c, socia);
      case 'cancelar-confirmar': return await cancelarConfirmar(c, socia, intencion.reservaId);
      case 'cancelar-ejecutar': return await cancelarEjecutar(c, socia, intencion.reservaId);
      case 'mantener': await enviarWhatsAppBotones(c.creds, de, textos.mantenida, [{ id: ids.menu, titulo: 'Volver al menú' }]); return;
      case 'reservar': return await reservar(c, socia, intencion.sesionId);
    }
  } catch (e) {
    // Nunca el cuerpo ni el número en el log: son datos personales de la alumna.
    Sentry.captureException(e, { tags: { area: 'whatsapp', paso: 'chat-reservas' } });
    await enviarWhatsAppTexto(p.creds, de, textos.fallo).catch(() => undefined);
  }
}
