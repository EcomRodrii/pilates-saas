'use client';

import { useCondicionesAlAbrir } from '@/components/student/CondicionesPendientes';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Sheet } from '@/components/student/ui/Sheet';
import { Button } from '@/components/student/ui/Button';
import { CheckoutEmbebido } from '@/components/checkout-widget/checkout-embebido';
import { CasillaLegal } from '@/components/checkout-widget/casilla-legal';
import { tokensDePago } from '@/lib/student/tokens-pago';
import { apuntarseEnListaDeEspera, comprobarCodigo, iniciarCompra, comprarConBizum, clavePublicableStripe, YA_NO_SE_VENDE } from '@/lib/student/comprar';
import { avisoTotalBizum, codigoQueViaja } from '@/lib/billing/comprobacion-codigo';
import { euros, fechaLarga } from '@/lib/student/formato';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';
import { esperarCompraEntregada } from '@/lib/student/estado-compra';
import { resumenDeCompra, type CompraEntregada } from '@/lib/student/estado-compra-reglas';
import { esSuscripcion } from '@/lib/student/tienda';
import { bizumPermitidoPara } from '@/lib/billing/bizum-permitido';
import { nombrePeriodo } from '@/lib/bono-logic';
import type { PlanTarifa } from '@/lib/types';
import { Sello } from '@/components/student/ui/Sello';

// La compra, DENTRO de la app.
//
// ⚠️ Reutiliza `CheckoutEmbebido` tal cual — el mismo componente que cobra hoy
// en `/reservar`, con su Payment Element, su manejo de errores de Stripe y su
// `setup_future_usage`. No se reescribe nada de Stripe: solo se le entrega el
// `clientSecret` que emite `app/api/public/checkout-embebido`.
//
// ⚠️ El importe NO viaja desde aquí. Se manda `planId` y el servidor resuelve
// `plan.precio`. Lo que la alumna ve en la tarjeta sale de esa misma fila, así
// que la UI y el cobro no pueden divergir — que es el criterio que pediste.
//
// `MODO_TOKENS.dia` es la paleta clara del widget, que es la que encaja con el
// crema de esta app. No se inventa una traducción de tokens: se usa la que ya
// existe.

type Estado =
  | { fase: 'listo' }
  | { fase: 'preparando' }
  | { fase: 'pagando'; clientSecret: string; importe: number; descuento: number; matricula: number; total: number; customerSessionClientSecret: string | null; cuotaFrase: string | null; trasCobroCerrado?: boolean }
  | { fase: 'error'; mensaje: string; sesionCaducada?: boolean; cuotaCompleta?: boolean; sinReintento?: boolean }
  // Cuota completa y ya apuntada: no hay reserva de plaza ni cobro, solo un aviso cuando se libere.
  | { fase: 'en-espera'; posicion: number }
  // Stripe ha dicho que cobró; el bono lo entrega el SERVIDOR (webhook o
  // conciliador). Hasta que `estado-pago` no lo confirma, NO se dice «ya está».
  | { fase: 'confirmando'; enProceso: boolean }
  | { fase: 'hecho'; compra: CompraEntregada }
  // Se agotó la espera razonable: el pago está hecho, el bono llegará.
  | { fase: 'tarda'; enProceso: boolean };

