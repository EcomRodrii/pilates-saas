import 'server-only';
import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { evidenciaDePeticion } from '@/lib/db/aceptacion-contrato-admin';
import {
  CODIGO_FALTA_FIRMA, NOMBRE_ACUERDOS_ESTUDIO, esModoFirma, pideFirmaEnCadaReserva, plantillaAplica,
  estadoDocumentoSocia, plantillasPendientes, validarTrazo,
  type EstadoDocumentoSocia, type FirmaConstancia, type FirmaPrevia, type ModoFirma, type PlantillaFirma,
} from '@/lib/firma-acuerdos';

// Firma de acuerdos al reservar, activable por estudio. Lectura y escritura con el cliente de servicio:
// la alumna NO lee ni escribe estas tablas con su sesión (RLS solo para el propietario del estudio).
// La socia sale siempre del JWT cruzado con el estudio (`socioAutenticado`), nunca del cuerpo.

export interface EstadoFirma {
  /** ¿Hay algún documento activo que se aplique a esta clase? */
  activa: boolean;
  modo: ModoFirma;
  /** El texto del documento que toca firmar ahora (o el vigente si no falta ninguno); `null` si no hay. */
  texto: string | null;
  /** Huella del texto: la pantalla la devuelve al firmar para probar QUÉ vio. */
  hash: string | null;
  /** ¿Tiene que firmar ahora para reservar esta clase? */
  necesita: boolean;
  /** Qué documento es: `null` = el texto único histórico del estudio. */
  plantillaId: string | null;
  nombre: string | null;
  /** Cuántos documentos obligatorios faltan por firmar (incluido el de arriba). */
  pendientes: number;
}

const APAGADO: EstadoFirma = {
  activa: false, modo: 'una_vez', texto: null, hash: null, necesita: false, plantillaId: null, nombre: null, pendientes: 0,
};

/** La base todavía no tiene las columnas (el código llegó antes que su migración): se trata como apagado. */
function faltaLaMigracion(err: { code?: string; message?: string } | null): boolean {
  return err?.code === '42703' || err?.code === 'PGRST204';
}
/** Lo mismo para la tabla de plantillas, que es nueva: sin ella solo existe el texto histórico. */
function faltaLaTabla(err: { code?: string } | null): boolean {
  return err?.code === '42P01' || err?.code === 'PGRST205';
}

type FilaPlantilla = {
  id: string; nombre: string; texto: string; hash: string | null; modo: string;
  obligatoria: boolean; tipos_clase_ids: string[] | null;
};

/** Todos los documentos activos del estudio: primero el texto histórico, luego las plantillas por `orden`. */
async function leerPlantillas(admin: SupabaseClient, studioId: string): Promise<PlantillaFirma[]> {
  const { data: studio, error } = await admin
    .from('studios')
    .select('firma_acuerdos_activa, firma_acuerdos_modo, firma_acuerdos_texto, firma_acuerdos_hash')
    .eq('id', studioId).maybeSingle();
  if (error) {
    if (faltaLaMigracion(error)) return [];
    throw error;
  }
  const lista: PlantillaFirma[] = [];
  const hash = typeof studio?.firma_acuerdos_hash === 'string' ? studio.firma_acuerdos_hash : null;
  const texto = typeof studio?.firma_acuerdos_texto === 'string' && studio.firma_acuerdos_texto.trim() ? studio.firma_acuerdos_texto : null;
  if (studio?.firma_acuerdos_activa === true && texto !== null && hash !== null) {
    lista.push({
      id: null, nombre: NOMBRE_ACUERDOS_ESTUDIO, texto, hash,
      modo: esModoFirma(studio.firma_acuerdos_modo) ? studio.firma_acuerdos_modo : 'una_vez',
      obligatoria: true, tiposClase: null,
    });
  }
  const { data: filas, error: ePl } = await admin
    .from('plantillas_acuerdos')
    .select('id, nombre, texto, hash, modo, obligatoria, tipos_clase_ids')
    .eq('studio_id', studioId).eq('activa', true)
    .order('orden', { ascending: true }).order('creada_en', { ascending: true }).order('id');
  if (ePl) {
    // Solo «la tabla no existe» es migración pendiente; cualquier otro fallo cierra (fail-closed).
    if (faltaLaTabla(ePl)) return lista;
    throw ePl;
  }
  for (const f of (filas ?? []) as FilaPlantilla[]) {
    if (!f.hash || !f.texto?.trim()) continue; // sin versión fijada no se puede probar qué se firmó
    lista.push({
      id: f.id, nombre: f.nombre, texto: f.texto, hash: f.hash,
      modo: esModoFirma(f.modo) ? f.modo : 'una_vez',
      obligatoria: f.obligatoria === true,
      tiposClase: Array.isArray(f.tipos_clase_ids) && f.tipos_clase_ids.length > 0 ? f.tipos_clase_ids : null,
    });
  }
  return lista;
}

