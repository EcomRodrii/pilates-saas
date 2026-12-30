// Constancia DURABLE de cada correo de valoración, en `webhook_events` (sin migración; la purga solo borra
// `completado` y el reprocesador de Stripe solo mira `connect:evt_…`). Se abre ANTES de enviar y se cierra al
// confirmar: lo que quede `fallido` es la lista por conciliar, haya o no llegado el aviso a Sentry.
// Resolver una fila NUNCA reenvía.
type Admin = NonNullable<ReturnType<typeof import('@/lib/db/supabase-admin').getSupabaseAdmin>>;

export const claveEnvio = (sesionId: string, socioId: string) => `valoracion:${sesionId}:${socioId}`;

export type TipoEnvio =
  | 'valoracion-sin-confirmar' | 'valoracion-por-conciliar'            // abiertas (`fallido`)
  | 'valoracion-enviada' | 'valoracion-no-enviada'                     // cerradas (`completado`)
  | 'valoracion-resuelta-enviada' | 'valoracion-resuelta-no-enviada';
const ABIERTAS: TipoEnvio[] = ['valoracion-sin-confirmar', 'valoracion-por-conciliar'];
const estadoDe = (tipo: TipoEnvio) => (ABIERTAS.includes(tipo) ? 'fallido' : 'completado');
/** Antes de esto una fila `sin-confirmar` puede estar todavía reintentándose sola. */
const EN_CURSO_MS = 24 * 3600_000;

export async function leerEnvio(admin: Admin, clave: string): Promise<TipoEnvio | null> {
  const { data, error } = await admin.from('webhook_events').select('tipo').eq('id', clave).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.tipo as TipoEnvio | undefined) ?? null;
}

/** Deja la fila en `tipo`. Lanza si no queda escrita: sin constancia no se envía ni se da por resuelto. */
export async function anotarEnvio(admin: Admin, clave: string, tipo: TipoEnvio): Promise<void> {
  const fila = { tipo, estado: estadoDe(tipo) };
  const { error } = await admin.from('webhook_events').insert({ id: clave, ...fila });
  if (!error) return;
  if (error.code !== '23505') throw new Error(error.message);
  const cambio = await admin.from('webhook_events').update(fila).eq('id', clave).select('id');
  if (cambio.error) throw new Error(cambio.error.message);
  if (!cambio.data?.length) throw new Error('No se pudo anotar el envío');
}

export async function enviosPorConciliar(admin: Admin, ahoraMs: number = Date.now()): Promise<{ clave: string; tipo: TipoEnvio; desde: string }[]> {
  const { data, error } = await admin.from('webhook_events').select('id, tipo, recibido_en')
    .in('tipo', ABIERTAS).eq('estado', 'fallido').order('recibido_en').limit(500);
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter(f => f.tipo === 'valoracion-por-conciliar' || ahoraMs - Date.parse(f.recibido_en as string) >= EN_CURSO_MS)
    .map(f => ({ clave: f.id as string, tipo: f.tipo as TipoEnvio, desde: f.recibido_en as string }));
}

/** Lo que una persona comprobó en Resend. Solo cierra una fila abierta; `false` si no la había. */
export async function resolverEnvio(admin: Admin, clave: string, resultado: 'enviado' | 'no_enviado'): Promise<boolean> {
  const tipo: TipoEnvio = resultado === 'enviado' ? 'valoracion-resuelta-enviada' : 'valoracion-resuelta-no-enviada';
  const { data, error } = await admin.from('webhook_events')
    .update({ tipo, estado: estadoDe(tipo) }).eq('id', clave).eq('estado', 'fallido').in('tipo', ABIERTAS).select('id');
  if (error) throw new Error(error.message);
  return !!data?.length;
}
