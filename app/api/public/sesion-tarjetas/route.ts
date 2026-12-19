import { NextRequest, NextResponse, after } from 'next/server';
import Stripe from 'stripe';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { enforceRateLimit, rateLimit } from '@/lib/rate-limit';
import { retryAfterSeconds, tooManyRequestsResponse } from '@/lib/rate-limit-core';
import { usuarioSupabaseConPaso } from '@/lib/auth-server';
import { CODIGO_SEGUNDO_PASO } from '@/lib/auth/doble-factor-reglas';
import { socioAutenticado } from '@/lib/db/supabase-data-admin';
import { comprobarModoStripe, comprobarParDeClaves } from '@/lib/billing/modo-stripe';
import { registrarDominiosWalletEstudio } from '@/lib/billing/dominios-wallets';
import { componentesSesionDeTarjetas, debeCrearSesionDeTarjetas } from '@/lib/billing/tarjetas-guardadas';

// Las tarjetas guardadas de la socia, a la vista en la pantalla «Reserva» ANTES de crear ningún cobro (es una sola
// pantalla). La misma regla que el cobro: solo la socia del TOKEN, con su Customer, y solo desde la app de Tentare.
// Aparte de `opciones-clase`, que es de solo lectura y no habla con Stripe. Aquí no se cobra nada:
// se abre una sesión de cliente de corta vida (y se asegura el dominio de Apple Pay del estudio). Sin ella se paga igual, escribiendo la tarjeta.

// Las cuentas que esta instancia ya ha dejado registradas para Apple Pay.
const conDominios = new Set<string>();

const nada = () => NextResponse.json({ sesionTarjetas: null }, { headers: { 'Cache-Control': 'no-store' } });
const error = (mensaje: string, status: number, codigo?: string) => NextResponse.json({ error: mensaje, ...(codigo ? { codigo } : {}) }, { status });

export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'sesion-tarjetas', { max: 30, windowSeconds: 60 });
  if (limited) return limited;

  const body = await req.json().catch(() => null) as { studioId?: string } | null;
  if (!body?.studioId) return error('Falta el estudio', 400);

  const r = await usuarioSupabaseConPaso(req);
  if (!r) return error('Tu sesión ha caducado.', 401);
  if (r.paso === 'doble_factor') return error('Falta el segundo paso de la verificación', 401, CODIGO_SEGUNDO_PASO);
  const socioId = await socioAutenticado(r.usuario.userId, body.studioId);
  if (!socioId) return error('No autorizado', 403);
  const porSocia = { max: 10, windowSeconds: 60 };
  const lim = await rateLimit(`sesion-tarjetas-socia:${socioId}`, porSocia);
  if (!lim.allowed) return tooManyRequestsResponse(retryAfterSeconds(lim.resetAt, porSocia.windowSeconds));

  const admin = getSupabaseAdmin();
  const key = process.env.STRIPE_SECRET_KEY;
  if (!admin || !key || !comprobarModoStripe().puedeCobrar || !comprobarParDeClaves().ok) return nada();
  const [{ data: studio }, { data: socio }] = await Promise.all([
    admin.from('studios').select('stripe_account_id').eq('id', body.studioId).maybeSingle(),
    admin.from('socios').select('stripe_customer_id').eq('id', socioId).eq('studio_id', body.studioId).maybeSingle(),
  ]);
  const cuenta = (studio?.stripe_account_id as string | null | undefined) ?? null;
  const customerId = (socio?.stripe_customer_id as string | null | undefined) ?? null;
  // Apple Pay solo sale si el dominio está registrado en la cuenta conectada, y los estudios que conectaron antes de
  // que se registrara solo no lo tienen. Idempotente, después de responder y sin poder tumbar el pago.
  if (cuenta && !conDominios.has(cuenta)) {
    after(async () => {
      const r = await registrarDominiosWalletEstudio(new Stripe(key), cuenta, []);
      if (r.every((d) => d.ok)) conDominios.add(cuenta);
    });
  }
  if (!cuenta || !debeCrearSesionDeTarjetas({
    socioPorToken: true, customerId, origin: req.headers.get('origin'), appUrl: process.env.NEXT_PUBLIC_APP_URL,
  })) return nada();
  try {
    const cs = await new Stripe(key).customerSessions.create(
      { customer: customerId!, components: componentesSesionDeTarjetas(undefined) },
      { stripeAccount: cuenta },
    );
    return NextResponse.json({ sesionTarjetas: cs.client_secret }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return nada();
  }
}
