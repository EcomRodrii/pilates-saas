// ─────────────────────────────────────────────────────────────────────────────
// Transición de la clave del plan (`checkout-plan` → `-v2`, 31-12-2026). Una página de Stripe abierta con la clave de
// antes sigue guardando su plaza (31 min): al reintentar, la base no la reconoce y contesta «agotado» o «ya tienes una
// cuota», cuando es la compra de la propia persona. Antes de apartar otra se cierra aquella y se suelta lo que retiene.
// Solo mira plazas vigentes: pasados 31 min del despliegue ya no hay ninguna con la clave de antes.
// ─────────────────────────────────────────────────────────────────────────────
import type { SupabaseClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';
import { quienPaga } from './clave-checkout-embebido.ts';
import { cerrarPagoOnlineAntesDeCobrarAMano, sesionNoExisteEnStripe } from './pago-online-al-cobrar-a-mano.ts';
import { soltarLoDeLaPaginaCaducada } from './pago-de-clase-servidor.ts';

export type PaginaDeAntes = { estado: 'libre' } | { estado: 'ya-pagada' } | { estado: 'sin-cerrar'; hasta: string };

export async function cerrarPaginaDeAntes(admin: SupabaseClient, stripe: Stripe, p: {
  cuenta: string; studioId: string; planId: string; sesionId: string | null;
  /** Demostrada por su sesión o por su enlace; sin ficha solo vale con `intento`, el secreto de su navegador. */
  socioId: string | null; correo: string | null; intento: string | null;
}): Promise<PaginaDeAntes> {
  if (!p.socioId && !p.intento) return { estado: 'libre' };
  const prefijo = `checkout-plan-${p.studioId}-${p.planId}-${quienPaga(p.socioId, p.correo)}-`;
  const opciones = { stripeAccount: p.cuenta };
  const consultar = (id: string) => stripe.checkout.sessions.retrieve(id, undefined, opciones);
  for (const tabla of ['tarifa_altas_plazas', 'launch_stage_plazas'] as const) {
    const { data, error } = await admin.from(tabla).select('clave, stripe_ref, expira_en')
      .eq('studio_id', p.studioId).eq('estado', 'RESERVADA').not('stripe_ref', 'is', null)
      // Vigentes: una vencida (o cobrada a falta de entregar, sin vencimiento) no es de esto, y su hora sería falsa.
      .gt('expira_en', new Date().toISOString()).limit(500);
    // Sin poder mirar, decide la reserva de la plaza, como antes.
    if (error) continue;
    for (const fila of (data ?? []) as { clave: string; stripe_ref: string; expira_en: string }[]) {
      if (!fila.clave.startsWith(prefijo) || !fila.stripe_ref.startsWith('cs_')) continue;
      if (!p.socioId && !fila.clave.endsWith(`-i${p.intento!.slice(0, 32)}`)) continue;
      try {
        const pagina = await consultar(fila.stripe_ref);
        // La de otra clase es otra compra: ni se cierra ni se toca.
        if ((pagina.metadata?.sesionId || null) !== p.sesionId) continue;
        const cierre = await cerrarPagoOnlineAntesDeCobrarAMano(pagina.id, {
          consultar, cerrar: (id) => stripe.checkout.sessions.expire(id, undefined, opciones),
        });
        if (cierre.tipo === 'YA_PAGADO') return { estado: 'ya-pagada' };
        if (cierre.tipo !== 'SEGUIR') return { estado: 'sin-cerrar', hasta: fila.expira_en };
        await soltarLoDeLaPaginaCaducada(admin, p.studioId, pagina);
      } catch (e) {
        // De una cuenta que ya no es la conectada: desde aquí no se puede pagar.
        if (sesionNoExisteEnStripe(e)) continue;
        return { estado: 'sin-cerrar', hasta: fila.expira_en };
      }
    }
  }
  return { estado: 'libre' };
}