/** El tipo de clase de la sesión; `null` si no hay sesión o no es de este estudio. Solo se pregunta si hace falta. */
async function leerTipoClase(
  admin: SupabaseClient, studioId: string, sesionId: string | null, plantillas: PlantillaFirma[],
): Promise<string | null> {
  if (!sesionId || !plantillas.some((p) => p.tiposClase !== null)) return null;
  const { data, error } = await admin.from('sesiones').select('tipo_clase_id')
    .eq('id', sesionId).eq('studio_id', studioId).maybeSingle();
  if (error) throw error;
  return typeof data?.tipo_clase_id === 'string' ? data.tipo_clase_id : null;
}

/**
 * Las firmas de la socia con las versiones vigentes, en dos consultas acotadas en vez de una con `limit` sin orden
 * (con muchas firmas «cada vez» un recorte arbitrario podía dejar fuera la que cuenta):
 *  · documentos «una vez»: cualquier firma de esa versión, sea cual sea su clase (así un cambio de «cada vez» a
 *    «una vez» con el mismo texto no obliga a firmar de nuevo);
 *  · documentos «cada vez»: solo las de ESTA clase.
 */
async function leerFirmas(
  admin: SupabaseClient, studioId: string, socioId: string, sesionId: string | null,
  docs: PlantillaFirma[], conPlantilla: boolean,
): Promise<FirmaPrevia[]> {
  const columnas = conPlantilla ? 'texto_hash, sesion_id, plantilla_id' : 'texto_hash, sesion_id';
  const consulta = (hashes: string[]) => admin.from('firmas_acuerdos').select(columnas)
    .eq('studio_id', studioId).eq('socio_id', socioId).in('texto_hash', hashes);
  const hashesUnaVez = [...new Set(docs.filter((d) => d.modo === 'una_vez').map((d) => d.hash))];
  const hashesCadaVez = [...new Set(docs.filter((d) => d.modo === 'cada_vez').map((d) => d.hash))];
  const vacio = Promise.resolve({ data: [], error: null });
  const [unaVez, cadaVez] = await Promise.all([
    hashesUnaVez.length > 0 ? consulta(hashesUnaVez).limit(500) : vacio,
    hashesCadaVez.length > 0 && sesionId ? consulta(hashesCadaVez).eq('sesion_id', sesionId).limit(500) : vacio,
  ]);
  const error = unaVez.error ?? cadaVez.error;
  if (error) {
    // Sin la columna nueva (código antes que migración) solo hay firmas del texto histórico.
    if (conPlantilla && faltaLaMigracion(error)) return leerFirmas(admin, studioId, socioId, sesionId, docs, false);
    throw error;
  }
  return [...(unaVez.data ?? []), ...(cadaVez.data ?? [])] as unknown as FirmaPrevia[];
}

interface Evaluacion { aplicables: PlantillaFirma[]; pendientes: PlantillaFirma[] }

