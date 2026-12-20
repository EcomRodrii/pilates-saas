// Reserva del WhatsApp de «Enviarle el mensaje» (ejecutarContactoSocia, lib/inngest/decision.ts).
//
// Meta no ofrece idempotencia: si el paso de Inngest muere DESPUÉS de que Meta acepte el mensaje y ANTES de
// devolver su resultado, el reintento del paso mandaba el WhatsApp otra vez a la clienta (y costaba otra
// conversación). Aquí la fila de la recomendación hace de reserva, con la misma regla que las campañas
// (lib/marketing/campana-reserva.ts): quien la obtiene es el único que llama a Meta; todo lo demás, incluido un
// reintento tras una caída o un timeout, se queda en INCIERTO y NO reenvía.
//
// La reserva vive en `recomendaciones.resultado.contacto` (columna que ya existe: sin migración). Se toma con un
// UPDATE condicionado a `estado = 'APROBADA'` y `resultado IS NULL`, que es atómico en Postgres: de N intentos
// simultáneos solo uno actualiza la fila. Al cerrar la recomendación, `resultado` se sustituye por lo que pasó.
//
// Puro salvo `almacenContactoSupabase`, que recibe el cliente: corre con `node --test`.
import type { ClaseFallo } from '@/lib/marketing/clasificar-fallo';

export type EstadoContacto = 'RESERVADO' | 'ENVIADO' | 'FALLIDO' | 'INCIERTO';

export interface ContactoWhatsApp {
  canal: 'WHATSAPP';
  estado: EstadoContacto;
  /** Quien tomó la reserva: solo él puede anotar el resultado. */
  token: string;
  en: string;
}

export interface AlmacenContacto {
  /** Atómico. `null` si la tomó este token; si no, lo que ya había. Lanza si la base de datos falla (aún no se ha enviado nada). */
  reservar(token: string): Promise<null | ContactoWhatsApp>;
  /** Solo si `token` es el de la reserva. Devuelve si se anotó. */
  marcar(token: string, estado: EstadoContacto): Promise<boolean>;
}

/**
 * Corte del despliegue de esta reserva. Una recomendación APROBADA ANTES de este instante y sin marca de contacto pudo
 * tener ya su WhatsApp enviado por el código anterior (que no dejaba rastro): si su paso se reintenta ahora, enviar de
 * nuevo podría duplicarlo. Se trata como INCIERTO. Hay que fijarlo al instante del despliegue y retirarlo cuando ya no
 * queden ejecuciones anteriores en vuelo (más que el máximo de reintentos de Inngest). Falsos INCIERTO, nunca duplicados.
 */
export const CORTE_RESERVA_CONTACTO = '2026-12-20T22:30:00.000Z';

export function aprobadaAntesDelCorte(resueltoEn: string | null | undefined, corte: string = CORTE_RESERVA_CONTACTO): boolean {
  const t = resueltoEn ? Date.parse(resueltoEn) : NaN;
  // Sin fecha legible, lo prudente es no enviar.
  return Number.isNaN(t) || t < Date.parse(corte);
}

export type ResultadoContacto = 'ENVIADO' | 'RECHAZADO' | 'INCIERTO';

type RespuestaMeta = { ok: true } | { ok: false; clase?: ClaseFallo };

/**
 * Manda el WhatsApp como mucho UNA vez por recomendación.
 *  · ENVIADO   — Meta lo aceptó (ahora o en un intento anterior).
 *  · RECHAZADO — Meta lo rechazó sin duda (nunca salió): se puede tratar por otro canal.
 *  · INCIERTO  — pudo salir y no se sabe (timeout, 5xx, caída del proceso): NO se reenvía ni se cambia de canal.
 */
