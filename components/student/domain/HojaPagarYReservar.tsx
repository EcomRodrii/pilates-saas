'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Sheet } from '@/components/student/ui/Sheet';
import { Button } from '@/components/student/ui/Button';
import { Sello } from '@/components/student/ui/Sello';
import { CheckoutEmbebido } from '@/components/checkout-widget/checkout-embebido';
import { tokensDePago } from '@/lib/student/tokens-pago';
import { useCapaNueva } from '@/lib/student/use-capa-nueva';
import { clavePublicableStripe, comprobarCodigo } from '@/lib/student/comprar';
import { esperarReservaDePago, iniciarPagoDeClase, pedirOpcionesClase, reservarPruebaGratis, type DesenlacePagoClase } from '@/lib/student/pagar-clase';
import { REINTENTOS_PREPARANDOSE, textoCompensacion, type InicioPagoClase } from '@/lib/student/pagar-clase-reglas';
import { esperarCompraEntregada } from '@/lib/student/estado-compra';
import { confirmarReserva } from '@/lib/student/reservar';
import { PagoExpres, type CobroCreado } from '@/components/student/domain/PagoExpres';
import { TarjetaClase, type ClaseDeLaReserva } from '@/components/student/domain/ReservaKit';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';
import { euros, fechaLarga } from '@/lib/student/formato';
import type { OpcionDeClase } from '@/lib/reservar/opciones-de-clase';
import type { PlanTarifa } from '@/lib/types';

// Pagar y reservar UNA clase sin salir de su ficha (P06 · Fase A, 6-oct-2026).
//
// El orden es el de la decisión del fundador: se comprueba la plaza → se cobra →
// se reserva. Cada paso lo decide el SERVIDOR:
//   1. «Comprobando la plaza…»: /api/public/opciones-clase dice si hay sitio PARA
//      ELLA y con qué puede venir. Si no, su texto y nada de pago.
//   2. «Continuar»: /api/public/checkout-embebido con la clase. Vuelve a comprobar la
//      plaza antes de crear el cobro, y hay un solo pago vivo por clase.
//   3. Stripe cobra (el mismo `CheckoutEmbebido` de /reservar y de la tienda).
//   4. «Pago hecho. Confirmando tu plaza…»: /api/public/estado-pago con su pago. Solo
//      «Reservada ✓» si el servidor la confirma; si no hubo plaza, lo que tiene a su
//      favor (nunca un ✓); si tarda, «no vuelvas a pagar».
//
// ⚠️ La hoja no se puede cerrar mientras se crea el cobro, mientras Stripe confirma ni
// mientras se espera la plaza: cerrar ahí deja a la alumna sin saber si le han cobrado.

/**
 * Lo que pasó al final. Además de lo del pago de la clase, lo de la lista de espera: el bono se compra como en la tienda
 * y con él se apunta a la cola (`espera-apuntada`); si lo segundo falla, el bono ya es suyo y se le dice (`bono-sin-apuntar`).
 */
type Resultado =
  | DesenlacePagoClase
  | { tipo: 'espera-apuntada'; posicion: number | null }
  | { tipo: 'bono-sin-apuntar'; mensaje: string }
  | { tipo: 'bono-tarda' };

/** Llena con lista de espera: se compra un bono que la cubre y con él se apunta (`opciones-clase` → `espera`). */
type Espera = { posicion: number | null };

type Fase =
  | { fase: 'comprobando' }
  /** `aviso`: el servidor dijo que la prueba no vale aquí; las demás opciones siguen a la vista (P07). */
  | { fase: 'elegir'; opciones: OpcionDeClase[]; aviso?: string; espera?: Espera }
  | { fase: 'no-se-puede'; titulo: string; mensaje: string; impago?: boolean }
  | { fase: 'preparando'; opciones: OpcionDeClase[]; espera?: Espera }
  /** `importe`: el TOTAL del cargo (cuota + matrícula), el que va en el botón. */
  | {
    fase: 'pagando'; opciones: OpcionDeClase[]; plan: PlanTarifa; clientSecret: string; importe: number; descuento: number; matricula: number;
    customerSessionClientSecret: string | null; motivoCodigo?: string; espera?: Espera;
    /** Apple Pay no siguió porque el servidor cobraría otro total: se dice cuál, y se paga con la tarjeta. */
    totalCambiado?: boolean;
  }
  | { fase: 'confirmando'; pi: string; espera?: boolean }
  | { fase: 'resuelto'; desenlace: Resultado }
  | { fase: 'error'; mensaje: string; sesionCaducada?: boolean; opciones?: OpcionDeClase[] };

const nombreOpcion = (o: OpcionDeClase) => (o.tipo === 'suelta' ? 'Solo esta clase' : o.tipo === 'prueba' ? 'Tu primera clase' : o.nombre);
const detalleOpcion = (o: OpcionDeClase) => (o.tipo === 'suelta'
  ? 'Pagas esta clase y ya está'
  : o.tipo === 'prueba'
    ? (o.gratis ? 'Tu primera clase es gratis. Solo una vez por persona' : 'Una clase, la que elijas. Solo una vez por persona')
    : `${o.sesiones} clases · ${euros(o.precioPorClase)}/clase · esta y ${o.quedanTrasEsta === 1 ? '1 más' : `${o.quedanTrasEsta} más`}${o.ahorroPct ? ` · ahorras un ${o.ahorroPct} %` : ''}`);
