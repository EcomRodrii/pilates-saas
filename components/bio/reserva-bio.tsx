'use client';

// Reservar y pagar sin salir de Tentare Bio: una clase suelta o un bono (este pide antes el código del correo).
//
// No hay cobro nuevo: el intento lo crea /api/public/checkout-embebido (el servidor decide importe, plaza, edad y
// condiciones) y la tarjeta la pide <CheckoutEmbebido>. La plaza la da el webhook tras el pago, nunca esta pantalla.
// Quien ya tiene ficha, las cuotas, la lista de espera y las clases sin precio siguen en la página de reservas.

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Sheet } from '@/components/student/ui/Sheet';
import { Button } from '@/components/student/ui/Button';
import { Input } from '@/components/student/ui/Input';
import { PagoExpres, type CobroCreado } from '@/components/student/domain/PagoExpres';
import { BookingStatus } from '@/components/student/domain/BookingStatus';
import { Sello } from '@/components/student/ui/Sello';
import { Icono } from '@/components/student/ui/Icono';
import { DatosClase, ListaClases } from '@/components/reserva/lista-clases';
import { CasillaLegal } from '@/components/checkout-widget/casilla-legal';
import { CheckoutEmbebido } from '@/components/checkout-widget/checkout-embebido';
import type { ReservaSlot } from '@/components/reserva/reserva-calendario';
import { useDatosWidget } from '@/lib/widget/usar-datos-widget';
import { portalAuthHeader } from '@/lib/api-client';
import { postPublicoWidget } from '@/lib/reservar/api-publica';
import { ConfirmarCorreoCuota } from '@/components/reserva/confirmar-correo-cuota';
import { useSociaSession } from '@/lib/use-socia-session';
import { planCubreTipo, planesComprablesParaReservar } from '@/lib/reserva-planes-comprables';
import { estiloPorId, resolverApariencia, temaAppCssText } from '@/lib/student/apariencia';
import { esClavePublicable } from '@/lib/billing/modo-stripe';
import { intentoDePago } from '@/lib/billing/intento-de-pago';
import { CODIGO_PAGO_A_MEDIAS } from '@/lib/billing/pago-de-clase';
import { estadoParaReservarPublico, piDeClientSecret, RETARDOS_POLL_MS, type EstadoPagoPublico, type RespuestaEstadoPago } from '@/lib/billing/estado-pago-publico';
import { MODO_TOKENS } from '@/lib/portal-modo';
import { eurosCortos } from '@/lib/student/formato';
import { horaEstudio, TZ_ESTUDIO } from '@/lib/utils';
import type { PlanTarifa } from '@/lib/types';
// La misma interfaz que la «Reserva» de la app de alumna: sus piezas y sus estilos, acotados a `.student-app`.
import '@/app/portal/[slug]/student.css';
import '@/app/portal/[slug]/student-nuevo.css';

const CLAVE = esClavePublicable(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) ? process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY! : '';
// Lo que el servidor dice de la reserva tras el pago. «Confirmada» solo si lo está.
const FINAL: Record<EstadoPagoPublico, [string, string]> = {
  en_proceso: ['Pago recibido', 'Estamos confirmando tu plaza. No vuelvas a pagar.'],
  confirmada: ['¡Plaza confirmada!', 'Te esperamos en clase.'],
  lista_espera: ['Estás en lista de espera', 'La clase se llenó. No vuelvas a pagar: el estudio te avisará.'],
  pendiente_aprobacion: ['Pendiente de aprobación', 'El estudio tiene que aprobar tu reserva. No vuelvas a pagar.'],
  ya_tenia_plaza: ['Ya tenías esta clase', 'No vuelvas a pagar: escribe al estudio para revisar este cobro.'],
  fallida: ['Pago recibido, sin plaza', 'No hemos podido reservarte la clase. No vuelvas a pagar: escribe al estudio.'],
  compensada: ['Pago recibido, sin plaza', 'No vuelvas a pagar: escribe al estudio.'],
  reembolsada: ['Pago devuelto', 'No hemos podido reservarte la clase y te hemos devuelto el dinero.'],
};
const dia = (iso: string) => new Intl.DateTimeFormat('es-ES', { timeZone: TZ_ESTUDIO, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso));

interface Pago { plan: PlanTarifa; clientSecret: string; total?: number; abierto: boolean; aviso?: string }

