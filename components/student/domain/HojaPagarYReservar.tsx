'use client';

import { condicionesAceptadas, MENSAJE_CONDICIONES } from '@/lib/student/condiciones-pendientes';
import { useCondicionesAlAbrir } from '@/components/student/CondicionesPendientes';
import { useCallback, useEffect, useRef, useState } from 'react';
import { textoEsperaConBono } from '@/lib/student/texto-espera';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Sheet } from '@/components/student/ui/Sheet';
import { Button } from '@/components/student/ui/Button';
import { Sello } from '@/components/student/ui/Sello';
import { apuntarseEnListaDeEspera, clavePublicableStripe, comprobarCodigo } from '@/lib/student/comprar';
import { esperarReservaDePago, iniciarPagoDeClase, pedirOpcionesClase, pedirSesionDeTarjetas, reservarPruebaGratis, type DesenlacePagoClase } from '@/lib/student/pagar-clase';
import { REINTENTOS_PREPARANDOSE, textoCompensacion, type InicioPagoClase } from '@/lib/student/pagar-clase-reglas';
import { esperarCompraEntregada } from '@/lib/student/estado-compra';
import { confirmarReserva } from '@/lib/student/reservar';
import { PagoExpres, type CobroCreado } from '@/components/student/domain/PagoExpres';
import { DiagnosticoApplePay, type AvisosApplePay } from '@/components/student/domain/DiagnosticoApplePay';
import { diagnosticoPermitido } from '@/lib/student/diagnostico-wallet';
import { TarjetaEnLaReserva, type PuenteDeTarjeta } from '@/components/student/domain/TarjetaEnLaReserva';
import { TarjetaClase, type ClaseDeLaReserva } from '@/components/student/domain/ReservaKit';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';
import { estadoTrasError, mensajeTrasError, textoParaElla } from '@/lib/billing/error-de-pago';
import { euros, fechaLarga } from '@/lib/student/formato';
import type { OpcionDeClase } from '@/lib/reservar/opciones-de-clase';
import type { PlanTarifa } from '@/lib/types';

// Pagar y reservar UNA clase sin salir de su ficha (P06 · Fase A, 6-oct-2026).
//
// El orden es el de la decisión del fundador: se comprueba la plaza → se cobra →
// se reserva. Cada paso lo decide el SERVIDOR:
//   1. «Comprobando la plaza…»: /api/public/opciones-clase dice si hay sitio PARA
//      ELLA y con qué puede venir. Si no, su texto y nada de pago.
//   2. UNA sola pantalla: opciones, tarjeta (o Apple/Google Pay), descuento y total.
//      Al pulsar, /api/public/checkout-embebido con la clase: vuelve a comprobar la
//      plaza antes de crear el cobro, y hay un solo pago vivo por clase.
//   3. Stripe cobra, en la misma pantalla. Nunca un importe distinto del que se ve.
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
  /** Solo la prueba gratis: con cobro no se sale de 'elegir' (la tarjeta tiene que seguir montada). */
  | { fase: 'preparando'; opciones: OpcionDeClase[]; espera?: Espera }
  | { fase: 'confirmando'; pi: string; espera?: boolean }
  | { fase: 'resuelto'; desenlace: Resultado }
  | { fase: 'error'; mensaje: string; sesionCaducada?: boolean; opciones?: OpcionDeClase[] };