const precioOpcion = (o: OpcionDeClase) => (o.gratis ? 'Gratis' : euros(o.importe));
/** El plan que pinta el checkout: el del catálogo, o uno mínimo con lo que dijo el servidor (la prueba no sale en la tienda). */
const planDeOpcion = (planes: readonly PlanTarifa[], o: OpcionDeClase, studioId: string): PlanTarifa =>
  planes.find((p) => p.id === o.planId)
  ?? ({ id: o.planId, studioId, nombre: o.tipo === 'prueba' ? 'Tu primera clase' : o.nombre, tipo: 'PUNTUAL', precio: o.importe, sesiones: o.sesiones, activo: true } as unknown as PlanTarifa);

/** Lo que se suma al elegir una opción: el plan, menos el código (si el servidor lo dio por bueno), más la matrícula. */
const totalDe = (o: OpcionDeClase, descuento: number) => (o.gratis ? 0 : Math.max(0, o.importe - descuento) + (o.matricula ?? 0));

export function HojaPagarYReservar({
  slug, studioId, socioId, clase, spotId, planes, stripeAccountId, textosLegales, onCerrar, onReservada,
  onSesionCaducada, onSegundoPaso, hrefPagos, hrefMisReservas, hrefMensajes,
}: {
  /** El estudio, para apuntarla a la lista de espera tras comprar el bono (la reserva de siempre). */
  slug: string;
  studioId: string;
  socioId: string | null;
  clase: ClaseDeLaReserva;
  /** El sitio que eligió en la sala, si la sala tiene mapa. */
  spotId: string | null;
  /** Las tarifas del estudio: el `CheckoutEmbebido` pinta el plan elegido (nombre y tipo). */
  planes: readonly PlanTarifa[];
  stripeAccountId: string | null;
  /** Condiciones del estudio, SOLO si las reescribió (entonces el servidor exige aceptarlas antes de cobrar). */
  textosLegales: { politicaPrivacidad: string; terminosServicio: string } | null;
  onCerrar: () => void;
  /** El servidor confirmó la plaza: la ficha se vuelve a leer. */
  onReservada: () => void;
  onSesionCaducada: () => void;
  onSegundoPaso: () => void;
  hrefPagos: string;
  hrefMisReservas: string;
  hrefMensajes: string;
}) {
  const capaNueva = useCapaNueva();
  const [estado, setEstado] = useState<Fase>({ fase: 'comprobando' });
  const [elegida, setElegida] = useState<string | null>(null);
  const [acepta, setAcepta] = useState(false);
  const [confirmandoStripe, setConfirmandoStripe] = useState(false);
  // El código de descuento: solo se manda si el servidor lo dio por bueno (la misma función que el cobro).
  const [codigo, setCodigo] = useState('');
  const [codigoDicho, setCodigoDicho] = useState<{ ok: true; descuento: number } | null>(null);
  const [pidiendoCodigo, setPidiendoCodigo] = useState(false);
  // Apple/Google Pay: mientras crea el cobro y Stripe responde, la pantalla no se cierra; si falla, se dice aquí.
  const [expresEnCurso, setExpresEnCurso] = useState(false);
  const [falloExpres, setFalloExpres] = useState<string | null>(null);
  const publishableKey = clavePublicableStripe();
  const viva = useRef(true);
  useEffect(() => {
    viva.current = true;
    return () => { viva.current = false; };
  }, []);

  // Tras pagar (o con un pago suyo ya en marcha): desde aquí manda el servidor.
  const confirmar = useCallback(async (pi: string) => {
    setEstado({ fase: 'confirmando', pi });
    const d = await esperarReservaDePago(studioId, pi, () => viva.current);
    if (d.tipo === 'cancelado') return;
    if (d.tipo === 'dos-pasos') { onSegundoPaso(); return; }
    if (d.tipo === 'sesion') {
      setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: tu pago está hecho y no se pierde.', sesionCaducada: true });
      return;
    }
    if (d.tipo === 'confirmada') onReservada();
    setEstado({ fase: 'resuelto', desenlace: d });
  }, [studioId, onSegundoPaso, onReservada]);

  // Lista de espera: el bono ya está cobrado. Cuando el servidor lo da por entregado, se apunta a la cola con él
  // (la reserva de siempre, que decide si hay sitio: si se ha liberado una plaza, entra directamente).
  const apuntar = useCallback(async (pi: string | null) => {
    setEstado({ fase: 'confirmando', pi: pi ?? '', espera: true });
    if (pi) {
      const c = await esperarCompraEntregada(studioId, pi, () => viva.current);
      if (c.tipo === 'cancelado') return;
      if (c.tipo === 'dos-pasos') { onSegundoPaso(); return; }
      if (c.tipo === 'sesion') {
        setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: tu bono está pagado y no se pierde.', sesionCaducada: true });
        return;
      }
      if (c.tipo === 'tarda') { setEstado({ fase: 'resuelto', desenlace: { tipo: 'bono-tarda' } }); return; }
    }
    const r = await confirmarReserva(slug, clase.id, studioId, { online: true, spotId: null });
    if (!viva.current) return;
    if (r.state === 'confirmed') { onReservada(); setEstado({ fase: 'resuelto', desenlace: { tipo: 'confirmada', clase: null } }); return; }
    if (r.state === 'waitlisted') { onReservada(); setEstado({ fase: 'resuelto', desenlace: { tipo: 'espera-apuntada', posicion: r.posicionEspera ?? null } }); return; }
    if (r.state === 'session-expired') {
      setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: tu bono está pagado y no se pierde.', sesionCaducada: true });
      return;
    }
    setEstado({ fase: 'resuelto', desenlace: { tipo: 'bono-sin-apuntar', mensaje: r.mensaje ?? 'No hemos podido apuntarte a la lista de espera.' } });
  }, [slug, clase.id, studioId, onSegundoPaso, onReservada]);

  // 1. La plaza y las opciones. Desde el gesto de abrir (el montaje lo hace un toque suyo).
  const comprobar = useCallback(async () => {
    setEstado({ fase: 'comprobando' });
    const l = await pedirOpcionesClase(studioId, clase.id, spotId);
    if (!viva.current) return;
    switch (l.tipo) {
      case 'opciones':
        setElegida((e) => (e && l.opciones.some((o) => o.planId === e) ? e : l.opciones[0].planId));
        setEstado({ fase: 'elegir', opciones: l.opciones });
        return;
      case 'espera':
        setElegida((e) => (e && l.opciones.some((o) => o.planId === e) ? e : l.opciones[0].planId));
        setEstado({ fase: 'elegir', opciones: l.opciones, espera: { posicion: l.posicionEspera } });
        return;
      case 'pago-en-curso':
        void confirmar(l.pi);
        return;
      case 'rechazo':
        setEstado({ fase: 'no-se-puede', titulo: 'Ahora no se puede pagar esta clase', mensaje: l.mensaje, impago: l.codigo === 'impago' });
        return;
      case 'sin-pago-online':
        setEstado({
          fase: 'no-se-puede', titulo: 'Esta clase se paga en el estudio',
          mensaje: l.precioEspecial
            ? 'Esta clase tiene un precio especial: resérvala en el estudio.'
            : 'Ahora mismo el estudio no cobra esta clase desde la app. Escríbeles y te lo resuelven.',
        });
        return;
      case 'faltan-preguntas':
        setEstado({ fase: 'no-se-puede', titulo: 'Antes, unas preguntas del estudio', mensaje: 'Contéstalas y vuelve a intentarlo. No te hemos cobrado nada.' });
        return;
      case 'dos-pasos':
        onSegundoPaso();
        return;
      case 'sesion':
        setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: no se te ha cobrado nada.', sesionCaducada: true });
        return;
      default:
        setEstado({ fase: 'error', mensaje: l.mensaje });
    }
  }, [studioId, clase.id, spotId, confirmar, onSegundoPaso]);

  // UNA sola vez al abrir: es la pregunta «¿hay plaza para mí?», sin efectos en el servidor. ⚠️ Con la guarda: las
  // funciones cambian de identidad en cada render del padre (al confirmarse la plaza, la ficha se relee) y, sin ella,
  // la hoja volvía a «Comprobando…» encima de «Reservada».
  const arrancada = useRef(false);
  useEffect(() => {
    if (arrancada.current) return;
    arrancada.current = true;
    void comprobar();
  }, [comprobar]);

  // El cobro en el servidor (vuelve a comprobar la plaza). En la lista de espera, sin la clase: es la compra del bono.
  const pedirCobro = useCallback(async (op: OpcionDeClase, espera: boolean): Promise<InicioPagoClase | null> => {
    const pedir = () => iniciarPagoDeClase({
      studioId, planId: op.planId, socioId, sesionId: espera ? null : clase.id, spotId: espera ? null : spotId,
      codigoDescuento: op.tipo !== 'prueba' && codigoDicho ? codigo : null,
      aceptaCondiciones: textosLegales ? acepta : true,
    });
    let r = await pedir();
    // Otro intento suyo está creando el cobro (doble toque, otra pestaña): un segundo y otra vez.
    for (let i = 0; r.tipo === 'preparandose' && i < REINTENTOS_PREPARANDOSE; i++) {
      await new Promise((ok) => setTimeout(ok, 1000));
      if (!viva.current) return null;
      r = await pedir();
    }
    return viva.current ? r : null;
  }, [studioId, socioId, clase.id, spotId, codigo, codigoDicho, textosLegales, acepta]);

  // 2. «Continuar»: el cobro. El estado de carga se enciende ANTES de la petición.
  const continuar = useCallback(async (opciones: OpcionDeClase[], espera?: Espera) => {
    const op = opciones.find((o) => o.planId === elegida);
    if (!op) return;
    const plan = planDeOpcion(planes, op, studioId);
    setFalloExpres(null);
    setEstado({ fase: 'preparando', opciones, espera });
    if (op.tipo === 'prueba' && op.gratis) {
      // P07: la prueba gratis no pasa por Stripe: la reserva de siempre con `pruebaPlanId`.
      const g = await reservarPruebaGratis({ studioId, sesionId: clase.id, spotId, pruebaPlanId: op.planId });
      if (!viva.current) return;
      switch (g.tipo) {
        case 'confirmada':
          onReservada();
          setEstado({ fase: 'resuelto', desenlace: { tipo: 'confirmada', clase: null } });
          return;
        case 'lista_espera':
          setEstado({ fase: 'resuelto', desenlace: { tipo: 'prueba-en-espera', posicion: g.posicion } });
          return;
        case 'rechazo-prueba': {
          const resto = opciones.filter((o) => o.tipo !== 'prueba');
          if (resto.length === 0) { setEstado({ fase: 'no-se-puede', titulo: 'Tu primera clase', mensaje: g.mensaje }); return; }
          setElegida(resto[0].planId);
          setEstado({ fase: 'elegir', opciones: resto, aviso: g.mensaje });
          return;
        }
        case 'rechazo':
          setEstado({ fase: 'no-se-puede', titulo: 'No hemos podido reservarla', mensaje: g.mensaje });
          return;
        case 'dos-pasos': onSegundoPaso(); return;
        case 'sesion':
          setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar.', sesionCaducada: true });
          return;
        default:
          setEstado({ fase: 'error', mensaje: g.mensaje, opciones });
      }
      return;
    }
    const r = await pedirCobro(op, !!espera);
    if (!r) return;
    switch (r.tipo) {
      case 'ok':
        setEstado({
          fase: 'pagando', opciones, plan, clientSecret: r.clientSecret,
          importe: r.total ?? (r.importe ?? op.importe) + r.matricula, descuento: r.descuento, matricula: r.matricula,
          customerSessionClientSecret: r.customerSessionClientSecret, motivoCodigo: r.motivoCodigo, espera,
        });
        return;
      case 'pago-en-curso':
        if (r.pi) { void confirmar(r.pi); return; }
        setEstado({ fase: 'error', mensaje: r.mensaje, opciones });
        return;
      case 'rechazo': {
        // P07: la prueba no vale (ya no es su primera visita, otra a medio pagar…): las demás opciones siguen.
        const resto = opciones.filter((o) => o.tipo !== 'prueba');
        if (r.codigo?.startsWith('prueba-') && resto.length > 0) {
          setElegida(resto[0].planId);
          setEstado({ fase: 'elegir', opciones: resto, aviso: r.mensaje });
          return;
        }
        // La plaza ya no está, o algo cambió: lo que diga el servidor, y nada de pago.
        setEstado({
          fase: 'no-se-puede', titulo: r.codigo === 'pago-a-medias' ? 'Tienes un pago a medias' : 'No hemos podido cobrarte',
          mensaje: r.mensaje, impago: r.codigo === 'impago',
        });
        return;
      }
      case 'preparandose':
        setEstado({ fase: 'error', mensaje: 'Estamos preparando tu pago. Inténtalo en un momento: no se te ha cobrado nada.', opciones });
        return;
      case 'faltan-preguntas':
        setEstado({ fase: 'no-se-puede', titulo: 'Antes, unas preguntas del estudio', mensaje: 'Contéstalas y vuelve a intentarlo. No te hemos cobrado nada.' });
        return;
      case 'dos-pasos':
        onSegundoPaso();
        return;
      case 'sesion':
        setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: no se te ha cobrado nada.', sesionCaducada: true });
        return;
      default:
        setEstado({ fase: 'error', mensaje: r.mensaje, opciones });
    }
  }, [elegida, planes, studioId, clase.id, spotId, pedirCobro, confirmar, onSegundoPaso, onReservada]);

  // Apple/Google Pay: el mismo cobro, creado tras el «sí» del dispositivo. Lo que no sea un cobro listo se cuenta en
  // la pantalla (y la hoja de Apple Pay se cancela sin cargo).
  const cobroExpres = useCallback(async (op: OpcionDeClase, espera: boolean): Promise<CobroCreado> => {
    setFalloExpres(null);
    const r = await pedirCobro(op, espera);
    if (!r) return { ok: false, mensaje: 'No se ha completado el pago. No te hemos cobrado nada.' };
    if (r.tipo === 'ok') {
      const total = r.total ?? (r.importe ?? op.importe) + r.matricula;
      if (r.motivoCodigo) return { ok: false, mensaje: `El código no se ha aplicado: ${r.motivoCodigo}. No te hemos cobrado nada.` };
      return { ok: true, clientSecret: r.clientSecret, total };
    }
    if (r.tipo === 'pago-en-curso' && r.pi) { void confirmar(r.pi); return { ok: false, mensaje: '' }; }
    if (r.tipo === 'dos-pasos') { onSegundoPaso(); return { ok: false, mensaje: '' }; }
    return { ok: false, mensaje: 'mensaje' in r && r.mensaje ? r.mensaje : 'No hemos podido cobrarte. No te hemos cobrado nada.' };
  }, [pedirCobro, confirmar, onSegundoPaso]);

  const sinCobro = !stripeAccountId || !publishableKey;
  const bloqueada = estado.fase === 'preparando' || estado.fase === 'confirmando' || confirmandoStripe || expresEnCurso;

  // La opción elegida y lo que costaría, con el código si el servidor lo dio por bueno. Es una ESTIMACIÓN para el
  // desglose y el botón: el importe que se cobra lo decide el servidor al crear el cobro (y es el que se enseña luego).
  const opciones = estado.fase === 'elegir' || estado.fase === 'preparando' ? estado.opciones : null;
  const espera = estado.fase === 'elegir' || estado.fase === 'preparando' ? estado.espera : undefined;
  const op = opciones?.find((o) => o.planId === elegida) ?? null;
  const admiteCodigo = !!op && !op.gratis && op.tipo !== 'prueba';
  const descuentoVisto = admiteCodigo && codigoDicho?.ok ? Math.min(codigoDicho.descuento, op.importe) : 0;
  const totalVisto = op ? totalDe(op, descuentoVisto) : 0;
  const puedeSeguir = !!op && !(textosLegales && !op.gratis && !acepta);
  const conOpciones = !!opciones && !(sinCobro && !opciones.some((o) => o.gratis));

  const pie = conOpciones && op ? (
    <div className="reserva__pie">
      {!op.gratis && !sinCobro && estado.fase === 'elegir' && (
        <PagoExpres
          // Con otro importe, otro Elements: el de Apple Pay enseña el que ve en pantalla.
          key={`${op.planId}:${totalVisto}`}
          publishableKey={publishableKey!} stripeAccountId={stripeAccountId!} importe={totalVisto}
          deshabilitado={!puedeSeguir}
          crearCobro={() => cobroExpres(op, !!espera)}
          onPagando={setExpresEnCurso}
          onPagado={(pi) => void (espera ? apuntar(pi) : confirmar(pi))}
          onTotalDistinto={(c) => setEstado({
            fase: 'pagando', opciones: opciones!, plan: planDeOpcion(planes, op, studioId), clientSecret: c.clientSecret,
            importe: c.total, descuento: descuentoVisto, matricula: Math.max(0, c.total - (op.importe - descuentoVisto)),
            customerSessionClientSecret: null, espera, totalCambiado: true,
          })}
          onFallo={(m) => setFalloExpres(m || null)}
        />
      )}
      <div className="reserva__pie-fila">
        <span className="reserva__precio t-num">{op.gratis ? 'Gratis' : euros(totalVisto)}</span>
        <Button loading={estado.fase === 'preparando'} disabled={!puedeSeguir || expresEnCurso} onClick={() => void continuar(opciones!, espera)}>
          {estado.fase === 'preparando'
            ? (op.gratis ? 'Reservando…' : espera ? 'Preparando el pago…' : 'Comprobando tu plaza…')
            : op.gratis ? 'Reservar gratis' : `Continuar · ${euros(totalVisto)}`}
        </Button>
      </div>
    </div>
  ) : undefined;

  return (
    <Sheet
      open onClose={bloqueada ? () => {} : onCerrar} label={`Pagar y reservar ${clase.nombre}`}
      completa={{ titulo: 'Reserva', pie, sinCerrar: bloqueada }}
    >
      <div className="reserva">
        <TarjetaClase clase={clase} />

        <div key={estado.fase} data-testid={'pagar-clase-' + estado.fase} className="reserva__fase a-fade">
          {estado.fase === 'comprobando' ? (
            <section className="reserva__caja" aria-busy>
              <h3>Elige cómo vienes</h3>
              <p role="status" className="t-meta">Comprobando la plaza…</p>
              <div className="reserva__esqueleto" aria-hidden><i /><i /><i /><i /></div>
            </section>
          ) : estado.fase === 'no-se-puede' ? (
            <section className="reserva__caja">
              <h3>{estado.titulo}</h3>
              <p role="alert" className="note note--warn">{estado.mensaje}</p>
              <div className="reserva__botones">
                {estado.impago && <Link href={hrefPagos} className="btn btn--primary" style={{ flex: 1 }}>Pagar lo pendiente</Link>}
                <Button variant="secondary" full={!estado.impago} onClick={onCerrar}>Cerrar</Button>
              </div>
            </section>
          ) : estado.fase === 'error' ? (
            <section className="reserva__caja">
              <p role="alert" className="note note--warn">{estado.mensaje}</p>
              <div className="reserva__botones">
                {estado.sesionCaducada
                  ? <Button full onClick={onSesionCaducada}>Volver a entrar</Button>
                  : <Button full onClick={() => void comprobar()}>Intentar de nuevo</Button>}
                <Button variant="secondary" onClick={onCerrar}>Cerrar</Button>
              </div>
            </section>
          ) : estado.fase === 'elegir' || estado.fase === 'preparando' ? (
            !conOpciones ? (
              <section className="reserva__caja">
                <p className="t-meta">Este estudio todavía no tiene los pagos activados en la app. Escríbeles y te lo resuelven.</p>
                <Button variant="secondary" full onClick={onCerrar}>Entendido</Button>
              </section>
            ) : (
              <>
                {estado.fase === 'elegir' && estado.aviso && (
                  <p role="status" className="note note--warn" data-testid="aviso-prueba">{estado.aviso}</p>
                )}
                {espera && (
                  <p role="status" className="note" data-testid="reserva-espera">
                    {`Esta clase está llena. Elige un bono y te apuntamos a la lista de espera${espera.posicion ? ` (serías la ${espera.posicion}.ª)` : ''}. Si se libera una plaza, entras sola y gastas una clase del bono; si no, el bono te sirve para otras clases.`}
                  </p>
                )}
                {falloExpres && <p role="alert" className="note note--warn" data-testid="fallo-expres">{falloExpres}</p>}
                <section className="reserva__caja">
                  <h3 id="reserva-opciones">{espera ? 'Elige tu bono' : 'Elige cómo vienes'}</h3>
                  <div role="radiogroup" aria-label="Cómo vienes a esta clase" className="reserva__chips opciones-pago">
                    {estado.opciones.filter((o) => o.gratis || !sinCobro).map((o) => (
                      <label key={o.planId} className="reserva__chip" data-plan={o.planId} data-elegida={elegida === o.planId ? '' : undefined}>
                        <input
                          type="radio" name="opcion-clase" value={o.planId} checked={elegida === o.planId}
                          disabled={estado.fase === 'preparando'} onChange={() => setElegida(o.planId)}
                        />
                        <span className="reserva__chip-nombre">{nombreOpcion(o)}</span>
                        <span className="reserva__chip-precio t-num">{precioOpcion(o)}</span>
                      </label>
                    ))}
                  </div>
                  {op && <p className="t-small t-dim reserva__detalle">{detalleOpcion(op)}</p>}
                </section>

                {!op?.gratis && (
                  <section className="reserva__caja">
                    <h3>Método de pago <span aria-hidden className="reserva__obligatorio">*</span></h3>
                    <p className="reserva__metodos t-small t-dim">Apple Pay o Google Pay con un toque, abajo. O con tarjeta (también las guardadas) al continuar.</p>
                  </section>
                )}

                {admiteCodigo && (
                  <section className="reserva__caja">
                    <h3>Descuento</h3>
                    {codigoDicho?.ok ? (
                      <div className="reserva__fila">
                        <span><b>{codigo}</b> <small className="t-dim">−{euros(descuentoVisto)}</small></span>
                        <button type="button" className="reserva__enlace" disabled={estado.fase === 'preparando'} onClick={() => { setCodigo(''); setCodigoDicho(null); }}>Quitar código</button>
                      </div>
                    ) : (
                      <button type="button" className="reserva__campo" disabled={estado.fase === 'preparando'} onClick={() => setPidiendoCodigo(true)}>
                        Código promocional
                      </button>
                    )}
                  </section>
                )}

                {op && !op.gratis && (
                  <details className="reserva__caja reserva__desglose" open>
                    <summary><h3>Desglose del precio</h3></summary>
                    <div className="reserva__linea"><span>{nombreOpcion(op)} <small className="t-dim">x1</small></span><span className="t-num">{euros(op.importe)}</span></div>
                    {descuentoVisto > 0 && <div className="reserva__linea"><span>Descuento</span><span className="t-num">−{euros(descuentoVisto)}</span></div>}
                    {op.matricula ? <div className="reserva__linea"><span>Matrícula <small className="t-dim">· solo la primera vez</small></span><span className="t-num">{euros(op.matricula)}</span></div> : null}
                    <div className="reserva__linea reserva__total"><span>Total</span><span className="t-num">{euros(totalVisto)}</span></div>
                  </details>
                )}

                {textosLegales && !op?.gratis && (
                  <label className="reserva__acepto t-small">
                    <input type="checkbox" checked={acepta} disabled={estado.fase === 'preparando'} onChange={(e) => setAcepta(e.target.checked)} />
                    <span>Acepto las condiciones y la política de privacidad del estudio.</span>
                  </label>
                )}
                <p className="t-small t-dim reserva__nota">{espera
                  ? 'El bono es tuyo aunque no llegues a entrar en esta clase. El cobro lo hace el estudio a través de Stripe.'
                  : 'Comprobamos tu plaza antes de cobrar. El cobro lo hace el estudio a través de Stripe.'}</p>
              </>
            )
          ) : estado.fase === 'pagando' ? (
            <>
              {estado.totalCambiado && (
                <p role="status" data-testid="total-cambiado" className="note note--warn">
                  {`El total final es ${euros(estado.importe)}: no te hemos cobrado nada. Págalo con tu tarjeta aquí debajo.`}
                </p>
              )}
              {estado.motivoCodigo && (
                <p role="status" data-testid="codigo-resultado" className="note note--warn">El código no se ha aplicado: {estado.motivoCodigo}.</p>
              )}
              {/* Sin descuento ni matrícula el total ya lo dice el propio pago (abajo): no se repite. */}
              {(estado.descuento > 0 || estado.matricula > 0) && (
              <details className="reserva__caja reserva__desglose" data-testid="desglose" open>
                <summary><h3>Desglose del precio</h3></summary>
                <div className="reserva__linea"><span>{estado.plan.nombre} <small className="t-dim">x1</small></span><span className="t-num">{euros(estado.importe - estado.matricula + estado.descuento)}</span></div>
                {estado.descuento > 0 && <div className="reserva__linea"><span>Descuento</span><span className="t-num">−{euros(estado.descuento)}</span></div>}
                {estado.matricula > 0 && <div className="reserva__linea"><span>Matrícula</span><span className="t-num">{euros(estado.matricula)}</span></div>}
                <div className="reserva__linea reserva__total"><span>Total</span><span className="t-num">{euros(estado.importe)}</span></div>
              </details>
              )}
              <section className="reserva__caja">
                <h3>Método de pago <span aria-hidden className="reserva__obligatorio">*</span></h3>
                {publishableKey && stripeAccountId && (
                  <CheckoutEmbebido
                    t={tokensDePago(capaNueva)}
                    plan={estado.plan}
                    clientSecret={estado.clientSecret}
                    publishableKey={publishableKey}
                    stripeAccountId={stripeAccountId}
                    importeTotal={estado.importe}
                    customerSessionClientSecret={estado.customerSessionClientSecret}
                    textoBoton={estado.espera ? `Pagar ${euros(estado.importe)} y apuntarme` : `Pagar ${euros(estado.importe)} y reservar`}
                    onProcesando={setConfirmandoStripe}
                    onExito={() => {
                      setConfirmandoStripe(false);
                      const pi = piDeClientSecret(estado.clientSecret);
                      if (estado.espera) void apuntar(pi);
                      else if (pi) void confirmar(pi);
                      else setEstado({ fase: 'resuelto', desenlace: { tipo: 'tarda' } });
                    }}
                    onCerrar={onCerrar}
                  />
                )}
              </section>
            </>
          ) : estado.fase === 'confirmando' ? (
            <div role="status" aria-live="polite" className="reserva__en-curso">
              <span aria-hidden className="reserva__aro" />
              <h3>{estado.espera ? 'Pago hecho. Apuntándote a la lista de espera…' : 'Pago hecho. Confirmando tu plaza…'}</h3>
              <p className="t-meta">Tarda unos segundos; no tienes que hacer nada.</p>
            </div>
          ) : (
            <section className="reserva__caja">
              <Desenlace d={estado.desenlace} clase={clase} onCerrar={onCerrar} hrefMisReservas={hrefMisReservas} hrefMensajes={hrefMensajes} onApuntar={() => void apuntar(null)} />
            </section>
          )}
        </div>
      </div>

      {pidiendoCodigo && op && (
        <HojaCodigo
          inicial={codigo}
          onCerrar={() => setPidiendoCodigo(false)}
          comprobar={async (texto) => {
            const r = await comprobarCodigo(studioId, texto, op.importe, socioId);
            if (r.ok) { setCodigo(texto); setCodigoDicho({ ok: true, descuento: r.descuento }); setPidiendoCodigo(false); return null; }
            return r.motivo;
          }}
        />
      )}
    </Sheet>
  );
}

