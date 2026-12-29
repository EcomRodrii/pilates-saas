'use client';

// Fase 3 (Booking Engine — Checkout embebido): punto de entrada "comprar un
// plan/bono" dentro del widget (Modo B). Antes de esta fase no existía
// ninguna superficie para esto en Modo B — el checkout embebido (mecanismo
// de pago) necesitaba un sitio desde el que invocarse, así que esta lista es
// la pieza mínima que lo hace alcanzable, no una decisión de diseño aparte.
import { useRef, useState } from 'react';
import type { ModoTokens } from '@/lib/portal-modo';
import type { PlanTarifa } from '@/lib/types';
import type { ResultadoEscritura } from '@/lib/errores';
import { sans, radius } from '@/lib/reservar-publico-tokens';
import { semantic } from '@/lib/portal-tokens';
import { CheckoutEmbebido } from './checkout-embebido';
import { CasillaLegal, type TextosLegales } from './casilla-legal';
import { bizumPermitidoPara } from '@/lib/billing/bizum-permitido';
import type { ResultadoEspera } from '@/lib/student/comprar';
import { CuotaAgotada } from '@/components/reservar/cuota-agotada';

type EstadoCompra =
  | { fase: 'lista' }
  | { fase: 'creando'; planId: string }
  /** `total`: lo que cobra Stripe (con matrícula o código), dicho por el servidor. */
  | { fase: 'pagando'; plan: PlanTarifa; clientSecret: string; total?: number; cuotaFrase?: string | null }
  | { fase: 'exito'; plan: PlanTarifa; enProceso: boolean };

// Fuera del componente: con identidad estable, React solo lo llama cuando el aviso aparece.
function traerALaVista(el: HTMLElement | null) {
  el?.scrollIntoView({ block: 'nearest' });
}

