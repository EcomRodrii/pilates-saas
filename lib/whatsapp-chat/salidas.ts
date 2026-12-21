// Enviar UNA vez: cada mensaje del chat lleva una clave (`msg:<wamid entrante>:<n>`, `pago:<enlace>:resultado`…) y se RESERVA
// antes de llamar a Meta. Meta no admite clave de idempotencia: si el proceso muere o hace timeout con la llamada en vuelo,
// el mensaje pudo salir; reenviarlo a ciegas duplica el aviso (o, peor, dos «reserva confirmada»). Por eso un resultado
// incierto se queda INCIERTO y NO se reenvía nunca desde aquí. La decisión vive en Postgres (`reservar_salida_whatsapp`,
// migración 20261221100000); este módulo solo la usa y lo prueba un almacén en memoria con la misma semántica.
//
// PURO salvo por el almacén inyectado (sin `server-only`, para `node --test`).
import type { ClaseFallo } from '../marketing/clasificar-fallo.ts';

export type ReservaSalida = 'RESERVADO' | 'YA_ENVIADO' | 'EN_CURSO' | 'INCIERTO' | 'DEFINITIVO' | 'AGOTADO';
export type ResultadoSalida = { estado: 'ENVIADO'; providerId?: string | null } | { estado: 'FALLIDO' | 'INCIERTO'; clase: ClaseFallo };

export interface AlmacenSalidas {
  reservar(clave: string, token: string): Promise<ReservaSalida>;
  registrar(clave: string, token: string, r: ResultadoSalida): Promise<boolean>;
}

export type EnvioMeta = { ok: true; id: string } | { ok: false; error: string; clase?: ClaseFallo };

export type DesenlaceEnvio =
  | { tipo: 'enviado'; id: string }
  /** No se llamó a Meta (ya salió, otra ejecución lo tiene, o es incierto): NO se reenvía. */
  | { tipo: 'omitido'; motivo: Exclude<ReservaSalida, 'RESERVADO'> }
  | { tipo: 'fallido'; clase: ClaseFallo; error: string };

/** Nunca incluye el cuerpo ni el número en el error: es dato personal. */
export async function enviarUnaVez(
  almacen: AlmacenSalidas, clave: string, token: string, enviar: () => Promise<EnvioMeta>,
): Promise<DesenlaceEnvio> {
  const reserva = await almacen.reservar(clave, token); // si falla, lanza: sin reserva no hay envío
  if (reserva !== 'RESERVADO') return { tipo: 'omitido', motivo: reserva };
  let r: EnvioMeta;
  try {
    r = await enviar();
  } catch {
    // La llamada pudo llegar: incierto, nunca «falló».
    await almacen.registrar(clave, token, { estado: 'INCIERTO', clase: 'INCIERTO' }).catch(() => false);
    return { tipo: 'fallido', clase: 'INCIERTO', error: 'excepción al enviar' };
  }
  if (r.ok) {
    await almacen.registrar(clave, token, { estado: 'ENVIADO', providerId: r.id || null }).catch(() => false);
    return { tipo: 'enviado', id: r.id };
  }
  // Sin clase = no se sabe si Meta lo aceptó.
  const clase: ClaseFallo = r.clase ?? 'INCIERTO';
  await almacen.registrar(clave, token, clase === 'INCIERTO' ? { estado: 'INCIERTO', clase } : { estado: 'FALLIDO', clase }).catch(() => false);
  return { tipo: 'fallido', clase, error: r.error };
}