export function HojaCompra({ textosLegales,
  plan, cobertura, studioId, socioId, socioEmail, stripeAccountId, onCerrar, onComprado, onSesionCaducada,
  onSegundoPaso, enlaceEstudio, paraClase, retirado = false, onNoDisponible,
}: {
  plan: PlanTarifa | null;
  /** Condiciones y privacidad del estudio, para poder leerlas ANTES de pagar. */
  textosLegales?: { politicaPrivacidad: string; terminosServicio: string } | null;
  /**
   * A qué tipos de clase está ACOTADO el plan («Solo para Reformer»), ya
   * resuelto a nombres por `coberturaProducto`. `null` = sirve para todas.
   * Se repite aquí, y no solo en la tarjeta de la tienda, porque esta es la
   * última pantalla antes de pagar: es donde tiene que estar lo que cambia
   * para qué sirve lo que se compra.
   */
  cobertura?: string | null;
  studioId: string;
  socioId: string | null;
  /** Solo para el fallback de Bizum (`comprarConBizum`) — `iniciarCompra` no lo necesita. */
  socioEmail: string | null;
  stripeAccountId: string | null;
  onCerrar: () => void;
  /** El servidor ha confirmado que lo comprado está: a Mi plan. */
  onComprado: () => void;
  onSesionCaducada: () => void;
  /** Le falta el segundo paso de la verificación (lo dice el servidor al confirmar). */
  onSegundoPaso?: () => void;
  /** Ya no se vende (se ha sabido con la hoja abierta). Solo cierra el paso si aún no ha empezado a pagar: lo empezado se respeta. */
  retirado?: boolean;
  /** El servidor dice que ya no se vende: la tienda de detrás está atrasada. */
  onNoDisponible?: () => void;
  /** Dónde escribir al estudio si la entrega tarda (la bandeja de mensajes). */
  enlaceEstudio?: string;
  /**
   * Se compra PARA una clase (`/comprar?para=`, P01): con el bono ya confirmado por el servidor, el botón principal
   * es volver a reservarla. Antes de esa confirmación no se ofrece (la reserva lo rechazaría «sin plan»).
   */
  paraClase?: { nombre: string; onReservar: () => void };
}) {
  useCondicionesAlAbrir(onCerrar);
  // Cada cosa con su palabra: una cuota no es «tu bono» (decisión del fundador, 6-oct-2026).
  const loQueCompra = plan?.tipo === 'MENSUAL' ? 'tu cuota' : plan?.tipo === 'PUNTUAL' ? 'tu clase suelta' : 'tu bono';
  // ⚠️ El padre TIENE que montar esto con `key={plan?.id}` (ver
  // app/portal/[slug]/comprar/page.tsx). Sin una key que cambie por plan,
  // React reutiliza esta misma instancia al cambiar de `plan` — cancelar la
  // compra de uno y abrir "Comprar" en OTRO dejaba el `clientSecret`/importe/
  // paso del anterior: el título de la hoja ya decía el plan nuevo (viene
  // directo de la prop), pero el total y el botón de pagar seguían mostrando
  // el precio del que se acababa de cancelar. Visto en producción
  // (2026-09-11): "Bono 12 clases" (95 €) cancelado, "Clase suelta" (1 €)
  // abierto acto seguido → "Total 95 €". Un `useEffect` que reseteara
  // `estado` al cambiar `plan?.id` habría arreglado el síntoma, pero es
  // exactamente el `setState` síncrono dentro de un efecto que el linter de
  // React Compiler rechaza (cascada de renders) — la `key` es la forma
  // correcta de "reiniciar componente cuando cambia de identidad" que ya
  // describen los propios docs de React.
  // Una cuota que llega sin plaza (I-048) no pasa por el pago: solo apuntarse a la espera.
  const [estado, setEstado] = useState<Estado>(() => (plan?.agotada
    ? { fase: 'error', mensaje: 'Esta cuota está completa: ahora no quedan plazas.', cuotaCompleta: true }
    : { fase: 'listo' }));
  // ¿Hay una confirmación de pago EN VUELO? Lo dice el propio checkout
  // (`onProcesando`), no una suposición desde fuera.
  const [confirmando, setConfirmando] = useState(false);
  const publishableKey = clavePublicableStripe();

  // El sondeo de «¿ya está el bono?» sigue mientras la hoja esté montada; al
  // cerrarla (o navegar) se deja de preguntar.
  const viva = useRef(true);
  useEffect(() => {
    viva.current = true;
    return () => { viva.current = false; };
  }, []);

  // Stripe dice que cobró (o que está en proceso): desde aquí manda el
  // servidor. Se arranca desde el gesto (`onExito`), no desde un efecto.
  const confirmarEntrega = useCallback(async (clientSecret: string, enProceso: boolean) => {
    setEstado({ fase: 'confirmando', enProceso });
    const pi = piDeClientSecret(clientSecret);
    if (!pi) { setEstado({ fase: 'tarda', enProceso }); return; }
    const r = await esperarCompraEntregada(studioId, pi, () => viva.current);
    if (r.tipo === 'cancelado') return;
    if (r.tipo === 'entregada') { setEstado({ fase: 'hecho', compra: r.compra }); return; }
    if (r.tipo === 'dos-pasos' && onSegundoPaso) { onSegundoPaso(); return; }
    if (r.tipo === 'sesion' || r.tipo === 'dos-pasos') {
      setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: tu pago no se pierde, no vuelvas a pagar.', sesionCaducada: true });
      return;
    }
    setEstado({ fase: 'tarda', enProceso });
  }, [studioId, onSegundoPaso]);

  // ── Código de descuento ───────────────────────────────────────────────
  // ⚠️ AQUÍ NO SE RESTA NADA. Se manda el texto y el servidor decide, con la
  // MISMA función que usa el cobro. Un descuento calculado en el cliente puede
  // divergir del cargo, y ese es justo el fallo que este bloque evita.
  const [codigo, setCodigo] = useState('');
  const [comprobando, setComprobando] = useState(false);
  const [codigoDicho, setCodigoDicho] = useState<{ ok: boolean; texto: string; sinRespuesta?: boolean } | null>(null);

  const comprobar = useCallback(async () => {
    if (!plan || !codigo.trim() || comprobando) return;
    setComprobando(true);
    const r = await comprobarCodigo(studioId, codigo.trim(), Number(plan.precio), socioId);
    setComprobando(false);
    setCodigoDicho(r.ok
      ? { ok: true, texto: `Código aplicado: −${euros(r.descuento)}` }
      : { ok: false, texto: r.sinRespuesta ? `${r.motivo} Antes de pagar verás el total que te toca.` : r.motivo, sinRespuesta: r.sinRespuesta });
  }, [plan, codigo, comprobando, studioId, socioId]);

  // El total nuevo que hay que confirmar pulsando Bizum otra vez. La tarjeta sigue cobrando el de la pantalla.
  const [bizumCambiado, setBizumCambiado] = useState<{ centimos: number; texto: string } | null>(null);

  // Las condiciones se aceptan ANTES de crear el cobro: el servidor lo exige y sella la versión de ese momento.
  const [acepta, setAcepta] = useState(false);
  const faltaAceptar = !!textosLegales && !acepta;

  const cobroCerrado = useRef<string | null>(null);
  const arrancar = useCallback(async (cerrado?: string) => {
    if (!plan) return;
    // Se guarda hasta tener cobro nuevo: «Intentar de nuevo» tras un fallo tiene que volver a mandarlo.
    if (cerrado) cobroCerrado.current = cerrado;
    if (faltaAceptar) { setEstado({ fase: 'listo' }); return; }
    const trasCobroCerrado = !!cobroCerrado.current;
    setEstado({ fase: 'preparando' });
    setBizumCambiado(null);
    const r = await iniciarCompra(studioId, plan.id, socioId, codigo.trim() || null, cobroCerrado.current, acepta);
    if (r.ok) {
      cobroCerrado.current = null;
      // El importe con el que el servidor creó el cobro. Si un código dejó de
      // valer entre comprobarlo y pagar, aquí llega el precio entero y eso es
      // lo que se enseña — sin sorpresa en el extracto.
      setEstado({
        fase: 'pagando',
        trasCobroCerrado,
        clientSecret: r.clientSecret,
        importe: Number.isFinite(r.importe) ? r.importe : Number(plan.precio),
        descuento: r.descuento,
        matricula: r.matricula,
        // El cargo de verdad: cuota + matrícula. Antes el botón decía solo la cuota y se cobraba la matrícula encima.
        total: Number.isFinite(r.total) ? r.total : (Number.isFinite(r.importe) ? r.importe : Number(plan.precio)) + r.matricula,
        customerSessionClientSecret: r.customerSessionClientSecret,
        cuotaFrase: r.cuotaFrase ?? null,
      });
      // El cobro sí lo ha aplicado: un «no vale» anterior ya no cuenta, y Bizum tiene que mandarlo.
      if (r.codigoAplicado) setCodigoDicho(null);
      if (codigo.trim() && !r.codigoAplicado) {
        // El motivo del servidor (misma regla que el cobro): «ya ha caducado» le dice
        // qué pasa; «ya no se puede aplicar» la dejaba probando otra vez.
        setCodigoDicho({ ok: false, texto: `${r.motivoCodigo ?? 'Ese código ya no se puede aplicar'}. Pagas el precio normal.` });
      }
      return;
    }
    if (r.segundoPaso && onSegundoPaso) { onSegundoPaso(); return; }
    if (r.sinReintento) cobroCerrado.current = null;
    if (r.noDisponible) onNoDisponible?.();
    setEstado({ fase: 'error', mensaje: r.error, sesionCaducada: r.sesionCaducada, cuotaCompleta: r.cuotaCompleta === true, sinReintento: r.sinReintento === true });
  }, [plan, studioId, socioId, codigo, onSegundoPaso, onNoDisponible, acepta, faltaAceptar]);

  // Cuota completa: apuntarse a la lista. No reserva plaza ni cobra; el servidor saca a la socia del token.
  const [apuntando, setApuntando] = useState(false);
  const avisarme = useCallback(async () => {
    if (!plan || apuntando) return;
    setApuntando(true);
    const r = await apuntarseEnListaDeEspera(studioId, plan.id);
    setApuntando(false);
    if (r.ok) setEstado({ fase: 'en-espera', posicion: r.posicion });
    else setEstado({ fase: 'error', mensaje: r.error, sesionCaducada: r.sesionCaducada });
  }, [plan, studioId, apuntando]);

  // Fallback de Bizum (`onBizum` de <CheckoutEmbebido>): mismo criterio que
  // `handleContratarPlan`/el widget — redirige fuera a la página hospedada de
  // Stripe. Si falla, se enseña como el mismo estado de error que `arrancar`.
  const manejarBizum = useCallback(async () => {
    if (!plan || estado.fase !== 'pagando') return;
    // Si la hoja ya ha dicho que el código no entra, no viaja. Si solo no se pudo comprobar, viaja y decide el servidor.
    const r = await comprarConBizum(studioId, plan.id, socioId, socioEmail, codigoQueViaja(codigo, codigoDicho), acepta,
      bizumCambiado?.centimos ?? Math.round(estado.total * 100), estado.clientSecret);
    if (r.ok) return;
    if (r.yaPagado) { await confirmarEntrega(estado.clientSecret, true); return; }
    if (r.totalCentimos !== undefined) {
      setBizumCambiado({ centimos: r.totalCentimos, texto: avisoTotalBizum(r.totalCentimos) });
      return;
    }
    if (r.noDisponible) onNoDisponible?.();
    setEstado({ fase: 'error', mensaje: r.error, sinReintento: r.noDisponible === true });
  }, [plan, studioId, socioId, socioEmail, codigo, codigoDicho, estado, bizumCambiado, acepta, confirmarEntrega, onNoDisponible]);

  if (!plan) return null;

  // El estudio todavía no puede cobrar. Se dice ANTES de que pulse, no después
  // de un error de Stripe que no significa nada para ella.
  const sinCobro = !stripeAccountId || !publishableKey;

  return (
    // No se puede cerrar —ni por velo, ni con Esc, ni arrastrando— en los dos
    // momentos en los que hay dinero en movimiento:
    //
    //   · PREPARANDO: se está creando la sesión de cobro en Stripe.
    //   · CONFIRMANDO: ya pulsó pagar y Stripe está resolviendo.
    //
    // Y SOLO en esos dos. Mientras rellena la tarjeta cerrar es legítimo: es
    // arrepentirse antes de pagar, y bloquearlo sería peor que el problema.
    // Distinguir las dos cosas exigía que el checkout lo dijera, porque desde
    // fuera «rellenando» y «confirmando» se ven igual; ahora lo dice con
    // `onProcesando`, que es opcional y no cambia nada para /reservar ni para
    // el widget.
    <Sheet
      open
      onClose={estado.fase === 'preparando' || estado.fase === 'confirmando' || confirmando ? () => {} : onCerrar}
      label={`Comprar ${plan.nombre}`}
    >
      <div className="px" style={{ paddingBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 4 }}>
          <h2 className="t-title">{plan.nombre}</h2>
          <p style={{ margin: 0, fontSize: 'var(--t-h2)', fontFamily: 'var(--font-heading)', fontWeight: 'var(--heading-weight)' }}>
            {euros(Number(plan.precio))}
            {esSuscripcion(plan.tipo) && <span className="t-meta">/{nombrePeriodo(plan)}</span>}
          </p>
        </div>

        {cobertura && (
          <p
            data-testid="cobertura-compra"
            style={{
              display: 'inline-flex', margin: '8px 0 0', padding: '3px 9px', borderRadius: 999,
              background: 'var(--warning-soft)', color: 'var(--warning-foreground)',
              fontSize: 'var(--t-meta)', fontWeight: 800,
            }}
          >
            {cobertura}
          </p>
        )}

        {/* Cada fase entra con un fundido corto. Antes el contenido de la hoja
            SALTABA de golpe —«continuar» → «preparando» → tarjeta → «hecho»—
            en la pantalla donde se mueve el dinero, que es justo donde un
            cambio brusco se lee como que algo ha fallado.
            La `key` por fase es lo que lo hace funcionar: sin remontar, React
            reutiliza el nodo, la clase no se vuelve a aplicar y la animación
            solo se vería la primera vez.
            `.a-fade` (250 ms, solo opacidad) llevaba definida en el sistema
            desde el principio sin que la usara nadie. */}
        {/* `data-testid` con la fase: es lo que hace OBSERVABLE en qué punto
            está la hoja. Sin él, una prueba solo puede adivinarlo por textos
            que dependen de que Stripe cargue —y en pruebas no carga—, así que
            anclar en «Pagar 70 €» era anclar en algo que a veces no existe. */}
        <div
          key={sinCobro ? 'sin-cobro' : estado.fase}
          data-testid={'fase-' + (sinCobro ? 'sin-cobro' : estado.fase)}
          className="a-fade"
        >
        {sinCobro ? (
          <>
            <p className="t-meta" style={{ margin: '10px 0 0', lineHeight: 1.55 }}>
              Este estudio todavía no tiene los pagos activados, así que no se puede comprar desde aquí.
              Escríbeles y te lo resuelven en un momento.
            </p>
            <Button variant="secondary" full onClick={onCerrar} style={{ marginTop: 14 }}>Entendido</Button>
          </>
        ) : estado.fase === 'listo' && retirado ? (
          <>
            <p role="alert" className="note note--warn" style={{ marginTop: 'var(--s-3)' }}>{YA_NO_SE_VENDE}</p>
            <Button variant="secondary" full onClick={onCerrar} style={{ marginTop: 14 }}>Entendido</Button>
          </>
        ) : estado.fase === 'listo' ? (
          <>
            {/* ⚠️ El cobro arranca con un gesto suyo, no al abrir la hoja.
                Pedir el `clientSecret` en un efecto creaba un PaymentIntent en
                Stripe por el mero hecho de mirar el producto — intentos
                abandonados en el panel del estudio por cada curioseo. Y de paso
                desaparece el `setState` dentro de un efecto que el compilador
                de React rechaza, con razón. */}
            <p className="t-small t-dim" style={{ marginTop: 'var(--s-3)' }}>
              El cobro lo hace el estudio a través de Stripe.
            </p>

            {/* ── Código de descuento ─────────────────────────────────────
                El campo no promete nada por sí solo: quien dice si vale, y
                cuánto, es el servidor. */}
            <div style={{ marginTop: 'var(--s-4)' }}>
              <p className="t-label" style={{ marginBottom: 'var(--s-2)' }}>¿Tienes un código?</p>
              <div className="row" style={{ ['--gap' as string]: 'var(--s-2)' }}>
                <input
                  className="input"
                  value={codigo}
                  onChange={(e) => { setCodigo(e.target.value.toUpperCase()); setCodigoDicho(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') void comprobar(); }}
                  placeholder="CÓDIGO"
                  aria-label="Código de descuento"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  style={{ height: 'var(--h-control-md)', fontSize: 'var(--t-body)', letterSpacing: '.06em' }}
                />
                <Button
                  variant="secondary"
                  onClick={() => void comprobar()}
                  loading={comprobando}
                  disabled={!codigo.trim()}
                  className="no-shrink"
                >
                  Aplicar
                </Button>
              </div>
              {codigoDicho && (
                <p
                  role="status"
                  data-testid="codigo-resultado"
                  className={'note ' + (codigoDicho.ok ? 'note--ok' : 'note--warn')}
                  style={{ marginTop: 'var(--s-2)' }}
                >
                  {codigoDicho.texto}
                </p>
              )}
            </div>

            {textosLegales && (
              <div style={{ marginTop: 'var(--s-4)' }}>
                <CasillaLegal t={tokensDePago()} textos={textosLegales} acepta={acepta} onCambio={setAcepta} />
              </div>
            )}

            <Button full onClick={() => void arrancar()} disabled={faltaAceptar} style={{ marginTop: textosLegales ? 'var(--s-1)' : 'var(--s-4)' }}>
              Continuar al pago
            </Button>
          </>
        ) : estado.fase === 'preparando' ? (
          <p className="t-meta" style={{ margin: '12px 0' }}>Preparando el pago…</p>
        ) : estado.fase === 'error' ? (
          <>
            <p role="alert" style={{ margin: '10px 0 0', background: 'var(--destructive-soft)', color: 'var(--destructive-foreground)', borderRadius: 12, padding: '10px 13px', fontSize: 'var(--t-small)', fontWeight: 700 }}>
              {estado.mensaje}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              {estado.sesionCaducada
                ? <Button full onClick={onSesionCaducada}>Volver a entrar</Button>
                : estado.cuotaCompleta
                  ? <Button full onClick={() => void avisarme()} disabled={apuntando}>{apuntando ? 'Apuntándote…' : 'Avisarme cuando haya plaza'}</Button>
                  : !estado.sinReintento && <Button full onClick={() => void arrancar()}>Intentar de nuevo</Button>}
              <Button variant="secondary" onClick={onCerrar}>Cerrar</Button>
            </div>
          </>
        ) : estado.fase === 'en-espera' ? (
          <div role="status" style={{ padding: '8px 0 4px' }}>
            <h3 className="t-title">Estás en la lista de espera</h3>
            <p className="t-meta" style={{ marginTop: 6, lineHeight: 1.55 }}>
              Eres la número {estado.posicion}. No se ha reservado plaza ni se te ha cobrado nada. Si se libera una, te avisaremos y tendrás un plazo para contratarla.
            </p>
            <div style={{ marginTop: 14 }}><Button full onClick={onCerrar}>Entendido</Button></div>
          </div>
        ) : estado.fase === 'confirmando' ? (
          // Pago hecho, bono todavía no: ni sello ni «ya está». Lo dice el
          // servidor cuando lo ha entregado de verdad.
          <div role="status" aria-live="polite" style={{ textAlign: 'center', padding: '12px 0 4px' }}>
            <span aria-hidden style={{ display: 'inline-block', width: 22, height: 22, borderRadius: 'var(--radius-round)', border: '2px solid var(--border-strong)', borderTopColor: 'var(--accent)', animation: 'apSpin .7s linear infinite' }} />
            <h3 className="t-title" style={{ marginTop: 12 }}>{estado.enProceso ? 'Tu banco está procesando el pago…' : `Pago recibido. Activando ${loQueCompra}…`}</h3>
            <p className="t-meta" style={{ marginTop: 6 }}>{estado.enProceso ? 'Puede tardar. No vuelvas a pagar.' : 'Tarda unos segundos; no tienes que hacer nada.'}</p>
          </div>
        ) : estado.fase === 'tarda' ? (
          // Sin ✓ y sin prometer minutos: si el aviso de Stripe se pierde, el
          // conciliador lo entrega en la siguiente pasada (cada hora).
          <div role="status" style={{ padding: '8px 0 4px' }}>
            <h3 className="t-title">{estado.enProceso ? 'El pago está en proceso' : 'El pago está hecho'}</h3>
            <p className="t-meta" style={{ marginTop: 6, lineHeight: 1.55 }}>
              {estado.enProceso
                ? `Tu banco todavía no lo ha confirmado: ${loQueCompra} aparecerá cuando lo confirme. No vuelvas a pagar.`
                : `Pero ${loQueCompra} tarda más de lo normal en aparecer. Te avisamos en cuanto esté; si en un rato no lo ves, escribe al estudio. No vuelvas a pagar.`}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              {enlaceEstudio && (
                <Link href={enlaceEstudio} className="btn btn--secondary" style={{ flex: 1 }}>Escribir al estudio</Link>
              )}
              <Button variant="secondary" onClick={onCerrar}>Cerrar</Button>
            </div>
          </div>
        ) : estado.fase === 'hecho' ? (
          <div className="a-pop" style={{ textAlign: 'center', padding: '8px 0 4px' }}>
            <Sello />
            <h3 className="t-title" style={{ marginTop: 14 }}>Compra realizada</h3>
            <p className="t-meta" data-testid="compra-entregada" style={{ marginTop: 6 }}>
              {resumenDeCompra(estado.compra, fechaLarga)}
            </p>
            {paraClase ? (
              <>
                <Button full onClick={paraClase.onReservar} style={{ marginTop: 14 }}>{`Reservar ${paraClase.nombre}`}</Button>
                <Button full variant="secondary" onClick={onComprado} style={{ marginTop: 8 }}>Ver Mi plan</Button>
              </>
            ) : (
              <Button full onClick={onComprado} style={{ marginTop: 14 }}>Ver Mi plan</Button>
            )}
          </div>
        ) : (
          <>
            {/* ⚠️ El desglose sale del SERVIDOR, no de una resta aquí. Con un
                código aplicado se ve el precio original, lo descontado y el
                total; sin él, no se pinta nada y la pantalla queda como
                estaba. El total es el importe con el que se creó el cobro. */}
            {/* ⚠️ Y si el código YA NO VALE, se dice AQUÍ. El aviso se guardaba
                pero solo se pintaba en la fase anterior, que para entonces ya
                no está en pantalla: la alumna se quedaba esperando un
                descuento que no iba a llegar y lo descubría en el extracto.
                Lo cazó la prueba, no la revisión. */}
            {estado.descuento === 0 && codigoDicho && !codigoDicho.ok && (
              <p
                role="status"
                data-testid="codigo-resultado"
                className="note note--warn"
                style={{ marginBottom: 'var(--s-3)' }}
              >
                {codigoDicho.texto}
              </p>
            )}
            {/* P-1 (auditoría 26ª pasada): la matrícula se cobra en el MISMO
                cargo que la cuota, así que sin desglosarla el total no cuadra
                con "el precio del plan" que se ve arriba — mismo patrón que
                el descuento, ambos pueden aparecer a la vez. */}
            {(estado.descuento > 0 || estado.matricula > 0) && (
              <div
                className="card card--pad stack"
                data-testid="desglose"
                style={{ ['--gap' as string]: 'var(--s-1)', marginBottom: 'var(--s-3)' }}
              >
                <div className="row row--between">
                  <span className="t-small t-dim">{estado.cuotaFrase ? 'Primera cuota' : 'Precio'}</span>
                  <span className="t-small t-num">
                    {/* Con cobro proporcional la cuota de hoy no es el precio del plan: el desglose tiene que sumar. */}
                    {euros(estado.cuotaFrase && Number.isFinite(estado.importe) ? estado.importe + estado.descuento : Number(plan.precio))}
                    {!estado.cuotaFrase && esSuscripcion(plan.tipo) && <span className="t-dim">/{nombrePeriodo(plan)}</span>}
                  </span>
                </div>
                {estado.descuento > 0 && (
                  <div className="row row--between">
                    <span className="t-small t-dim">Descuento</span>
                    <span className="t-small t-num" style={{ color: 'var(--success)', fontWeight: 800 }}>
                      −{euros(estado.descuento)}
                    </span>
                  </div>
                )}
                {estado.matricula > 0 && (
                  <div className="row row--between">
                    <span className="t-small t-dim">Matrícula</span>
                    <span className="t-small t-num">{euros(estado.matricula)}</span>
                  </div>
                )}
                <div aria-hidden style={{ height: 1, background: 'var(--border)', margin: '3px 0' }} />
                <div className="row row--between">
                  <span className="t-card-title">Total</span>
                  <span className="t-card-title t-num">{euros(estado.total)}</span>
                </div>
              </div>
            )}
            {estado.trasCobroCerrado && (
              // Sin esto el formulario reaparecería vacío sin explicar nada, y podría pagar dos veces lo mismo.
              <p role="status" className="note note--warn" style={{ marginBottom: 'var(--s-3)' }}>
                El pago anterior se cerró antes de terminar, quizá porque empezaste otro en otra pantalla, y con él no se te ha cobrado nada. Si llegaste a pagar en la otra, no pagues aquí: revisa antes Mi plan.
              </p>
            )}
            {bizumCambiado && (
              <p role="alert" data-testid="bizum-total-cambiado" className="note note--warn" style={{ marginBottom: 'var(--s-3)' }}>
                {bizumCambiado.texto}
              </p>
            )}
            <CheckoutEmbebido
            t={tokensDePago()}
            euros={euros}
            plan={plan}
            clientSecret={estado.clientSecret}
            publishableKey={publishableKey}
            stripeAccountId={stripeAccountId}
            importeTotal={estado.total}
            cuotaFrase={estado.cuotaFrase}
            customerSessionClientSecret={estado.customerSessionClientSecret}
            onProcesando={setConfirmando}
            // Cobro cancelado (su plaza apartada caducó u otro intento lo sustituyó): el servidor dice qué hay ahora.
            onPagoCerrado={() => void arrancar(estado.clientSecret)}
            onExito={({ enProceso }) => { setConfirmando(false); void confirmarEntrega(estado.clientSecret, enProceso); }}
            onBizum={plan && bizumPermitidoPara(plan.tipo) ? manejarBizum : undefined}
            onCerrar={onCerrar}
            />
          </>
        )}
        </div>
      </div>
    </Sheet>
  );
}