async function evaluar(
  admin: SupabaseClient, studioId: string, socioId: string | null, sesionId: string | null,
): Promise<Evaluacion> {
  const plantillas = await leerPlantillas(admin, studioId);
  if (plantillas.length === 0) return { aplicables: [], pendientes: [] };
  const tipoClaseId = await leerTipoClase(admin, studioId, sesionId, plantillas);
  const aplicables = plantillas.filter((p) => plantillaAplica(p, tipoClaseId));
  // Sin ficha (invitada que paga y reserva) no puede haber firma suya.
  let firmas: FirmaPrevia[] = [];
  if (socioId && aplicables.length > 0) {
    firmas = await leerFirmas(admin, studioId, socioId, sesionId, aplicables, true);
  }
  return { aplicables, pendientes: plantillasPendientes({ plantillas: aplicables, firmas, sesionId, tipoClaseId }) };
}

export async function leerEstadoFirma(
  admin: SupabaseClient, studioId: string, socioId: string | null, sesionId: string | null,
): Promise<EstadoFirma> {
  const { aplicables, pendientes } = await evaluar(admin, studioId, socioId, sesionId);
  const siguiente = pendientes[0];
  if (siguiente) {
    return {
      activa: true, modo: siguiente.modo, texto: siguiente.texto, hash: siguiente.hash, necesita: true,
      plantillaId: siguiente.id, nombre: siguiente.nombre, pendientes: pendientes.length,
    };
  }
  const vigente = aplicables.find((p) => p.obligatoria) ?? aplicables[0];
  if (!vigente) return APAGADO;
  return {
    activa: true, modo: vigente.modo, texto: vigente.texto, hash: vigente.hash, necesita: false,
    plantillaId: vigente.id, nombre: vigente.nombre, pendientes: 0,
  };
}

export interface AcuerdoDeSocia {
  plantillaId: string | null;
  nombre: string;
  obligatoria: boolean;
  modo: ModoFirma;
  /** `null` = todas las clases. */
  tiposClaseIds: string[] | null;
  estado: EstadoDocumentoSocia;
  firmadoEn: string | null;
  /** Para leerlo y firmarlo en recepción (el texto es del estudio, no un dato de la clienta). */
  texto: string;
  hash: string;
}

/**
 * Para la ficha del panel: cada documento ACTIVO del estudio y qué consta de ella. Solo lectura; no incluye el
 * trazo ni la huella de IP. Una ficha de otro estudio no existe aquí (todas las consultas van con `studio_id`).
 */
export async function acuerdosDeSocia(admin: SupabaseClient, studioId: string, socioId: string): Promise<AcuerdoDeSocia[]> {
  const docs = await leerPlantillas(admin, studioId);
  if (docs.length === 0) return [];
  const consulta = (columnas: string) => admin.from('firmas_acuerdos').select(columnas)
    .eq('studio_id', studioId).eq('socio_id', socioId)
    .in('texto_hash', [...new Set(docs.map((d) => d.hash))])
    .order('firmado_en', { ascending: false }).limit(500);
  let r = await consulta('texto_hash, sesion_id, plantilla_id, firmado_en');
  // Sin la columna nueva (código antes que migración) solo hay firmas del texto histórico.
  if (r.error && faltaLaMigracion(r.error)) r = await consulta('texto_hash, sesion_id, firmado_en');
  if (r.error) throw r.error;
  const firmas = (r.data ?? []) as unknown as FirmaConstancia[];
  return docs.map((d) => ({
    plantillaId: d.id, nombre: d.nombre, obligatoria: d.obligatoria, modo: d.modo, tiposClaseIds: d.tiposClase,
    texto: d.texto, hash: d.hash,
    ...estadoDocumentoSocia(d, firmas),
  }));
}

export type ResultadoFirmar =
  | { ok: true; estado: EstadoFirma }
  | { ok: false; status: number; error: string };

/**
 * Registra una firma. El servidor fija la fecha (`now()`), la versión del texto (la VIGENTE: si la pantalla
 * enseñaba otra, se rechaza para que firme la nueva) y la huella de IP / user-agent.
 */
