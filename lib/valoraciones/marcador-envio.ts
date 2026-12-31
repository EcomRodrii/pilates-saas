// Constancia DURABLE de cada correo de valoración, en `webhook_events` (sin migración; la purga solo borra
// `completado` y el reprocesador de Stripe solo mira `connect:evt_…`). Se abre ANTES de enviar y se cierra al
// confirmar: lo que quede `fallido` es la lista por conciliar, haya o no llegado el aviso a Sentry.
// Resolver una fila NUNCA reenvía.
import { randomInt } from 'node:crypto';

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

/**
 * Desde qué estados se puede pasar a cada uno. Se exige en el propio UPDATE, así que una ejecución atrasada no pisa
 * lo que cerró otra: `enviada` y las resueltas a mano no se mueven, y lo que está por conciliar solo lo cierra una
 * confirmación de Resend o una persona.
 */
const DESDE = {
  'valoracion-sin-confirmar': ['valoracion-sin-confirmar', 'valoracion-no-enviada'],
  'valoracion-por-conciliar': ['valoracion-sin-confirmar', 'valoracion-no-enviada'],
  'valoracion-enviada': ['valoracion-sin-confirmar', 'valoracion-por-conciliar', 'valoracion-no-enviada'],
} satisfies Partial<Record<TipoEnvio, TipoEnvio[]>>;

/**
 * Intenta dejar la fila en `tipo` y devuelve en qué estado está DE VERDAD. Lanza si no se puede saber. Solo
 * `por-conciliar` crea fila: un cierre tardío no resucita lo que purgó una supresión.
 */
export async function anotarEnvio(admin: Admin, clave: string, tipo: keyof typeof DESDE): Promise<TipoEnvio> {
  const fila = { tipo, estado: estadoDe(tipo) };
  if (ABIERTAS.includes(tipo)) {
    const { error } = await admin.from('webhook_events').insert({ id: clave, ...fila });
    if (!error) return tipo;
    if (error.code !== '23505') throw new Error(error.message);
  }
  const cambio = await admin.from('webhook_events').update(fila).eq('id', clave).in('tipo', DESDE[tipo]).select('id');
  if (cambio.error) throw new Error(cambio.error.message);
  if (cambio.data?.length) return tipo;
  const actual = await leerEnvio(admin, clave);
  if (actual) return actual;
  if (ABIERTAS.includes(tipo)) throw new Error('No se pudo anotar el envío');
  return tipo;
}

/**
 * Abre la fila antes de enviar. `marca` es la posesión: la recibe solo quien la crea o la reabre, y deja de valer en
 * cuanto otro se suma (su UPDATE cambia `reclamado_en`). Sin ella no se puede dar el envío por no hecho. Sin fila
 * abierta (`tipo` ya cerrado) no se envía.
 */
export async function abrirEnvio(admin: Admin, clave: string): Promise<{ tipo: TipoEnvio; marca: string | null }> {
  const tipo: TipoEnvio = 'valoracion-sin-confirmar';
  // Con microsegundos al azar para que dos del mismo milisegundo no compartan marca.
  const marca = new Date().toISOString().replace('Z', `${String(randomInt(1000)).padStart(3, '0')}Z`);
  const fila = { tipo, estado: estadoDe(tipo), reclamado_en: marca };
  const { error } = await admin.from('webhook_events').insert({ id: clave, ...fila });
  if (!error) return { tipo, marca };
  if (error.code !== '23505') throw new Error(error.message);
  // Varias vueltas: entre un UPDATE y el siguiente la fila puede pasar de «sin confirmar» a «no enviada».
  for (let vuelta = 0; vuelta < 5; vuelta++) {
    // Al reabrir o sumarse, la antigüedad cuenta desde este intento.
    const cambios = { ...fila, recibido_en: new Date().toISOString() };
    const reabierta = await admin.from('webhook_events').update(cambios).eq('id', clave).eq('tipo', 'valoracion-no-enviada').select('id');
    if (reabierta.error) throw new Error(reabierta.error.message);
    if (reabierta.data?.length) return { tipo, marca };
    const sumada = await admin.from('webhook_events').update(cambios).eq('id', clave).eq('tipo', tipo).select('id');
    if (sumada.error) throw new Error(sumada.error.message);
    if (sumada.data?.length) return { tipo, marca: null };
    const actual = await leerEnvio(admin, clave);
    if (actual && actual !== 'valoracion-no-enviada' && actual !== tipo) return { tipo: actual, marca: null };
  }
  throw new Error('No se pudo abrir la constancia del envío');
}