const nombreOpcion = (o: OpcionDeClase) => (o.tipo === 'suelta' ? 'Solo esta clase' : o.tipo === 'prueba' ? 'Tu primera clase' : o.nombre);
const cadaCuanto = (meses?: number) => ((meses ?? 1) > 1 ? `cada ${meses} meses` : 'cada mes');
const precioOpcion = (o: OpcionDeClase) => (o.agotada ? 'Completa' : o.gratis ? 'Gratis' : o.tipo === 'cuota' && (o.meses ?? 1) === 1 ? `${euros(o.importe)}/mes` : euros(o.importe));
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
  const condicionesListas = useCondicionesAlAbrir(onCerrar);
  const [estado, setEstado] = useState<Fase>({ fase: 'comprobando' });
  const [elegida, setElegida] = useState<string | null>(null);
  const [acepta, setAcepta] = useState(false);
  // Con tarjeta: desde que pulsa hasta que Stripe contesta. No se cierra ni se toca nada.
  const [pagandoTarjeta, setPagandoTarjeta] = useState(false);
  const [tarjetaLista, setTarjetaLista] = useState(false);
  // Lo elegido en el formulario de Stripe (la tarjeta entera, o Apple/Google Pay); hasta entonces no se puede pagar.
  const [tarjetaPuesta, setTarjetaPuesta] = useState<{ cartera?: string } | null>(null);
  const tarjeta = useRef<PuenteDeTarjeta>(null);
  const pulsado = useRef(false);
  const [sesionTarjetas, setSesionTarjetas] = useState<string | null>(null);
  // La cartera del dispositivo (la dice Stripe) y la pestaña elegida: «Tarjeta» de entrada, como la referencia.
  const [cartera, setCartera] = useState<'Apple Pay' | 'Google Pay' | null>(null);
  // Diagnóstico de Apple Pay: solo en estudios autorizados, y aun así tras cinco toques en «Método de pago».
  const conDiagnostico = diagnosticoPermitido(studioId, process.env.NEXT_PUBLIC_DIAGNOSTICO_WALLET_ESTUDIOS);
  const [toques, setToques] = useState(0);
  const [avisos, setAvisos] = useState<AvisosApplePay>({});
  const apuntarAviso = useCallback((cual: keyof AvisosApplePay, texto: string) => setAvisos((a) => (a[cual] === texto ? a : { ...a, [cual]: texto })), []);
  const [metodo, setMetodo] = useState<'tarjeta' | 'cartera'>('tarjeta');
  // El servidor cobraría otro total que el que se veía: no se cobra, se enseña el suyo y vuelve a decidir.
  const [ajuste, setAjuste] = useState<{ clave: string; total: number; matricula: number; descuento: number } | null>(null);
  // El último cobro creado en esta pantalla. Antes de crear otro se le pregunta a Stripe cómo quedó: si se perdió la
  // respuesta, ya está pagado; si no, se reintenta sobre el MISMO (nunca dos cobros por pulsar dos veces).
  const ultimoCobro = useRef<{ clave: string; cobro: Extract<CobroCreado, { ok: true }> } | null>(null);
  // Solo con `succeeded` en esta pantalla se dice «pago hecho»: en proceso (o sin saberlo), «pago en proceso».
  const [cobrado, setCobrado] = useState(false);
  // El código de descuento: solo se manda si el servidor lo dio por bueno (la misma función que el cobro).
  const [codigo, setCodigo] = useState('');
  const [codigoDicho, setCodigoDicho] = useState<{ ok: true; descuento: number } | null>(null);
  const [pidiendoCodigo, setPidiendoCodigo] = useState(false);
  // Apple/Google Pay: mientras crea el cobro y Stripe responde, la pantalla no se cierra. Lo que falle se dice aquí.
  const [expresEnCurso, setExpresEnCurso] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  // La respuesta de la lista de espera de una cuota completa.
  const [esperaCuota, setEsperaCuota] = useState<{ planId: string; texto: string } | null>(null);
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
      setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: tu pago no se pierde, no vuelvas a pagar.', sesionCaducada: true });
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
        setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: tu pago no se pierde, no vuelvas a pagar.', sesionCaducada: true });
        return;
      }
      if (c.tipo === 'tarda') { setEstado({ fase: 'resuelto', desenlace: { tipo: 'bono-tarda' } }); return; }
    }
    const r = await confirmarReserva(slug, clase.id, studioId, { online: true, spotId: null });
    if (!viva.current) return;
    if (r.state === 'confirmed') { onReservada(); setEstado({ fase: 'resuelto', desenlace: { tipo: 'confirmada', clase: null } }); return; }
    if (r.state === 'waitlisted') { onReservada(); setEstado({ fase: 'resuelto', desenlace: { tipo: 'espera-apuntada', posicion: r.posicionEspera ?? null } }); return; }
    if (r.state === 'session-expired') {
      setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: tu pago no se pierde, no vuelvas a pagar.', sesionCaducada: true });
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
        setElegida((e) => (e && l.opciones.some((o) => o.planId === e) ? e : (l.opciones.find((o) => !o.agotada) ?? l.opciones[0]).planId));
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
    void pedirSesionDeTarjetas(studioId).then((s) => { if (viva.current) setSesionTarjetas(s); });
  }, [comprobar, studioId]);

  // El cobro en el servidor (vuelve a comprobar la plaza). En la lista de espera, sin la clase: es la compra del bono.
  const pedirCobro = useCallback(async (op: OpcionDeClase, espera: boolean, pagoAnterior?: string): Promise<InicioPagoClase | null> => {
    const pedir = () => iniciarPagoDeClase({
      studioId, planId: op.planId, socioId, sesionId: espera ? null : clase.id, spotId: espera ? null : spotId,
      codigoDescuento: op.tipo !== 'prueba' && codigoDicho ? codigo : null,
      aceptaCondiciones: textosLegales ? acepta : true, pagoAnterior,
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

  // La prueba gratis (P07) no pasa por Stripe: la reserva de siempre con `pruebaPlanId`.
  const reservarGratis = useCallback(async (op: OpcionDeClase, opciones: OpcionDeClase[], espera?: Espera) => {
    setFallo(null);
    if (!(await condicionesAceptadas())) { setFallo(MENSAJE_CONDICIONES); return; }
    setEstado({ fase: 'preparando', opciones, espera });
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
  }, [studioId, clase.id, spotId, onSegundoPaso, onReservada]);

  // El cobro, para tarjeta y para Apple/Google Pay. Lo que no sea un cobro listo se cuenta en la pantalla; lo que la
  // cambia va en `luego`.
  const crearCobro = async (op: OpcionDeClase, opciones: OpcionDeClase[], espera?: Espera): Promise<CobroCreado> => {
    setFallo(null);
    const no = (mensaje: string, luego?: () => void): CobroCreado => ({ ok: false, mensaje, luego });
    const clave = `${op.planId}|${codigoDicho ? codigo : ''}|${espera ? 'espera' : ''}`;
    const previo = ultimoCobro.current;
    let cerrado: string | undefined;
    if (previo) {
      const s = tarjeta.current?.stripe;
      const visto = s ? await s.retrievePaymentIntent(previo.cobro.clientSecret).catch(() => null) : null;
      if (!visto?.paymentIntent) return no('No podemos comprobar tu pago anterior. Mira tus reservas antes de volver a pagar.');
      const { status } = visto.paymentIntent;
      if (status === 'succeeded' || status === 'processing') {
        const pi = piDeClientSecret(previo.cobro.clientSecret);
        return no('', () => { setCobrado(status === 'succeeded'); if (previo.clave.endsWith('|espera')) void apuntar(pi); else if (pi) void confirmar(pi); });
      }
      if (status !== 'canceled' && previo.clave === clave) return previo.cobro;
      // Cerrado: se sigue recordando hasta tener otro, para reenviarlo si la petición falla y vuelve a pulsar.
      if (status === 'canceled') cerrado = previo.cobro.clientSecret;
    }
    const r = await pedirCobro(op, !!espera, cerrado);
    if (!r) return no('No se ha completado el pago. No te hemos cobrado nada.');
    switch (r.tipo) {
      case 'ok':
        if (r.motivoCodigo) {
          setCodigo('');
          setCodigoDicho(null);
          return no(`El código no se ha aplicado: ${r.motivoCodigo}. No te hemos cobrado nada: revisa el total.`);
        }
      {
        const cobro = { ok: true as const, clientSecret: r.clientSecret, total: r.total ?? (r.importe ?? op.importe) + r.matricula, matricula: r.matricula, descuento: r.descuento };
        ultimoCobro.current = { clave, cobro };
        return cobro;
      }
      case 'pago-en-curso': {
        const pi = r.pi;
        return pi ? no('', () => void confirmar(pi)) : no(r.mensaje);
      }
      case 'rechazo': {
        // P07: la prueba no vale (ya no es su primera visita, otra a medio pagar…): las demás opciones siguen.
        const resto = opciones.filter((o) => o.tipo !== 'prueba');
        if (r.codigo?.startsWith('prueba-') && resto.length > 0) {
          return no('', () => { setElegida(resto[0].planId); setEstado({ fase: 'elegir', opciones: resto, aviso: r.mensaje, espera }); });
        }
        // La plaza ya no está, o algo cambió: lo que diga el servidor, y nada de pago.
        return no('', () => setEstado({
          fase: 'no-se-puede', titulo: r.codigo === 'pago-a-medias' ? 'Tienes un pago a medias' : r.codigo === 'ya-pagado' ? 'No pagues otra vez' : 'No hemos podido cobrarte',
          mensaje: r.mensaje, impago: r.codigo === 'impago',
        }));
      }
      case 'preparandose': return no('Estamos preparando tu pago. Inténtalo en un momento: no se te ha cobrado nada.');
      case 'faltan-preguntas':
        return no('', () => setEstado({ fase: 'no-se-puede', titulo: 'Antes, unas preguntas del estudio', mensaje: 'Contéstalas y vuelve a intentarlo. No te hemos cobrado nada.' }));
      case 'dos-pasos': return no('', onSegundoPaso);
      case 'sesion':
        return no('', () => setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: no se te ha cobrado nada.', sesionCaducada: true }));
      default: return no(r.mensaje);
    }
  };

  const sinCobro = !stripeAccountId || !publishableKey;
  const ocupada = estado.fase === 'preparando' || pagandoTarjeta || expresEnCurso;
  const bloqueada = ocupada || estado.fase === 'confirmando';

  // La opción elegida y lo que costaría, con el código si el servidor lo dio por bueno. Es una ESTIMACIÓN para el
  // desglose y el botón: el importe que se cobra lo decide el servidor al crear el cobro (y es el que se enseña luego).
  const opciones = estado.fase === 'elegir' || estado.fase === 'preparando' ? estado.opciones : null;
  const espera = estado.fase === 'elegir' || estado.fase === 'preparando' ? estado.espera : undefined;
  const op = opciones?.find((o) => o.planId === elegida) ?? null;
  // La pantalla «Reserva» es la de ESTA clase (la prueba gratis o la clase suelta); tocar un bono o una cuota lleva a
  // «Pago», con su ficha, y la X vuelve. Sin ninguna de las dos (solo bonos), las píldoras se eligen en la misma pantalla.
  const base = opciones?.find((o) => o.tipo === 'prueba') ?? opciones?.find((o) => o.tipo === 'suelta') ?? null;
  const enPago = !espera && !!op && !!base && op.tipo !== 'suelta' && op.tipo !== 'prueba';
  const hayPrueba = !!opciones?.some((o) => o.tipo === 'prueba');
  const admiteCodigo = !!op && !op.gratis && op.tipo !== 'prueba';
  const descuentoVisto = admiteCodigo && codigoDicho?.ok ? Math.min(codigoDicho.descuento, op.importe) : 0;
  const claveAjuste = op ? `${op.planId}|${descuentoVisto > 0 ? codigo : ''}` : '';
  const totalDelServidor = ajuste && ajuste.clave === claveAjuste ? ajuste.total : null;
  const totalVisto = totalDelServidor ?? (op ? totalDe(op, descuentoVisto) : 0);
  // Con el cobro ya creado, el desglose es el del SERVIDOR, sin deducir nada por resta.
  const delServidor = totalDelServidor !== null ? ajuste : null;
  const matriculaVista = delServidor ? delServidor.matricula : (op?.matricula ?? 0);
  const descuentoDesglose = delServidor ? delServidor.descuento : descuentoVisto;
  const importeDesglose = !op ? 0 : delServidor ? Math.round((delServidor.total - delServidor.matricula + delServidor.descuento) * 100) / 100 : op.importe;
  const centimos = Math.round(totalVisto * 100);
  const conCobro = !!op && !op.gratis && !op.agotada && !sinCobro;
  // Sin cobro (opción gratis o por debajo del mínimo) no hay cartera: queda el botón de siempre.
  // La cuota guarda la tarjeta para renovarse: el botón aparte no vale para eso (Apple Pay sigue en el formulario).
  const esCuota = op?.tipo === 'cuota';
  const enCartera = conCobro && centimos >= 50 && !!cartera && !esCuota && metodo === 'cartera';
  const puedeSeguir = !!op && !(textosLegales && !op.gratis && !acepta);
  const conOpciones = !!opciones && !(sinCobro && !opciones.some((o) => o.gratis));

  // Con tarjeta, todo desde este botón: datos → cobro en el servidor → confirmación, sin cambiar de pantalla.
  const pagarConTarjeta = async () => {
    const t = tarjeta.current;
    if (!op || !opciones || !t || pulsado.current) return;
    pulsado.current = true;
    // Antes de tapar la pantalla con «Compra en curso»: la hoja de condiciones tiene que verse, y sin respuesta no se cobra.
    if (!(await condicionesAceptadas())) { pulsado.current = false; setFallo(MENSAJE_CONDICIONES); return; }
    setPagandoTarjeta(true);
    setFallo(null);
    // Hasta aquí no ha salido ningún cargo: si algo falla antes, se puede decir.
    let confirmando = false;
    try {
      t.elements.update({ amount: centimos });
      // Antes de crear nada: si la tarjeta está incompleta, el propio formulario lo marca.
      const { error: alRecoger } = await t.elements.submit();
      if (alRecoger) {
        // Con Apple/Google Pay esto es cerrar su hoja sin pagar: el texto de Stripe habla de una tarjeta que no hay.
        setFallo(tarjetaPuesta?.cartera
          ? `No se ha completado el pago con ${tarjetaPuesta.cartera}. No te hemos cobrado nada.`
          : textoParaElla(alRecoger, 'Revisa los datos de la tarjeta. No te hemos cobrado nada.'));
        return;
      }
      const cobro = await crearCobro(op, opciones, espera);
      if (!viva.current) return;
      if (!cobro.ok) { setFallo(cobro.mensaje || null); cobro.luego?.(); return; }
      if (Math.round(cobro.total * 100) !== centimos) { setAjuste({ clave: claveAjuste, total: cobro.total, matricula: cobro.matricula, descuento: cobro.descuento }); return; }
      confirmando = true;
      let reloj: ReturnType<typeof setTimeout> | undefined;
      const r = await Promise.race([
        t.stripe.confirmPayment({
          elements: t.elements, clientSecret: cobro.clientSecret,
          confirmParams: { return_url: window.location.href }, redirect: 'if_required',
        }),
        new Promise<never>((_, no) => { reloj = setTimeout(() => no(new Error('sin respuesta')), 90_000); }),
      ]).finally(() => clearTimeout(reloj));
      if (!viva.current) return;
      // Con error también puede estar pagado (la misma compra, desde otra pestaña): se mira cómo quedó el cobro.
      const quedo = r.error ? await estadoTrasError(t.stripe, cobro.clientSecret, r.error) : r.paymentIntent?.status;
      if (!viva.current) return;
      if (quedo !== 'succeeded' && quedo !== 'processing') {
        setFallo(!r.error ? 'El pago no se ha completado. No te hemos cobrado nada.'
          : mensajeTrasError(quedo, r.error));
        return;
      }
      const pi = piDeClientSecret(cobro.clientSecret);
      setCobrado(quedo === 'succeeded');
      if (espera) void apuntar(pi);
      else if (pi) void confirmar(pi);
      else setEstado({ fase: 'resuelto', desenlace: { tipo: 'tarda' } });
    } catch {
      // Ni «cobrado» ni «no cobrado»: no lo sabemos.
      if (viva.current) {
        setFallo(confirmando
          ? 'No sabemos si el pago se ha completado. Antes de volver a pagar, mira tus reservas o escribe al estudio.'
          : 'No se ha podido iniciar el pago. No te hemos cobrado nada.');
      }
    } finally {
      pulsado.current = false;
      if (viva.current) setPagandoTarjeta(false);
    }
  };

  const textoPagar = !op ? '' : op.gratis ? 'Reservar gratis' : espera ? 'Pagar y apuntarme' : enPago ? 'Comprar ahora' : 'Reservar ahora';

  // Cuota sin plaza (I-048): ni botón de pago ni cartera; con la lista activa, apuntarse (no reserva ni cobra nada).
  const apuntarALaCuota = async (planId: string) => {
    if (pulsado.current) return;
    pulsado.current = true;
    try {
      const r = await apuntarseEnListaDeEspera(studioId, planId);
      if (viva.current) setEsperaCuota({ planId, texto: r.ok ? `Estás en la lista de espera (eres la número ${r.posicion}). No se te ha cobrado nada: te avisaremos si queda plaza.` : r.error });
    } finally {
      pulsado.current = false;
    }
  };

  const pie = conOpciones && op?.agotada ? (
    <div className="reserva__pie">
      <p className="t-small reserva__cuota" data-testid="cuota-agotada">{`«${op.nombre}» está completa: ahora no quedan plazas.`}</p>
      {esperaCuota?.planId === op.planId
        ? <p role="status" className="t-small reserva__cuota">{esperaCuota.texto}</p>
        : op.conEspera && <Button full onClick={() => void apuntarALaCuota(op.planId)}>Avisarme cuando haya plaza</Button>}
    </div>
  ) : conOpciones && op ? (
    <div className="reserva__pie">
      {textosLegales && !op.gratis && (
        <label className="reserva__acepto t-small">
          <input type="checkbox" checked={acepta} disabled={ocupada} onChange={(e) => setAcepta(e.target.checked)} />
          <span>Acepto las condiciones y la política de privacidad del estudio.</span>
        </label>
      )}
      {/* Pegado al botón: lo que se cobra hoy y lo que se cobrará después, sin tener que buscarlo. */}
      {op.tipo === 'cuota' && (
        <p className="t-small reserva__cuota" data-testid="cuota-condiciones">
          {`Hoy pagas ${euros(totalVisto)}${importeDesglose === op.importe ? ', la cuota completa' : ''}. Se renueva y se cobra ${euros(op.importe)} ${cadaCuanto(op.meses)}.`}
        </p>
      )}
      <div className="reserva__pie-fila">
        <span className="reserva__precio t-num">{op.gratis ? 'Gratis' : euros(totalVisto)}</span>
        {conCobro && !esCuota && condicionesListas && (
          <div className="reserva__cartera" data-oculta={enCartera ? undefined : ''}>
            <PagoExpres
              // Con otro importe, otro Elements: el de Apple Pay enseña el que ve en pantalla.
              key={`${op.planId}:${totalVisto}`}
              publishableKey={publishableKey!} stripeAccountId={stripeAccountId!} importe={totalVisto} compra={enPago}
              deshabilitado={!puedeSeguir || pagandoTarjeta}
              crearCobro={() => crearCobro(op, opciones!, espera)}
              onPagando={setExpresEnCurso}
              onPagado={(pi, hecho) => { setCobrado(hecho); void (espera ? apuntar(pi) : confirmar(pi)); }}
              onTotalDistinto={(c) => setAjuste({ clave: claveAjuste, total: c.total, matricula: c.matricula, descuento: c.descuento })}
              onFallo={(m) => setFallo(m || null)}
              onDisponible={setCartera} onAviso={conDiagnostico ? apuntarAviso : undefined}
            />
          </div>
        )}
        {!enCartera && (
          <Button
            loading={estado.fase === 'preparando' || pagandoTarjeta}
            disabled={!puedeSeguir || expresEnCurso || (!op.gratis && !(tarjetaLista && tarjetaPuesta))}
            onClick={() => void (op.gratis ? reservarGratis(op, opciones!, espera) : pagarConTarjeta())}
          >
            {estado.fase === 'preparando' ? 'Reservando…' : pagandoTarjeta ? 'Pagando…' : <>{textoPagar} <ArrowRight size={18} aria-hidden /></>}
          </Button>
        )}
      </div>
    </div>
  ) : undefined;

  return (
    <Sheet
      open onClose={bloqueada ? () => {} : enPago ? () => setElegida(base!.planId) : onCerrar} label={`Pagar y reservar ${clase.nombre}`}
      completa={{ titulo: enPago ? 'Pago' : 'Reserva', pie, sinCerrar: bloqueada }}
    >
      <div className="reserva">
        {enPago && op ? (
          <section className="reserva__caja" data-testid="ficha-plan">
            <h3>{op.nombre}</h3>
            {esCuota ? (
              <p className="t-small t-dim reserva__detalle">{`Cuota: se renueva y se cobra ${cadaCuanto(op.meses)}.`}</p>
            ) : (
              <div className="reserva__plan-datos">
                <span><b className="t-num">{op.sesiones || 1}</b><small className="t-dim">{(op.sesiones || 1) === 1 ? 'clase' : 'clases'}</small></span>
                {op.validezDias ? <span><small className="t-dim">Caduca</small><small className="t-dim">después de {op.validezDias} días</small></span> : null}
              </div>
            )}
          </section>
        ) : <TarjetaClase clase={clase} />}

        {/* La misma clave al «preparar»: si se remontara, se perdería lo escrito. */}
        <div key={estado.fase === 'preparando' ? 'elegir' : estado.fase} data-testid={'pagar-clase-' + estado.fase} className="reserva__fase a-fade">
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
                    {`Esta clase está llena. Elige un bono y te apuntamos a la lista de espera${espera.posicion ? ` (serías la ${espera.posicion}.ª)` : ''}. ${textoEsperaConBono(clase.plazoEsperaMin)} Si no, el bono te sirve para otras clases.`}
                  </p>
                )}
                {fallo && <p role="alert" className="note note--warn" data-testid="fallo-pago">{fallo}</p>}
                {totalDelServidor !== null && (
                  <p role="status" data-testid="total-cambiado" className="note note--warn">
                    {`El total final es ${euros(totalDelServidor)}: no te hemos cobrado nada. Revisa el desglose y vuelve a pulsar.`}
                  </p>
                )}
                {enPago && !op?.agotada && (
                  <section className="reserva__caja">
                    <h3>Reserva automática</h3>
                    <p className="t-small t-dim reserva__detalle">{`Reservamos tu plaza en ${clase.nombre} (${fechaLarga(clase.fecha)} · ${clase.hora}) con esta compra.`}</p>
                  </section>
                )}

                {!enPago && (
                  <details className="reserva__caja reserva__plegable" open>
                    <summary><h3 id="reserva-opciones">{espera ? 'Elige tu bono' : 'Explora las membresías disponibles'}</h3></summary>
                    <div role="radiogroup" aria-label="Cómo vienes a esta clase" className="reserva__chips opciones-pago">
                      {estado.opciones.filter((o) => o.gratis || !sinCobro).map((o) => (
                        <label key={o.planId} className="reserva__chip" data-plan={o.planId} data-elegida={(!base || espera || hayPrueba) && elegida === o.planId ? '' : undefined}>
                          <input
                            type="radio" name="opcion-clase" value={o.planId} checked={elegida === o.planId}
                            disabled={ocupada} onChange={() => { setElegida(o.planId); setFallo(null); }}
                          />
                          <span className="reserva__chip-nombre">{nombreOpcion(o)}</span>
                          <span className="reserva__chip-precio t-num">{precioOpcion(o)}</span>
                        </label>
                      ))}
                    </div>
                  </details>
                )}

                {!op?.gratis && !op?.agotada && (
                  <section className="reserva__caja">
                    <h3 onClick={conDiagnostico ? () => setToques((n) => n + 1) : undefined}>Método de pago <span aria-hidden className="reserva__obligatorio">*</span></h3>
                    {conDiagnostico && toques >= 5 && <DiagnosticoApplePay cuenta={stripeAccountId} clave={publishableKey} avisos={avisos} />}
                    {esCuota && !enPago && <p className="t-small t-dim reserva__detalle">{`Cuota: se renueva y se cobra ${cadaCuanto(op!.meses)}.`}</p>}
                    {cartera && !esCuota && (
                      <div className="reserva__metodos" role="group" aria-label="Método de pago">
                        {(['tarjeta', 'cartera'] as const).map((m) => (
                          <button key={m} type="button" aria-pressed={metodo === m} disabled={ocupada} onClick={() => { setMetodo(m); setFallo(null); }}>
                            {m === 'tarjeta' ? 'Tarjeta' : cartera}
                          </button>
                        ))}
                      </div>
                    )}
                    {/* A la vista, sin botón que la abra: «Tarjeta» y «Apple Pay» se eligen aquí mismo. Siempre montada
                        mientras haya cobro (Stripe pierde lo escrito si se desmonta): con la otra pestaña, solo oculta. */}
                    {conCobro && centimos >= 50 && (
                      <div className="reserva__grupo" hidden={enCartera}>
                        <TarjetaEnLaReserva
                          // De cuota a suelta (o al revés) se monta OTRO formulario: `elements.update` no quita una opción que
                          // desaparece, y Stripe se quedaba con `off_session` para un cobro sin él («setup_future_usage»).
                          key={esCuota ? 'cuota' : 'suelto'}
                          publishableKey={publishableKey!} stripeAccountId={stripeAccountId!} importeCentimos={centimos}
                          sesionTarjetas={sesionTarjetas}
                          guardaParaRenovar={planes.find((p) => p.id === op!.planId)?.tipo === 'MENSUAL'}
                          puenteRef={tarjeta} onListo={setTarjetaLista} onPuesta={setTarjetaPuesta} conCartera={!!cartera && !esCuota}
                        />
                      </div>
                    )}
                    {admiteCodigo && (
                      <div className="reserva__grupo">
                        <p className="reserva__rotulo">Descuento</p>
                        {codigoDicho?.ok ? (
                          <div className="reserva__fila">
                            <span><b>{codigo}</b> <small className="t-dim">−{euros(descuentoVisto)}</small></span>
                            <button type="button" className="reserva__enlace" disabled={ocupada} onClick={() => { setCodigo(''); setCodigoDicho(null); }}>Quitar código</button>
                          </div>
                        ) : (
                          <button type="button" className="reserva__campo" disabled={ocupada} onClick={() => setPidiendoCodigo(true)}>
                            Código promocional
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {op && !op.gratis && !op.agotada && (
                  <details className="reserva__caja reserva__desglose" open>
                    <summary><h3>Desglose del precio</h3></summary>
                    <div className="reserva__linea"><span>{nombreOpcion(op)} <small className="t-dim">x1</small></span><span className="t-num">{euros(importeDesglose)}</span></div>
                    {descuentoDesglose > 0 && <div className="reserva__linea"><span>Descuento</span><span className="t-num">−{euros(descuentoDesglose)}</span></div>}
                    {matriculaVista > 0 ? <div className="reserva__linea"><span>Matrícula <small className="t-dim">· solo la primera vez</small></span><span className="t-num">{euros(matriculaVista)}</span></div> : null}
                    <div className="reserva__linea reserva__total"><span>Total</span><span className="t-num">{euros(totalVisto)}</span></div>
                  </details>
                )}

              </>
            )
          ) : estado.fase === 'confirmando' ? (
            <div role="status" aria-live="polite" className="reserva__en-curso">
              <span aria-hidden className="reserva__aro" />
              <h3>{cobrado ? 'Pago hecho.' : 'Pago en proceso.'} {estado.espera ? 'Apuntándote a la lista de espera…' : 'Confirmando tu plaza…'}</h3>
              <p className="t-meta">{cobrado ? 'Tarda unos segundos; no tienes que hacer nada.' : 'Si tu banco aún lo está procesando, puede tardar. No vuelvas a pagar.'}</p>
            </div>
          ) : (
            <section className="reserva__caja">
              <Desenlace d={estado.desenlace} cobrado={cobrado} clase={clase} onCerrar={onCerrar} hrefMisReservas={hrefMisReservas} hrefMensajes={hrefMensajes} onApuntar={() => void apuntar(null)} />
            </section>
          )}
        </div>
      </div>

      {(pagandoTarjeta || expresEnCurso) && (
        <div role="status" className="reserva__tapando">
          <span aria-hidden className="reserva__aro" />
          <h3>Compra en curso…</h3>
        </div>
      )}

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

function Desenlace({ d, cobrado, clase, onCerrar, hrefMisReservas, hrefMensajes, onApuntar }: {
  d: Resultado; cobrado: boolean; clase: ClaseDeLaReserva;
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
      cuerpo = `Tu bono ya está activo. ${textoEsperaConBono(clase.plazoEsperaMin)}`;
      break;
    case 'bono-sin-apuntar':
      titulo = 'Tu bono está activo';
      cuerpo = `Pero no hemos podido apuntarte a la lista de espera: ${d.mensaje.replace(/\.$/, '')}. Puedes usar el bono en otra clase.`;
      break;
    case 'bono-tarda':
      titulo = cobrado ? 'Tu pago está hecho' : 'Tu pago está en proceso';
      cuerpo = 'Tu bono se está activando. En cuanto esté, apúntate a la lista de espera desde la clase; no vuelvas a pagar.';
      break;
    default:
      // Se agotó la espera: el pago está, la plaza se está confirmando. Nunca un ✓ ni «vuelve a pagar».
      titulo = cobrado ? 'Tu pago está hecho' : 'Tu pago está en proceso';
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