export async function registrarFirmaAcuerdos(admin: SupabaseClient, req: Request, p: {
  studioId: string; socioId: string; sesionId: string | null; trazo: unknown; hashVisto: unknown;
  /** El documento que firma; `null`/ausente = el texto histórico del estudio. */
  plantillaId?: string | null;
}): Promise<ResultadoFirmar> {
  const plantillaId = typeof p.plantillaId === 'string' && p.plantillaId ? p.plantillaId : null;
  const todas = await leerPlantillas(admin, p.studioId);
  const tipoClaseId = await leerTipoClase(admin, p.studioId, p.sesionId, todas);
  // Solo se firma un documento que está activo y se aplica a esta clase: nada de firmar «a mano» otro.
  const doc = todas.find((x) => x.id === plantillaId && plantillaAplica(x, tipoClaseId));
  if (!doc) return { ok: false, status: 409, error: 'El estudio ya no pide firma.' };
  if (p.hashVisto !== doc.hash) {
    return { ok: false, status: 409, error: 'El texto ha cambiado mientras firmabas. Léelo de nuevo y firma otra vez.' };
  }
  if (doc.modo === 'cada_vez' && !p.sesionId) return { ok: false, status: 400, error: 'Falta la clase que vas a reservar.' };
  if (doc.modo === 'cada_vez') {
    // Solo se firma para una clase que existe y es de ESTE estudio.
    const { data: clase, error: eClase } = await admin
      .from('sesiones').select('id').eq('id', p.sesionId!).eq('studio_id', p.studioId).maybeSingle();
    if (eClase) throw eClase;
    if (!clase) return { ok: false, status: 400, error: 'Esa clase ya no existe.' };
  }
  const t = validarTrazo(p.trazo);
  if (!t.ok) return { ok: false, status: 400, error: t.error };

  const ev = evidenciaDePeticion(req);
  const { error } = await admin.from('firmas_acuerdos').insert({
    studio_id: p.studioId,
    socio_id: p.socioId,
    texto_hash: doc.hash,
    // Solo se manda la plantilla si la hay: la firma del texto histórico no cambia (y no necesita la columna nueva).
    ...(doc.id ? { plantilla_id: doc.id } : {}),
    sesion_id: doc.modo === 'cada_vez' ? p.sesionId : null,
    trazo: t.trazo,
    ip_hmac: ev.ipHmac,
    user_agent: ev.userAgent,
  });
  if (error) throw error;
  return { ok: true, estado: await leerEstadoFirma(admin, p.studioId, p.socioId, p.sesionId) };
}

/**
 * Firma REGISTRADA en recepción: la clienta firma con el dedo en el dispositivo del estudio y una persona del
 * equipo la anota. Solo documentos «una vez» (los de «cada reserva» se firman al reservar esa clase) y de
 * cualquier ámbito (no hay clase). Queda `origen = 'recepcion'` y quién la registró. Sin las columnas de origen
 * (código antes que migración) NO se guarda: una firma sin su origen sería una prueba distinta de la que se cree.
 */
