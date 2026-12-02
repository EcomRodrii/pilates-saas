import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { enviarWhatsAppBotones, enviarWhatsAppLista, enviarWhatsAppTexto, type WhatsAppCredenciales } from '../whatsapp.ts';
import { telefonoE164 } from '../decision/mensajes-socia.ts';
import { rutaApp, urlAbsoluta } from '../enlaces-estudio.ts';
import { cancelarReservaPublica, crearReservaPublica } from '../db/supabase-data-admin.ts';
import { bloqueoPorSuspension } from '../billing/billing-guard.ts';
import { bloqueoPorPreguntasAlta } from '../db/preguntas-alta-admin.ts';
import { ids, interpretarMensaje, textos, cuandoCorto, type ClaseResumen, type Intencion, type MensajeEntrante } from './dialogo.ts';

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
async function puedeReservarPorAqui(c: Contexto, socia: Socia): Promise<boolean> {
  if (await bloqueoPorSuspension(c.studioId)) return false;
  const { data: st } = await c.admin.from('studios').select('pagina_publica_oculta').eq('id', c.studioId).maybeSingle();
  // Con la página oculta no se reserva desde fuera de Tentare (decisión ya tomada para el widget): tampoco por aquí.
  if (!st || st.pagina_publica_oculta) return false;
  if (await bloqueoPorPreguntasAlta(c.studioId, socia.id, 'reservar')) return false;
  return true;
}

async function reservar(c: Contexto, socia: Socia, sesionId: string) {
  if (!(await puedeReservarPorAqui(c, socia))) { await enviarWhatsAppTexto(c.creds, c.de, textos.noSePuedeAqui(c.urlApp)); return; }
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

/**
 * Atiende UN mensaje entrante. Nunca lanza: lo que falle se anota y se le dice a la alumna que no ha podido (un webhook que
 * da 500 hace que Meta reintente el mensaje, y reintentar una reserva a medias es lo que no queremos).
 */
export async function atenderMensajeWhatsApp(admin: SupabaseClient, p: {
  studioId: string; creds: WhatsAppCredenciales; mensaje: MensajeEntrante; baseUrl: string;
}): Promise<void> {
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
    if (socia === 'ninguna') { await enviarWhatsAppTexto(c.creds, de, textos.noTeConozco(c.estudio)); return; }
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