export function ReservaBio({ slug, estudio, color, apariencia, aparienciaAplicada, pedido, abierta, onCerrar }: {
  slug: string; estudio: string; color: string; apariencia: unknown; aparienciaAplicada: boolean; abierta: boolean; onCerrar: () => void;
  /** Cada toque en la página es un pedido nuevo; `id` = la clase tocada en «Próximas clases». */
  pedido: { id: string | null };
}) {
  const router = useRouter();
  const app = resolverApariencia(apariencia);
  // El formulario de pago con los colores de su app. En hexadecimal: Stripe no entiende variables CSS.
  const e = estiloPorId(app.estilo);
  const T = { ...(e.oscuro ? MODO_TOKENS.noche : MODO_TOKENS.dia), bg: e.background, surface: e.card, surface2: e.card, line: e.border, ink: e.foreground, muted: e.mutedForeground };
  // La pantalla de la app se monta dentro de este nodo: sin él saldría sin estilos.
  const [marco, setMarco] = useState<HTMLDivElement | null>(null);
  const {
    slots, cargando, error, planesTarifa, studioId, stripeAccountId, politicaPrivacidad, terminosServicio,
    autenticado, sesionCargando, tiposClase, cancelacionVentanaHoras,
  } = useDatosWidget(slug, '');
  const [slot, setSlot] = useState<ReservaSlot | null>(null);
  const [datos, setDatos] = useState({ nombre: '', email: '', telefono: '' });
  const [acepta, setAcepta] = useState(false);
  const [pideEdad, setPideEdad] = useState(false);
  const [mayor, setMayor] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  const [pago, setPago] = useState<Pago | null>(null);
  const [hecho, setHecho] = useState<{ enProceso: boolean; pi: string | null } | null>(null);
  const [estado, setEstado] = useState<EstadoPagoPublico>('en_proceso');
  const [confirmando, setConfirmando] = useState(false);
  // Apple Pay o Google Pay, si este móvil lo tiene (el mismo botón que la app).
  const [cartera, setCartera] = useState<string | null>(null);
  // Con cartera disponible se elige entre las dos; el botón de abajo es el de lo elegido.
  const [metodo, setMetodo] = useState<'tarjeta' | 'cartera'>('tarjeta');
  const conCartera = !!cartera && metodo === 'cartera';
  // Un bono sin cuenta pide antes el código del correo: lo decide el servidor (`confirma-correo`).
  const { enviarEnlace } = useSociaSession(slug);
  const [porConfirmar, setPorConfirmar] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [elegidoId, setElegidoId] = useState<string | null>(null);
  // El cobro anterior de esta pantalla: el servidor lo cancela antes de abrir otro, o dice que ya está pagado.
  const anterior = useRef<string | null>(null);

  const ahora = new Date().toISOString();
  const proximas = slots.filter((s) => s.inicio > ahora).sort((a, b) => a.inicio.localeCompare(b.inicio));
  // Bonos delante de la clase suelta; la suelta sigue marcada de entrada (la compra mínima).
  const opciones = slot ? planesComprablesParaReservar(slot.tipoClaseId, planesTarifa, slot.inicio) : [];
  const plan = opciones.find((p) => p.id === elegidoId) ?? opciones.find((p) => p.tipo === 'PUNTUAL') ?? opciones[0];
  const enOrden = [...opciones.filter((p) => p.tipo === 'BONO'), ...opciones.filter((p) => p.tipo !== 'BONO')];
  // Las cuotas no se venden aquí: se contratan en la página de reservas, que es quien sabe hacerlo.
  const hayCuotas = !!slot && planesTarifa.some((p) => p.activo && p.tipo === 'MENSUAL' && p.precio > 0 && planCubreTipo(p, slot.tipoClaseId));
  // Con sesión no: puede tener bono o cuota, y eso solo lo sabe la página de reservas.
  const enPagina = (confirmado || (!sesionCargando && !autenticado)) && !!plan && !!CLAVE && !!stripeAccountId && !!slot && slot.ocupadas < slot.aforoMaximo && !slot.abreEl;
  const enReservas = `/reservar/${slug}?${slot ? `sesion=${encodeURIComponent(slot.id)}&directo=1&` : ''}ref=bio`;

  const elegir = (s: ReservaSlot | null) => { setSlot(s); setPago(null); setFallo(null); setPorConfirmar(false); setElegidoId(null); };
  // Abre la clase tocada. Con un pago abierto o hecho no se cambia nada.
  const [atendido, setAtendido] = useState<object | null>(null);
  if (pedido !== atendido && (!pedido.id || slots.length > 0)) {
    setAtendido(pedido);
    if (pedido.id && !pago?.abierto && !hecho) elegir(slots.find((s) => s.id === pedido.id) ?? null);
  }
  const horas = (slot && tiposClase.find((t) => t.id === slot.tipoClaseId)?.ventanaCancelacionHoras) ?? cancelacionVentanaHoras;

  // La plaza la crea el webhook: se pregunta hasta que el servidor dice qué ha pasado.
  const pi = hecho?.pi ?? null;
  const correo = datos.email.trim();
  useEffect(() => {
    if (!pi || !studioId) return;
    let vivo = true;
    let timer: ReturnType<typeof setTimeout>;
    const preguntar = (n: number) => {
      timer = setTimeout(async () => {
        const r = await fetch(`/api/public/estado-pago?pi=${encodeURIComponent(pi)}&email=${encodeURIComponent(correo)}&studioId=${encodeURIComponent(studioId)}`)
          .then((x) => (x.ok ? (x.json() as Promise<RespuestaEstadoPago>) : null)).catch(() => null);
        if (!vivo) return;
        if (r && r.estado !== 'en_proceso') return setEstado(estadoParaReservarPublico(r));
        if (n + 1 < RETARDOS_POLL_MS.length) preguntar(n + 1);
      }, RETARDOS_POLL_MS[n]);
    };
    preguntar(0);
    return () => { vivo = false; clearTimeout(timer); };
  }, [pi, studioId, correo]);

  // El mismo cuerpo para empezar y para reintentar: el servidor mira plaza y cobro anterior cada vez.
  const pedirCobro = (p: PlanTarifa, abandona: boolean, correoSocia = datos.email.trim()) => postPublicoWidget(`/api/public/checkout-embebido`, {
    studioId, planId: p.id, sesionId: slot!.id,
    socioNombre: datos.nombre.trim(), socioEmail: correoSocia, socioTelefono: datos.telefono.trim() || null,
    aceptaCondiciones: true, mayorDeEdad: pideEdad ? mayor : undefined,
    pagoAnterior: anterior.current, ...(abandona && anterior.current ? { abandonaPagoAnterior: true } : {}),
    intentoDePago: intentoDePago(), origenLead: 'bio',
  }, { studioId: studioId! });

  // Tarjeta rechazada y vuelve a pulsar «Pagar»: la clase pudo llenarse. Sin comprobarlo no se cobra.
  async function antesDeReintentar(): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!pago || !slot || !studioId) return { ok: false, error: 'No hemos podido comprobar la clase. No te hemos cobrado nada.' };
    const r = await pedirCobro(pago.plan, false);
    if (!r.ok) return r.codigo === CODIGO_PAGO_A_MEDIAS ? { ok: true } : { ok: false, error: r.error || 'No hemos podido comprobar la clase. No te hemos cobrado nada.' };
    const d = r.datos as { clientSecret?: string; total?: number } | null;
    if (d?.clientSecret === pago.clientSecret) return { ok: true };
    if (!d?.clientSecret) return { ok: false, error: 'No hemos podido comprobar la clase. No te hemos cobrado nada.' };
    anterior.current = d.clientSecret;
    setPago({ ...pago, clientSecret: d.clientSecret, total: d.total });
    return { ok: false, error: 'El pago anterior ya no se podía usar y no se te ha cobrado. Revisa el total y vuelve a poner la tarjeta.' };
  }

  // Con el correo confirmado: quien ya tiene ficha puede tener bono o cuota, y eso lo sabe la página de reservas.
  // Aquí solo paga quien el estudio todavía no conoce (404). Sin poder comprobarlo, no se cobra.
  async function trasConfirmar(c: string) {
    const ficha = await portalAuthHeader()
      .then((auth) => fetch('/api/public/session', { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ slug }) }))
      .then((x) => x.status).catch(() => 0);
    if (ficha === 200) return router.push(enReservas);
    setPorConfirmar(false);
    if (ficha !== 404) return setFallo('No hemos podido comprobar tu cuenta. No te hemos cobrado nada. Vuelve a intentarlo.');
    setConfirmado(true);
    setDatos((d) => ({ ...d, email: c }));
    void continuar(undefined, c);
  }

  // Tras pagar, la hoja vuelve a empezar: para reservar otra clase no hace falta recargar.
  const volver = () => { onCerrar(); elegir(null); setHecho(null); setEstado('en_proceso'); anterior.current = null; setConfirmado(false); };

  async function continuar(e?: FormEvent, correoSocia?: string) {
    e?.preventDefault();
    if (!slot || !plan || !studioId) return;
    if (!acepta) return setFallo('Marca que aceptas las condiciones y la política de privacidad.');
    setFallo(null);
    setCreando(true);
    const r = await pedirCobro(plan, true, correoSocia);
    setCreando(false);
    if (!r.ok) {
      if (r.codigo === 'EDAD_NO_DECLARADA') setPideEdad(true);
      if (r.codigo === 'confirma-correo') return setPorConfirmar(true);
      return setFallo(r.error || 'No se ha podido iniciar el pago.');
    }
    const d = r.datos as { clientSecret?: string; total?: number } | null;
    if (!d?.clientSecret) return setFallo('No se ha podido iniciar el pago.');
    anterior.current = d.clientSecret;
    setPago({ plan, clientSecret: d.clientSecret, total: d.total, abierto: true });
  }

  const listo = !!datos.nombre.trim() && /^\S+@\S+\.\S+$/.test(datos.email.trim()) && acepta && (!pideEdad || mayor);
  // El botón apagado no recibe el toque: lo recoge su envoltorio y dice qué falta.
  const pedirLoQueFalta = () => {
    const formulario = document.getElementById('reserva-bio') as HTMLFormElement | null;
    if (!formulario?.reportValidity()) return;
    setFallo(!acepta ? 'Marca que aceptas las condiciones y la política de privacidad.'
      : pideEdad && !mayor ? 'Marca que tienes 18 años o más.' : 'Revisa tu nombre y tu correo.');
  };
  // Apple Pay: el cobro lo crea el servidor al tocar, igual que con tarjeta.
  async function cobroExpres(): Promise<CobroCreado> {
    const r = await pedirCobro(plan!, true);
    if (!r.ok) {
      if (r.codigo === 'EDAD_NO_DECLARADA') setPideEdad(true);
      if (r.codigo === 'confirma-correo') setPorConfirmar(true);
      return { ok: false, mensaje: r.error || 'No se ha podido iniciar el pago.' };
    }
    const d = r.datos as { clientSecret?: string; total?: number } | null;
    if (!d?.clientSecret) return { ok: false, mensaje: 'No se ha podido iniciar el pago.' };
    anterior.current = d.clientSecret;
    // Sin total no se confirma a ciegas: -1 no coincide y sigue con tarjeta, viendo el importe.
    return { ok: true, clientSecret: d.clientSecret, total: d.total ?? -1, matricula: 0, descuento: 0 };
  }

  // Mientras Stripe confirma, cerrar dejaría a la persona sin saber si le han cobrado.
  const cerrar = () => { if (confirmando) return; if (hecho) volver(); else onCerrar(); };
  const pie = !hecho && slot && enPagina && !pago?.abierto && !porConfirmar ? (
    <div className="reserva__pie">
      <div onClick={listo ? undefined : pedirLoQueFalta} style={conCartera ? undefined : { position: 'absolute', left: 0, right: 0, visibility: 'hidden' }}>
        <PagoExpres
          key={`${plan!.id}:${slot.id}`}
          publishableKey={CLAVE} stripeAccountId={stripeAccountId!} importe={plan!.precio}
          deshabilitado={!listo || creando}
          crearCobro={cobroExpres} onPagando={setConfirmando} onDisponible={setCartera}
          onPagado={(pi, cobrado) => setHecho({ enProceso: !cobrado, pi })}
          // El servidor cobraría otro importe: no se ha cobrado nada; se enseña ese total y se paga con tarjeta.
          onTotalDistinto={(c) => setPago({ plan: plan!, clientSecret: anterior.current!, total: c.total >= 0 ? c.total : undefined, abierto: true, aviso: 'No se ha cobrado nada: el importe ha cambiado. Revisa el total y paga con tarjeta.' })}
          onFallo={(m) => setFallo(m || null)}
        />
      </div>
      {!conCartera && <Button full type="submit" form="reserva-bio" loading={creando}>Reservar por {eurosCortos(plan!.precio)}</Button>}
    </div>
  ) : undefined;

  return (
    <div
      ref={setMarco} className="student-app" data-capa="nueva" data-estilo={app.estilo} data-tipografia={app.tipografia}
      style={{ display: 'contents', '--portal-brand': 'var(--primary)', '--portal-brand-foreground': 'var(--primary-foreground)', '--portal-muted': T.muted } as CSSProperties}
    >
      <style dangerouslySetInnerHTML={{ __html: temaAppCssText(color, apariencia, '.student-app', { aplicarEleccion: aparienciaAplicada }) }} />
      <div id="student-portal-host" />
      {marco && (
        <Sheet open={abierta} onClose={cerrar} label="Reservar clase" completa={{ titulo: 'Reserva', pie, sinCerrar: confirmando }}>
          <div className="reserva">
            {hecho && estado === 'confirmada' ? (
              // La misma celebración que la app: sello, anillo y confeti. Solo cuando el servidor dice «confirmada».
              <BookingStatus state="confirmed" titulo={FINAL.confirmada[0]} mensaje={FINAL.confirmada[1]} contexto="fila"
                onClose={volver} onVerReservas={() => router.push(`/reservar/${slug}?ref=bio`)} />
            ) : hecho ? (
              <section role="status" className="reserva__caja" style={{ textAlign: 'center' }}>
                <Sello tono={estado === 'en_proceso' || estado === 'lista_espera' || estado === 'pendiente_aprobacion' ? 'warn' : 'error'} />
                <h3>{estado === 'en_proceso' && hecho.enProceso ? 'Pago en proceso' : FINAL[estado][0]}</h3>
                <p>{FINAL[estado][1]}</p>
                <p className="t-meta">Para ver o cancelar tu reserva, entra en <a href={`/reservar/${slug}?ref=bio`} style={{ textDecoration: 'underline' }}>la página de reservas</a> con tu correo.</p>
                <Button full onClick={volver}>Volver</Button>
              </section>
            ) : !slot ? (
              cargando ? <p role="status" className="t-meta">Cargando las clases…</p>
              : error || !proximas.length ? (
                <section className="reserva__caja">
                  <p>{error ?? 'No hay clases publicadas ahora mismo.'}</p>
                  <a href={enReservas} className="btn btn--secondary btn--full">Ver la página de reservas</a>
                </section>
              ) : <ListaClases slots={proximas} lugar={estudio} onElegir={elegir} />
            ) : (
              <>
                {/* Con el pago abierto, la clase ya la enseña el propio formulario. */}
                {!pago?.abierto && (
                  <>
                    <button type="button" onClick={() => elegir(null)} className="t-meta" style={{ alignSelf: 'flex-start', minHeight: 44, textDecoration: 'underline' }}>Otra clase</button>
                    <section className="lista-clases__cabeza"><DatosClase slot={slot} lugar={estudio} conFecha /></section>
                  </>
                )}
                {porConfirmar ? (
                  <section className="reserva__caja">
                    <ConfirmarCorreoCuota planNombre={plan?.nombre} correoInicial={datos.email} radio="var(--r-control)"
                      enviar={(c, captcha) => enviarEnlace(c, slot.id, captcha)}
                      onConfirmado={(c) => void trasConfirmar(c)} />
                  </section>
                ) : !enPagina ? (
                  <section className="reserva__caja">
                    <p>Esta clase se reserva en la página de reservas del estudio.</p>
                    <a href={enReservas} className="btn btn--primary btn--full">Continuar</a>
                  </section>
                ) : (
                  <>
                    {/* Oculto y no desmontado: al cancelar el pago sus datos siguen escritos. */}
                    <form id="reserva-bio" onSubmit={continuar} className={pago?.abierto ? 'hidden' : 'reserva__fase'}>
                      <section className="reserva__caja" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <h3>Tus datos</h3>
                        <Input label="Nombre y apellidos" required autoComplete="name" value={datos.nombre} onChange={(e) => setDatos({ ...datos, nombre: e.target.value })} />
                        <Input label="Correo" required readOnly={confirmado} type="email" autoComplete="email" value={datos.email} onChange={(e) => setDatos({ ...datos, email: e.target.value })} />
                        <Input label="Teléfono (opcional)" type="tel" autoComplete="tel" value={datos.telefono} onChange={(e) => setDatos({ ...datos, telefono: e.target.value })} />
                        {pideEdad && (
                          <label className="t-meta" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={mayor} onChange={(e) => setMayor(e.target.checked)} />Tengo 18 años o más</label>
                        )}
                      </section>
                      {(opciones.length > 1 || hayCuotas) && (
                        <section className="reserva__caja">
                          <h3>Cómo reservas</h3>
                          <div className="metodos">
                            {enOrden.map((p) => (
                              <button key={p.id} type="button" aria-pressed={p.id === plan!.id} onClick={() => { setElegidoId(p.id); setFallo(null); }}>
                                <span className="metodos__plan">{p.nombre}
                                  {p.tipo === 'BONO' && !!p.sesiones && p.sesiones > 1 && <small>{p.sesiones} clases · {eurosCortos(Math.round((p.precio / p.sesiones) * 100) / 100)} por clase</small>}
                                </span>
                                <b className="t-num">{eurosCortos(p.precio)}</b>
                              </button>
                            ))}
                          </div>
                          {hayCuotas && <a className="t-meta" href={`/reservar/${slug}?tab=planes&ref=bio`}>Ver cuotas mensuales</a>}
                        </section>
                      )}
                      {CLAVE && (
                        <section className="reserva__caja">
                          <h3>Método de pago</h3>
                          <div className="metodos">
                            <button type="button" aria-pressed={!conCartera} onClick={() => setMetodo('tarjeta')}>
                              <Icono nombre="tarjeta" tamano={22} aria-hidden />Tarjeta
                              <span aria-hidden className="metodos__marcas">
                                <span style={{ background: '#1a4f9c' }}>VISA</span>
                                <span style={{ background: '#222' }}><svg width="22" height="14" viewBox="0 0 22 14"><circle cx="8" cy="7" r="6" fill="#eb001b" /><circle cx="14" cy="7" r="6" fill="#f79e1b" fillOpacity=".9" /></svg></span>
                                <span style={{ background: '#1f8ecd' }}>AMEX</span>
                              </span>
                            </button>
                            {cartera && <button type="button" aria-pressed={conCartera} onClick={() => setMetodo('cartera')}><Icono nombre="bono" tamano={22} aria-hidden />{cartera}</button>}
                          </div>
                        </section>
                      )}
                      {horas > 0 && <p className="t-meta">Cancelación gratuita hasta {horas} h antes de la clase.</p>}
                      <CasillaLegal t={T} textos={{ politicaPrivacidad, terminosServicio }} acepta={acepta} onCambio={setAcepta} />
                      {fallo && <p role="alert" className="note note--warn" ref={(n) => n?.scrollIntoView({ block: 'nearest' })}>{fallo}</p>}
                      <a href={enReservas} className="t-meta" style={{ textAlign: 'center', textDecoration: 'underline' }}>Tengo bono o cuenta</a>
                    </form>
                    {pago?.abierto && (
                      <CheckoutEmbebido
                        t={T} plan={pago.plan} clientSecret={pago.clientSecret} importeTotal={pago.total}
                        publishableKey={CLAVE} stripeAccountId={stripeAccountId!}
                        resumenClase={{ nombre: slot.claseNombre, fecha: dia(slot.inicio), hora: horaEstudio(slot.inicio), instructor: slot.instructorNombre }}
                        datosPago={datos} textoBoton={`Pagar ${eurosCortos(pago.total ?? pago.plan.precio)} y reservar`}
                        onProcesando={(enVuelo) => setConfirmando(enVuelo)}
                        antesDeReintentar={antesDeReintentar} ventanaCancelacionHoras={horas} cuotaFrase={pago.aviso}
                        onExito={(r) => { setConfirmando(false); setHecho({ enProceso: r.enProceso, pi: piDeClientSecret(pago.clientSecret) }); }}
                        onPagoCerrado={() => { setPago(null); setFallo('El pago anterior se cerró sin cobrarte. Vuelve a continuar.'); }}
                        onCerrar={() => setPago(null)}
                      />
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