export function ListaPlanes({
  t, planes, socioId, publishableKey, stripeAccountId, textosLegales,
  onCrearIntento, onBizum, onAvisar, onCerrar, onComprado, onIniciarSesion, faltanDatos, origenTentare,
}: {
  t: ModoTokens;
  planes: PlanTarifa[];
  /** `null` = sin sesión — el botón "Comprar" pide iniciar sesión primero. */
  socioId: string | null;
  publishableKey: string;
  stripeAccountId: string | null;
  /** Lo que hay que aceptar antes de comprar. `null` = el estudio no ha mandado textos. */
  textosLegales: TextosLegales | null;
  onCrearIntento: (plan: PlanTarifa, pagoAnterior: string | undefined, aceptaCondiciones: boolean) => Promise<(ResultadoEscritura & { datos?: unknown; codigo?: string }) | undefined>;
  onBizum: (plan: PlanTarifa, aceptaCondiciones: boolean, pagoAnterior: string) => Promise<ResultadoEscritura | undefined>;
  /** Apuntarse a la espera de una cuota completa. */
  onAvisar?: (plan: PlanTarifa) => Promise<ResultadoEspera>;
  onCerrar: () => void;
  /** Refresca bonos/suscripciones tras una compra confirmada. */
  onComprado?: () => void;
  onIniciarSesion?: () => void;
  /** Con sesión pero sin ficha en el estudio: le faltan sus datos, no iniciar sesión. */
  faltanDatos?: boolean;
  /** El origen de Tentare (la página es la web del estudio): de ahí sale la letra del pago. */
  origenTentare?: string;
}) {
  const [estado, setEstado] = useState<EstadoCompra>({ fase: 'lista' });
  const [error, setError] = useState<{ planId: string; texto: string } | null>(null);
  // Se acepta antes de crear el cobro, una vez para toda la lista: el servidor lo exige y lo sella al crearlo.
  const [acepta, setAcepta] = useState(false);
  // El cobro que Stripe dio por cerrado: el siguiente intento del plan lo manda y el servidor mira si ya se pagó.
  const cobroCerrado = useRef<{ planId: string; clientSecret: string } | null>(null);
  // La «clase de prueba» no se vende aquí: solo junto a una clase, en su vista
  // (lib/billing/clase-prueba.ts). Listarla prometería algo que el servidor rechaza.
  const activos = planes.filter(p => p.activo && p.esPrueba !== true);

  const configuracionIncompleta = !publishableKey || !stripeAccountId;

  async function comprar(plan: PlanTarifa) {
    if (!socioId) return; // el caller gatea esto con el login; defensa en profundidad
    // Sin esto, `onCrearIntento` crearía un PaymentIntent real que nadie podría
    // confirmar nunca (el paso de pago no monta sin publishableKey/cuenta
    // Connect) — se corta ANTES de cobrar nada, con un mensaje claro, en vez
    // de dejar que la compra caiga en un estado silencioso sin explicación.
    if (configuracionIncompleta) {
      setError({ planId: plan.id, texto: 'La compra online no está disponible ahora mismo en este estudio.' });
      return;
    }
    if (textosLegales && !acepta) {
      setError({ planId: plan.id, texto: 'Antes de comprar, marca arriba que aceptas las condiciones y la política de privacidad del estudio.' });
      return;
    }
    setError(null);
    setEstado({ fase: 'creando', planId: plan.id });
    const r = await onCrearIntento(plan, cobroCerrado.current?.planId === plan.id ? cobroCerrado.current.clientSecret : undefined, acepta);
    if (!r || !r.ok) {
      // Ya se lo ha dicho: si vuelve a pulsar «Comprar» es otra compra, a propósito.
      if (r?.codigo === 'ya-pagado') cobroCerrado.current = null;
      setError({ planId: plan.id, texto: (r && !r.ok && r.error) || 'No se ha podido iniciar la compra.' });
      setEstado({ fase: 'lista' });
      return;
    }
    const clientSecret = (r.datos as { clientSecret?: string } | null)?.clientSecret;
    if (!clientSecret) {
      setError({ planId: plan.id, texto: 'No se ha podido iniciar la compra.' });
      setEstado({ fase: 'lista' });
      return;
    }
    // El botón dice lo que se cobra: antes decía `plan.precio` y el cargo llevaba
    // además la matrícula de la primera vez (o un código aplicado).
    cobroCerrado.current = null;
    const total = (r.datos as { total?: unknown } | null)?.total;
    const cuotaFrase = (r.datos as { cuotaFrase?: unknown } | null)?.cuotaFrase;
    setEstado({ fase: 'pagando', plan, clientSecret, total: typeof total === 'number' && Number.isFinite(total) ? total : undefined, cuotaFrase: typeof cuotaFrase === 'string' ? cuotaFrase : null });
  }

  // Si sale bien, la página se va a Stripe. Si no, hay que decir por qué: puede ser que el pago con tarjeta ya esté hecho.
  async function pagarConBizum(plan: PlanTarifa, clientSecret: string) {
    const r = await onBizum(plan, acepta, clientSecret);
    if (!r || r.ok) return;
    cobroCerrado.current = { planId: plan.id, clientSecret };
    setError({ planId: plan.id, texto: r.error || 'No se ha podido iniciar el pago.' });
    setEstado({ fase: 'lista' });
  }

  if (estado.fase === 'exito') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontFamily: sans, textAlign: 'center', padding: '12px 0' }}>
        {/* Stripe ha aceptado el pago; lo comprado lo entrega el servidor después. Nunca «ya está activo» desde aquí. */}
        <p role="status" style={{ fontSize: 16, fontWeight: 800, color: t.ink }}>{estado.enProceso ? 'Pago en proceso' : 'Pago recibido'}</p>
        <p style={{ fontSize: 13, color: t.muted }}>
          {estado.enProceso
            ? `Tu banco todavía no lo ha confirmado. ${estado.plan.nombre} aparecerá en tu cuenta cuando lo confirme: no vuelvas a pagar.`
            : `En unos momentos verás ${estado.plan.nombre} en tu cuenta. Si no aparece, escribe al estudio: no vuelvas a pagar.`}
        </p>
        <button type="button" onClick={onCerrar} style={{
          width: '100%', height: 44, borderRadius: radius.pillBtnSm, border: 'none', fontSize: 13.5, fontWeight: 800,
          background: 'var(--portal-brand)', color: 'var(--portal-brand-foreground)', cursor: 'pointer',
        }}>
          Cerrar
        </button>
      </div>
    );
  }

  if (estado.fase === 'pagando' && publishableKey && stripeAccountId) {
    return (
      <CheckoutEmbebido
        t={t} plan={estado.plan} clientSecret={estado.clientSecret} importeTotal={estado.total} cuotaFrase={estado.cuotaFrase}
        publishableKey={publishableKey} stripeAccountId={stripeAccountId}
        onExito={({ enProceso }) => { setEstado({ fase: 'exito', plan: estado.plan, enProceso }); onComprado?.(); }}
        onPagoCerrado={() => {
          cobroCerrado.current = { planId: estado.plan.id, clientSecret: estado.clientSecret };
          setError({ planId: estado.plan.id, texto: 'El pago anterior se cerró antes de terminar, quizá porque empezaste otro en otra pantalla, y con él no se te ha cobrado nada. Si llegaste a pagar en la otra, no pagues aquí: revisa antes tus bonos y planes.' });
          setEstado({ fase: 'lista' });
        }}
        onBizum={bizumPermitidoPara(estado.plan.tipo) ? () => void pagarConBizum(estado.plan, estado.clientSecret) : undefined}
        onCerrar={() => setEstado({ fase: 'lista' })}
        origenTentare={origenTentare}
      />
    );
  }

  // Con la lista larga, un aviso arriba del todo no se veía y «Comprar» parecía no hacer nada.
  const aviso = error && (
    <p role="alert" ref={traerALaVista} style={{ fontSize: 12.5, color: semantic.warning.text, background: semantic.warning.soft, padding: '10px 12px', borderRadius: radius.cardSmall, marginTop: 10 }}>{error.texto}</p>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, fontFamily: sans }}>
      <h2 style={{ fontSize: 20, color: t.ink, fontWeight: 800 }}>Planes y bonos</h2>
      {!socioId && (
        <p style={{ fontSize: 12.5, color: t.muted }}>
          {onIniciarSesion ? (
            <button type="button" onClick={onIniciarSesion} style={{ background: 'none', border: 'none', color: 'var(--portal-brand)', fontSize: 12.5, cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3, padding: 0 }}>
              {faltanDatos ? 'Completa tus datos' : 'Inicia sesión'}
            </button>
          ) : faltanDatos ? 'Completa tus datos' : 'Inicia sesión'} para comprar un plan.
        </p>
      )}
      {/* Arriba solo si su plan ya no está en la lista: si no, va junto al botón que se pulsó. */}
      {error && !activos.some(p => p.id === error.planId) && aviso}
      {activos.length === 0 ? (
        <p style={{ fontSize: 13, color: t.muted, textAlign: 'center', padding: '24px 0' }}>No hay planes disponibles ahora mismo.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {textosLegales && socioId && !configuracionIncompleta && (
            <div>
              <CasillaLegal t={t} textos={textosLegales} acepta={acepta} onCambio={(v) => { setAcepta(v); if (v) setError(null); }} />
            </div>
          )}
          {activos.map(plan => (
            <div key={plan.id} style={{ border: `1px solid ${t.line}`, borderRadius: radius.card, padding: 14, background: t.surface }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
                <p style={{ fontSize: 14, fontWeight: 800, color: t.ink }}>{plan.nombre}</p>
                <p style={{ fontSize: 14, fontWeight: 800, color: t.ink }}>{plan.precio} €</p>
              </div>
              {plan.descripcion && <p style={{ fontSize: 12, color: t.muted, marginTop: 4 }}>{plan.descripcion}</p>}
              {plan.agotada ? <CuotaAgotada conEspera={plan.conEspera} onAvisar={socioId && onAvisar ? () => onAvisar(plan) : undefined} /> : (
              <button
                type="button"
                disabled={!socioId || estado.fase === 'creando' || configuracionIncompleta}
                onClick={() => comprar(plan)}
                style={{
                  width: '100%', height: 40, borderRadius: radius.pillBtnXs, border: 'none', marginTop: 10,
                  fontSize: 12.5, fontWeight: 800, background: 'var(--portal-brand)', color: 'var(--portal-brand-foreground)',
                  cursor: (!socioId || estado.fase === 'creando' || configuracionIncompleta) ? 'default' : 'pointer',
                  opacity: (!socioId || estado.fase === 'creando' || configuracionIncompleta) ? 0.5 : 1,
                }}
              >
                {estado.fase === 'creando' && estado.planId === plan.id ? 'Un momento…' : 'Comprar'}
              </button>
              )}
              {error?.planId === plan.id && aviso}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
