import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import type { SupabaseClient } from '@supabase/supabase-js';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { comprobarModoStripe } from '@/lib/billing/modo-stripe';
import { suscripcionQueManda } from '@/lib/billing/suscripcion-que-manda';

// Lo común de las rutas de «Mi suscripción»: solo la propietaria, Stripe configurado y en un modo
// coherente, y de quién es la suscripción (la del estudio o la de su cadena).

export interface Contexto {
  admin: SupabaseClient;
  stripe: Stripe;
  studioId: string;
  subscriptionId: string;
  customerId: string;
  esCadena: boolean;
  cadenaId: string | null;
  /** Quien pide contrató la cadena. */
  titularCadena: boolean;
  /** La suscripción es de una cadena que contrató otra persona: ni su tarjeta ni sus facturas. */
  cadenaDeOtro: boolean;
  /** Email de la cuenta que pide: a quién se le escribe. */
  email: string | null;
}

export type ResultadoContexto = { ok: true; ctx: Contexto } | { ok: false; respuesta: Response };

const fallo = (error: string, status: number): ResultadoContexto => ({ ok: false, respuesta: NextResponse.json({ error }, { status }) });

export async function cargarContexto(
  req: NextRequest, nombreLimite: string, opciones: { max: number; cobra: boolean },
): Promise<ResultadoContexto> {
  const limited = await enforceRateLimit(req, nombreLimite, { max: opciones.max, windowSeconds: 60 });
  if (limited) return { ok: false, respuesta: limited };
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_test_XXXX')) return fallo('Stripe no configurado', 503);
  if (opciones.cobra) {
    const modo = comprobarModoStripe();
    if (!modo.puedeCobrar) return fallo(modo.motivo ?? 'Stripe no está listo para cobrar en este entorno.', 503);
  }
  const admin = getSupabaseAdmin();
  if (!admin) return fallo('Servidor no configurado', 503);
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return fallo('No autorizado', 401);
  if (sesion.rol !== 'PROPIETARIO') return fallo('Solo el propietario puede gestionar la suscripción', 403);

  const { data: estudio, error } = await admin.from('studios')
    .select('id, cadena_id, subscription_id, stripe_customer_id').eq('id', sesion.studioId).maybeSingle();
  if (error) return fallo('No se ha podido leer tu suscripción. Vuelve a intentarlo.', 500);
  if (!estudio) return fallo('Estudio no encontrado', 404);

  let cadena: { subscription_id: string | null; stripe_customer_id: string | null; subscription_status: string | null; owner_auth_user_id: string | null } | null = null;
  if (estudio.cadena_id) {
    const r = await admin.from('cadenas').select('subscription_id, stripe_customer_id, subscription_status, owner_auth_user_id').eq('id', estudio.cadena_id as string).maybeSingle();
    if (r.error) return fallo('No se ha podido leer tu suscripción. Vuelve a intentarlo.', 500);
    cadena = r.data;
  }
  const { subscriptionId, customerId, esCadena } = suscripcionQueManda(
    { subscriptionId: (estudio.subscription_id as string | null) ?? null, customerId: (estudio.stripe_customer_id as string | null) ?? null },
    cadena && { subscriptionId: cadena.subscription_id, customerId: cadena.stripe_customer_id, estado: cadena.subscription_status },
  );
  if (!subscriptionId || !customerId) return fallo('Este estudio aún no tiene suscripción.', 409);
  return {
    ok: true,
    ctx: { admin, stripe: new Stripe(key, { apiVersion: '2026-06-24.dahlia' }), studioId: sesion.studioId, subscriptionId, customerId, esCadena,
      cadenaId: (estudio.cadena_id as string | null) ?? null, titularCadena: esCadena && cadena?.owner_auth_user_id === sesion.userId,
      cadenaDeOtro: esCadena && !!cadena?.owner_auth_user_id && cadena.owner_auth_user_id !== sesion.userId,
      email: sesion.email ?? null },
  };
}

// La lectura y las operaciones viven en `operaciones.ts` (sin Next, para probarlas con un Stripe falso).
export { accionesDe, isoDe, leerSuscripcion } from './operaciones.ts';