/** Solo si la fila sigue siendo de quien la abrió: la condición va en el propio UPDATE. */
export async function cerrarNoEnviada(admin: Admin, clave: string, marca: string): Promise<boolean> {
  const tipo: TipoEnvio = 'valoracion-no-enviada';
  const { data, error } = await admin.from('webhook_events').update({ tipo, estado: estadoDe(tipo) })
    .eq('id', clave).eq('tipo', 'valoracion-sin-confirmar').eq('reclamado_en', marca).select('id');
  if (error) throw new Error(error.message);
  return !!data?.length;
}

const PAGINA = 500;

export async function enviosPorConciliar(admin: Admin, ahoraMs: number = Date.now()): Promise<{ clave: string; tipo: TipoEnvio; desde: string }[]> {
  const todas: { clave: string; tipo: TipoEnvio; desde: string }[] = [];
  // Por clave y no por posición: resolver filas mientras se pagina no hace saltarse ninguna.
  for (let tras = ''; ;) {
    const { data, error } = await admin.from('webhook_events').select('id, tipo, recibido_en')
      .in('tipo', ABIERTAS).eq('estado', 'fallido').gt('id', tras).order('id').limit(PAGINA);
    if (error) throw new Error(error.message);
    const filas = data ?? [];
    todas.push(...filas.map(f => ({ clave: f.id as string, tipo: f.tipo as TipoEnvio, desde: f.recibido_en as string })));
    if (filas.length < PAGINA) break;
    tras = filas[filas.length - 1].id as string;
  }
  return todas
    .filter(f => f.tipo === 'valoracion-por-conciliar' || ahoraMs - Date.parse(f.desde) >= EN_CURSO_MS)
    .sort((a, b) => Date.parse(a.desde) - Date.parse(b.desde));
}

/** Lo que una persona comprobó en Resend. Solo cierra una fila abierta que ya nadie esté intentando. */
export async function resolverEnvio(admin: Admin, clave: string, resultado: 'enviado' | 'no_enviado'): Promise<boolean> {
  const tipo: TipoEnvio = resultado === 'enviado' ? 'valoracion-resuelta-enviada' : 'valoracion-resuelta-no-enviada';
  const abierta = () => admin.from('webhook_events').update({ tipo, estado: estadoDe(tipo) }).eq('id', clave).eq('estado', 'fallido');
  const dudosa = await abierta().eq('tipo', 'valoracion-por-conciliar').select('id');
  if (dudosa.error) throw new Error(dudosa.error.message);
  if (dudosa.data?.length) return true;
  const vieja = await abierta().eq('tipo', 'valoracion-sin-confirmar')
    .lt('recibido_en', new Date(Date.now() - EN_CURSO_MS).toISOString()).select('id');
  if (vieja.error) throw new Error(vieja.error.message);
  return !!vieja.data?.length;
}

/** Supresión: la clave lleva el id de la clienta, así que sus filas se borran (a una suprimida ya no se le escribe). */
export async function purgarEnviosDeSocias(admin: Admin, socioIds: string[]): Promise<void> {
  for (let i = 0; i < socioIds.length; i += 20) {
    await Promise.all(socioIds.slice(i, i + 20).map(async id => {
      const { error } = await admin.from('webhook_events').delete().like('id', claveEnvio('%', id.replace(/[\\%_]/g, '\\$&')));
      if (error) throw new Error(error.message);
    }));
  }
}