export async function registrarFirmaEnRecepcion(admin: SupabaseClient, req: Request, p: {
  studioId: string; socioId: string; plantillaId: string | null; trazo: unknown; hashVisto: unknown; actorUid: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const todas = await leerPlantillas(admin, p.studioId);
  const doc = todas.find((x) => x.id === p.plantillaId);
  if (!doc) return { ok: false, status: 409, error: 'Ese documento ya no está activo.' };
  if (doc.modo !== 'una_vez') return { ok: false, status: 400, error: 'Este documento se firma al reservar cada clase.' };
  if (p.hashVisto !== doc.hash) {
    return { ok: false, status: 409, error: 'El texto ha cambiado mientras firmaba. Léelo de nuevo y firma otra vez.' };
  }
  const t = validarTrazo(p.trazo);
  if (!t.ok) return { ok: false, status: 400, error: t.error };

  // Ya tiene este texto firmado: no se duplica la prueba.
  const previas = await leerFirmas(admin, p.studioId, p.socioId, null, [doc], true);
  if (previas.some((f) => (f.plantilla_id ?? null) === doc.id && f.texto_hash === doc.hash)) {
    return { ok: false, status: 409, error: 'Ya tiene este documento firmado.' };
  }
  const ev = evidenciaDePeticion(req);
  const { error } = await admin.from('firmas_acuerdos').insert({
    studio_id: p.studioId, socio_id: p.socioId, texto_hash: doc.hash,
    ...(doc.id ? { plantilla_id: doc.id } : {}),
    sesion_id: null, trazo: t.trazo, ip_hmac: ev.ipHmac, user_agent: ev.userAgent,
    origen: 'recepcion', registrada_por: p.actorUid,
  });
  if (error) {
    if (faltaLaMigracion(error)) return { ok: false, status: 503, error: 'La firma en recepción todavía no está disponible en tu estudio.' };
    throw error;
  }
  return { ok: true };
}

/**
 * La cerradura de la reserva: si el estudio pide firma y le falta, no se reserva. La app ya la pide antes;
 * esto es para quien llegue por otro sitio (widget, pestaña vieja).
 *
 * Fail-CLOSED: es la prueba de un acuerdo, no una comodidad; si no se puede comprobar, no se reserva
 * (503, reintentable). Excepción: sin las columnas (el código llegó antes que su migración) = apagado.
 * Cancelar y pagar lo ya reservado no pasan por aquí: no es empezar nada.
 */
export async function bloqueoPorFirmaAcuerdos(
  studioId: string, socioId: string | null, sesionId: string | null,
): Promise<NextResponse | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servicio no disponible' }, { status: 503 });
  try {
    const e = await leerEstadoFirma(admin, studioId, socioId, sesionId);
    if (!e.necesita) return null;
  } catch (err) {
    Sentry.captureException(err, { tags: { area: 'firma-acuerdos' }, extra: { studioId } });
    return NextResponse.json({ error: 'No hemos podido comprobar los acuerdos del estudio. Inténtalo de nuevo.' }, { status: 503 });
  }
  return NextResponse.json({
    error: socioId
      ? 'Antes de reservar tienes que firmar los acuerdos del estudio.'
      : 'Este estudio pide firmar sus acuerdos antes de reservar. Regístrate en su app para firmarlos y reservar.',
    codigo: CODIGO_FALTA_FIRMA,
  }, { status: 409 });
}

const SIN_COMPROBAR = 'No hemos podido comprobar los acuerdos del estudio. Inténtalo de nuevo.';

/**
 * La misma cerradura al CONFIRMAR una plaza ofrecida de lista de espera: la clase sale de su propia reserva
 * (filtrada por estudio y socia). Si la reserva no es suya, no dice nada: ya lo rechaza quien acepta.
 */
export async function bloqueoPorFirmaDeReserva(
  studioId: string, socioId: string, reservaId: string,
): Promise<NextResponse | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servicio no disponible' }, { status: 503 });
  const { data, error } = await admin.from('reservas').select('sesion_id')
    .eq('id', reservaId).eq('studio_id', studioId).eq('socio_id', socioId).maybeSingle();
  if (error) return NextResponse.json({ error: SIN_COMPROBAR }, { status: 503 });
  if (!data) return null;
  return bloqueoPorFirmaAcuerdos(studioId, socioId, data.sesion_id as string);
}

/**
 * Lo que reserva VARIAS clases con un solo gesto (reservar las próximas N, pedir clase fija) no cabe en
 * «firma en cada reserva»: con ese modo se le manda a reservar una a una.
 */
export async function bloqueoPorFirmaEnTanda(
  studioId: string, socioId: string, sesionId: string,
): Promise<NextResponse | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servicio no disponible' }, { status: 503 });
  try {
    const { aplicables } = await evaluar(admin, studioId, socioId, sesionId);
    // `aplicables` ya viene filtrado por el tipo de la clase: no se vuelve a filtrar por ámbito.
    if (pideFirmaEnCadaReserva(aplicables)) {
      return NextResponse.json({ error: 'Este estudio pide firmar en cada reserva: reserva cada clase por separado.' }, { status: 409 });
    }
  } catch (err) {
    Sentry.captureException(err, { tags: { area: 'firma-acuerdos' }, extra: { studioId } });
    return NextResponse.json({ error: SIN_COMPROBAR }, { status: 503 });
  }
  return bloqueoPorFirmaAcuerdos(studioId, socioId, sesionId);
}