/** «Código promocional» en su propia hoja (referencia): lo comprueba el servidor; aquí no se resta nada. */
function HojaCodigo({ inicial, onCerrar, comprobar }: {
  inicial: string; onCerrar: () => void; comprobar: (codigo: string) => Promise<string | null>;
}) {
  const [texto, setTexto] = useState(inicial);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [comprobando, setComprobando] = useState(false);
  const aplicar = async () => {
    const t = texto.trim();
    if (!t || comprobando) return;
    setComprobando(true);
    const m = await comprobar(t);
    setComprobando(false);
    setMotivo(m);
  };
  return (
    <Sheet open onClose={onCerrar} label="Descuento">
      <h2 className="t-title">Descuento</h2>
      <form className="reserva__codigo" onSubmit={(e) => { e.preventDefault(); void aplicar(); }}>
        <input
          className="input" value={texto} autoFocus
          onChange={(e) => { setTexto(e.target.value.toUpperCase()); setMotivo(null); }}
          placeholder="Código promocional" aria-label="Código promocional"
          autoCapitalize="characters" autoCorrect="off" spellCheck={false}
        />
        <Button type="submit" loading={comprobando} disabled={!texto.trim()}>Aplicar</Button>
      </form>
      {motivo && <p role="status" data-testid="codigo-resultado" className="note note--warn" style={{ marginTop: 10 }}>{motivo}</p>}
    </Sheet>
  );
}

