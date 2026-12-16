import 'server-only';
import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { evidenciaDePeticion } from '@/lib/db/aceptacion-contrato-admin';
import {
  CODIGO_FALTA_FIRMA, esModoFirma, necesitaFirma, validarTrazo,
  type FirmaPrevia, type ModoFirma,
} from '@/lib/firma-acuerdos';

// Firma de acuerdos al reservar, activable por estudio. Lectura y escritura con el cliente de servicio:
// la alumna NO lee ni escribe estas tablas con su sesión (RLS solo para el propietario del estudio).
// La socia sale siempre del JWT cruzado con el estudio (`socioAutenticado`), nunca del cuerpo.

export interface EstadoFirma {
  activa: boolean;
  modo: ModoFirma;
  /** El texto vigente que se firma; `null` si el estudio no pide firma. */
  texto: string | null;
  /** Huella del texto: la pantalla la devuelve al firmar para probar QUÉ vio. */
  hash: string | null;
  /** ¿Tiene que firmar ahora para reservar esta clase? */
  necesita: boolean;
}

const APAGADO: EstadoFirma = { activa: false, modo: 'una_vez', texto: null, hash: null, necesita: false };

/** La base todavía no tiene las columnas (el código llegó antes que su migración): se trata como apagado. */
function faltaLaMigracion(err: { code?: string; message?: string } | null): boolean {
  return err?.code === '42703' || err?.code === 'PGRST204';
}

export async function leerEstadoFirma(
  admin: SupabaseClient, studioId: string, socioId: string | null, sesionId: string | null,
): Promise<EstadoFirma> {
  const { data: studio, error } = await admin
    .from('studios')
    .select('firma_acuerdos_activa, firma_acuerdos_modo, firma_acuerdos_texto, firma_acuerdos_hash')
    .eq('id', studioId).maybeSingle();
  if (error) {
    if (faltaLaMigracion(error)) return APAGADO;
    throw error;
  }
  const hash = typeof studio?.firma_acuerdos_hash === 'string' ? studio.firma_acuerdos_hash : null;
  const texto = typeof studio?.firma_acuerdos_texto === 'string' && studio.firma_acuerdos_texto.trim() ? studio.firma_acuerdos_texto : null;
  const activa = studio?.firma_acuerdos_activa === true && texto !== null && hash !== null;
  if (!activa) return APAGADO;
  const modo: ModoFirma = esModoFirma(studio?.firma_acuerdos_modo) ? studio.firma_acuerdos_modo : 'una_vez';

  // Sin ficha (invitada que paga y reserva) no puede haber firma suya.
  if (!socioId) return { activa, modo, texto, hash, necesita: true };

  let q = admin.from('firmas_acuerdos').select('texto_hash, sesion_id')
    .eq('studio_id', studioId).eq('socio_id', socioId).eq('texto_hash', hash).limit(50);
  if (modo === 'cada_vez' && sesionId) q = q.eq('sesion_id', sesionId);
  const { data: firmas, error: eFirmas } = await q;
  if (eFirmas) throw eFirmas;
  const necesita = necesitaFirma({ activa, modo, hash, firmas: (firmas ?? []) as FirmaPrevia[], sesionId });
  return { activa, modo, texto, hash, necesita };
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
}): Promise<ResultadoFirmar> {
  const estado = await leerEstadoFirma(admin, p.studioId, p.socioId, p.sesionId);
  if (!estado.activa || !estado.hash) return { ok: false, status: 409, error: 'El estudio ya no pide firma.' };
  if (p.hashVisto !== estado.hash) {
    return { ok: false, status: 409, error: 'El texto ha cambiado mientras firmabas. Léelo de nuevo y firma otra vez.' };
  }
  if (estado.modo === 'cada_vez' && !p.sesionId) return { ok: false, status: 400, error: 'Falta la clase que vas a reservar.' };
  if (estado.modo === 'cada_vez') {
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
    texto_hash: estado.hash,
    sesion_id: estado.modo === 'cada_vez' ? p.sesionId : null,
    trazo: t.trazo,
    ip_hmac: ev.ipHmac,
    user_agent: ev.userAgent,
  });
  if (error) throw error;
  return { ok: true, estado: await leerEstadoFirma(admin, p.studioId, p.socioId, p.sesionId) };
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
    const e = await leerEstadoFirma(admin, studioId, socioId, sesionId);
    if (e.activa && e.modo === 'cada_vez') {
      return NextResponse.json({ error: 'Este estudio pide firmar en cada reserva: reserva cada clase por separado.' }, { status: 409 });
    }
  } catch (err) {
    Sentry.captureException(err, { tags: { area: 'firma-acuerdos' }, extra: { studioId } });
    return NextResponse.json({ error: SIN_COMPROBAR }, { status: 503 });
  }
  return bloqueoPorFirmaAcuerdos(studioId, socioId, sesionId);
}