export async function contactarWhatsAppUnaVez(a: {
  almacen: AlmacenContacto;
  token: string;
  enviar: () => Promise<RespuestaMeta>;
  /** Aprobada antes del corte y sin marca: pudo enviarse ya con el código anterior. No se envía; queda INCIERTO. */
  sinMarcaEsIncierto?: boolean;
  /** Para que un fallo al anotar no pase en silencio (Sentry). */
  avisarFalloAnotar?: (estado: EstadoContacto) => void;
}): Promise<ResultadoContacto> {
  const previo = await a.almacen.reservar(a.token);
  if (previo) {
    if (previo.estado === 'ENVIADO') return 'ENVIADO';
    if (previo.estado === 'FALLIDO') return 'RECHAZADO';
    return 'INCIERTO'; // RESERVADO (otro intento en curso o muerto a mitad) o INCIERTO
  }

  const anotar = async (estado: EstadoContacto) => {
    try { if (!(await a.almacen.marcar(a.token, estado))) a.avisarFalloAnotar?.(estado); }
    catch { a.avisarFalloAnotar?.(estado); }
  };

  if (a.sinMarcaEsIncierto) { await anotar('INCIERTO'); return 'INCIERTO'; }

  let r: RespuestaMeta;
  try { r = await a.enviar(); }
  catch { await anotar('INCIERTO'); return 'INCIERTO'; } // sin respuesta: pudo llegar a Meta
  if (r.ok) { await anotar('ENVIADO'); return 'ENVIADO'; }
  // Solo un rechazo claro (4xx de Meta, ritmo, ni se pudo conectar) permite seguir por otro canal.
  if (r.clase === 'DEFINITIVO' || r.clase === 'RECUPERABLE') { await anotar('FALLIDO'); return 'RECHAZADO'; }
  await anotar('INCIERTO');
  return 'INCIERTO';
}

// Subconjunto del cliente de Supabase que usa el almacén (permite una prueba contra la base local de CI).
export interface ClienteContacto {
  from(tabla: 'recomendaciones'): {
    update(valores: Record<string, unknown>): ConsultaRecomendaciones;
    select(columnas: string): ConsultaRecomendaciones;
  };
}
interface ConsultaRecomendaciones extends PromiseLike<{ data: unknown; error: { message: string } | null }> {
  eq(columna: string, valor: string): ConsultaRecomendaciones;
  is(columna: string, valor: null): ConsultaRecomendaciones;
  select(columnas: string): ConsultaRecomendaciones;
  maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export function almacenContactoSupabase(db: ClienteContacto, recomendacionId: string, studioId: string): AlmacenContacto {
  const tabla = () => db.from('recomendaciones');
  return {
    async reservar(token) {
      const contacto: ContactoWhatsApp = { canal: 'WHATSAPP', estado: 'RESERVADO', token, en: new Date().toISOString() };
      const { data, error } = await tabla()
        .update({ resultado: { contacto } })
        .eq('id', recomendacionId).eq('studio_id', studioId).eq('estado', 'APROBADA').is('resultado', null)
        .select('id').maybeSingle();
      if (error) throw new Error(`reserva del contacto: ${error.message}`);
      if (data) return null;
      const { data: fila, error: e2 } = await tabla().select('resultado').eq('id', recomendacionId).eq('studio_id', studioId).maybeSingle();
      if (e2) throw new Error(`reserva del contacto: ${e2.message}`);
      const previo = ((fila as { resultado?: unknown } | null)?.resultado as { contacto?: ContactoWhatsApp } | null | undefined)?.contacto;
      // Sin reserva reconocible (la recomendación ya no está APROBADA o tiene otro resultado): no se envía.
      return previo ?? { canal: 'WHATSAPP', estado: 'INCIERTO', token: '', en: '' };
    },
    async marcar(token, estado) {
      const { data, error } = await tabla()
        .update({ resultado: { contacto: { canal: 'WHATSAPP', estado, token, en: new Date().toISOString() } } })
        .eq('id', recomendacionId).eq('studio_id', studioId).eq('resultado->contacto->>token', token)
        .select('id').maybeSingle();
      if (error) throw new Error(`anotar el contacto: ${error.message}`);
      return !!data;
    },
  };
}