function Desenlace({ d, clase, onCerrar, hrefMisReservas, hrefMensajes, onApuntar }: {
  d: Resultado; clase: { nombre: string; fecha: string; hora: string };
  onCerrar: () => void; hrefMisReservas: string; hrefMensajes: string;
  /** El bono ya está: volver a intentar SOLO lo de apuntarse (sin cobrar nada). */
  onApuntar: () => void;
}) {
  if (d.tipo === 'confirmada') {
    return (
      <div className="a-pop" style={{ textAlign: 'center', padding: '8px 0 4px' }}>
        <Sello />
        <h3 className="t-title" style={{ marginTop: 14 }}>Reservada</h3>
        <p className="t-meta" data-testid="reserva-pagada-confirmada" style={{ marginTop: 6 }}>{clase.nombre} · {fechaLarga(clase.fecha)} · {clase.hora}</p>
        <Link href={hrefMisReservas} className="btn btn--primary" style={{ display: 'flex', marginTop: 14 }}>Ver mi reserva</Link>
        <Button full variant="secondary" onClick={onCerrar} style={{ marginTop: 8 }}>Cerrar</Button>
      </div>
    );
  }
  let titulo: string;
  let cuerpo: string;
  switch (d.tipo) {
    case 'compensada': ({ titulo, cuerpo } = textoCompensacion(d.compensacion, fechaLarga)); break;
    case 'lista_espera': titulo = 'Estás en la lista de espera'; cuerpo = 'La clase se llenó mientras pagabas. Te avisamos si se libera una plaza; lo que has pagado queda a tu favor.'; break;
    case 'pendiente_aprobacion': titulo = 'Tu reserva espera al estudio'; cuerpo = 'En esta clase el estudio aprueba cada reserva. Te avisamos en cuanto conteste.'; break;
    case 'ya_tenia_plaza': titulo = 'Ya tenías esta clase'; cuerpo = 'No te hemos reservado otra plaza. Lo que has pagado queda a tu favor.'; break;
    case 'reembolsada': titulo = 'El estudio te ha devuelto el dinero'; cuerpo = 'Este pago ya no cuenta para esta clase.'; break;
    case 'prueba-en-espera':
      titulo = d.posicion ? `Estás la ${d.posicion}.ª en la lista de espera` : 'Estás en la lista de espera';
      cuerpo = 'La clase está llena. Si se libera una plaza te avisamos, y tu clase de prueba sigue disponible para otra clase.';
      break;
    case 'fallida': titulo = 'Pago hecho, pero sin plaza'; cuerpo = 'No hemos podido darte la plaza. El estudio ya lo sabe y te lo resuelve.'; break;
    case 'espera-apuntada':
      titulo = d.posicion ? `Estás la ${d.posicion}.ª en la lista de espera` : 'Estás en la lista de espera';
      cuerpo = 'Tu bono ya está activo. Si se libera una plaza entras sola, te avisamos y gastas una clase del bono.';
      break;
    case 'bono-sin-apuntar':
      titulo = 'Tu bono está activo';
      cuerpo = `Pero no hemos podido apuntarte a la lista de espera: ${d.mensaje.replace(/\.$/, '')}. Puedes usar el bono en otra clase.`;
      break;
    case 'bono-tarda':
      titulo = 'Tu pago está hecho';
      cuerpo = 'Tu bono se está activando. En cuanto esté, apúntate a la lista de espera desde la clase; no vuelvas a pagar.';
      break;
    default:
      // Se agotó la espera: el pago está, la plaza se está confirmando. Nunca un ✓ ni «vuelve a pagar».
      titulo = 'Tu pago está hecho';
      cuerpo = 'Tu plaza se está confirmando. Te avisamos en cuanto esté; no vuelvas a pagar. Si en un rato no la ves en tus reservas, escribe al estudio.';
  }
  return (
    <div role="status" data-testid={'pago-clase-' + d.tipo} style={{ padding: '8px 0 4px' }}>
      <h3 className="t-title">{titulo}</h3>
      <p className="t-meta" style={{ marginTop: 6, lineHeight: 1.55 }}>{cuerpo}</p>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        {d.tipo === 'bono-sin-apuntar' && <Button onClick={onApuntar} style={{ flex: 1 }}>Intentar apuntarme</Button>}
        {d.tipo === 'tarda' || d.tipo === 'fallida' || d.tipo === 'bono-tarda'
          ? <Link href={hrefMensajes} className="btn btn--secondary" style={{ flex: 1 }}>Escribir al estudio</Link>
          : <Link href={hrefMisReservas} className="btn btn--secondary" style={{ flex: 1 }}>Mis reservas</Link>}
        <Button variant="secondary" onClick={onCerrar}>Cerrar</Button>
      </div>
    </div>
  );
}
