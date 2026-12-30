'use client';

import { condicionesAceptadas, MENSAJE_CONDICIONES } from '@/lib/student/condiciones-pendientes';
import { useCondicionesAlAbrir } from '@/components/student/CondicionesPendientes';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { textoEsperaConBono } from '@/lib/student/texto-espera';
import { mensajeConfirmarReserva } from '@/lib/reserva-confirmacion-mensaje';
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
import { TarjetaEnLaReserva, type PuenteDeTarjeta, type TarjetaPuesta } from '@/components/student/domain/TarjetaEnLaReserva';
import { FilaQueAbre, PieDeEspera, Plegable, TarjetaClase, TarjetasDeEspera, type ClaseDeLaReserva } from '@/components/student/domain/ReservaKit';
import { ClaseFijaEnLaReserva } from '@/components/student/domain/ClaseFijaEnLaReserva';
import { PlazaEnLaReserva, type Huecos } from '@/components/student/domain/ElegirHueco';
import { pideHueco, SIN_MAS_PLAZAS } from '@/lib/student/huecos-sala';
import { AutoReservable } from '@/components/student/domain/AutoReservable';
import { FirmaAcuerdos } from '@/components/student/FirmaAcuerdos';
import { getEstadoFirma, type EstadoFirmaRemoto } from '@/lib/student/firma-acuerdos';
import { TEXTOS_PLAZA_FIJA as T } from '@/lib/student/plaza-fija-textos';
import { tieneCuotaQueCubre } from '@/lib/student/plaza-fija';
import { hoyEnEstudio } from '@/lib/utils';
import { invalidarCatalogo } from '@/lib/student/catalogo';
import { piDeClientSecret } from '@/lib/billing/estado-pago-publico';
import { estadoTrasError, mensajeTrasError, textoParaElla } from '@/lib/billing/error-de-pago';
import { euros, fechaLarga } from '@/lib/student/formato';
import type { OpcionDeClase } from '@/lib/reservar/opciones-de-clase';
import type { PlanTarifa } from '@/lib/types';
import { detalleDeOpcion, SelectorDeOpciones } from '@/components/student/domain/SelectorDeOpciones';
import { codigoPorRevalidar, descuentoVisible, puedeConfirmar, type CodigoDicho } from '@/lib/student/seleccion-de-pago';
import { esPilotoMetodoDePago } from '@/lib/pilotos';

// Pagar y reservar UNA clase sin salir de su ficha (P06 · Fase A, 6-oct-2026).
//
// El orden es el de la decisión del fundador: se comprueba la plaza → se cobra →
// se reserva. Cada paso lo decide el SERVIDOR:
//   1. «Comprobando la plaza…»: /api/public/opciones-clase dice si hay sitio PARA
//      ELLA y con qué puede venir. Si no, su texto y nada de pago.
//   2. Dos pasos en la misma pantalla, como la referencia. El primero: acuerdos, opciones,
//      tarjeta (o Apple/Google Pay) y descuento; «Continuar» NO cobra: dice lo que falta o
//      pasa al segundo, el resumen con el total, la plaza en la sala y el botón de pagar. Al pulsarlo,
//      /api/public/checkout-embebido con la clase: vuelve a comprobar la plaza antes de
//      crear el cobro, y hay un solo pago vivo por clase.
//   3. Stripe cobra, en el segundo paso (el primero sigue montado: Stripe pierde lo escrito
//      si se desmonta). Nunca un importe distinto del que se ve.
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

/** En el desglose. Con la clase suelta se compra la clase, y se la llama por su nombre. */
const nombreOpcion = (o: OpcionDeClase, clase: string) => (o.tipo === 'suelta' ? clase : o.tipo === 'prueba' ? 'Tu primera clase' : o.nombre);
/** El sitio que eligió ya no vale: se dice y elige otro, sin salir del resumen. */
const OTRO_SITIO = new Set(['spot-ocupado', 'spot-no-disponible']);
/** Lo que tarda en entrar el otro paso (`--dur-pantalla`). */
const CAMBIO_DE_PASO_MS = 420;
const cadaCuanto = (meses?: number) => ((meses ?? 1) > 1 ? `cada ${meses} meses` : 'cada mes');
/** Un aviso nuevo se lleva a la vista: si no, con la pantalla bajada, se escribía donde no miraba nadie. */
const aLaVista = (n: HTMLElement | null) => { n?.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
/** Lo que se suma al elegir una opción: el plan, menos el código (si el servidor lo dio por bueno), más la matrícula. */
const totalDe = (o: OpcionDeClase, descuento: number) => (o.gratis ? 0 : Math.max(0, o.importe - descuento) + (o.matricula ?? 0));

export function HojaPagarYReservar({
  slug, studioId, socioId, clase, huecos = null, planes, stripeAccountId, textosLegales, onCerrar, onReservada,
  onSesionCaducada, onSegundoPaso, hrefPagos, hrefMisReservas, hrefMensajes, atrasRef, directa = false, cancelacion = null, franja = null,
}: {
  /** La franja de la clase, para ofrecerla como «Clase fija» si se repite. */
  franja?: { salaId: string; tipoClaseId: string; ventanaCancelacionHoras: number } | null;
  /** Se llega desde el horario: la pantalla la trae y se la lleva la propia navegación (`Sheet`). */
  directa?: boolean;
  /** Hasta cuándo se cancela gratis, como en la ficha. */
  cancelacion?: string | null;
  /** El estudio, para apuntarla a la lista de espera tras comprar el bono (la reserva de siempre). */
  slug: string;
  studioId: string;
  socioId: string | null;
  clase: ClaseDeLaReserva;
  /** Los sitios de la sala, si tiene mapa: elige el suyo en el resumen, antes de pagar. */
  huecos?: Huecos | null;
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
  /** «Atrás» del navegador: aquí se deja dicho si la hoja se lo queda (devuelve true) en vez de cerrarse. */
  atrasRef?: { current: (conLaX: boolean) => boolean };
}) {
  const condicionesListas = useCondicionesAlAbrir(onCerrar);
  const [estado, setEstado] = useState<Fase>({ fase: 'comprobando' });
  /** 1: con qué viene y cómo paga. 2: el resumen, con el botón que cobra. */
  const [paso, setPaso] = useState<1 | 2>(1);
  /** Recién cambiado de paso: no se toca nada hasta que el resumen está delante (`Sheet.quieta`). */
  const [cambiando, setCambiando] = useState(false);
  const relojDePaso = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const irAlPaso = (p: 1 | 2) => {
    setPaso(p);
    setCambiando(true);
    clearTimeout(relojDePaso.current);
    relojDePaso.current = setTimeout(() => setCambiando(false), CAMBIO_DE_PASO_MS);
  };
  /** El sitio elegido en la sala, y los que el servidor acaba de decir que ya no están (el aforo en vivo puede tardar). */
  const [plaza, setPlaza] = useState<string | null>(null);
  const [perdidas, setPerdidas] = useState<readonly string[]>([]);
  const [eligiendoPlaza, setEligiendoPlaza] = useState(false);
  const sala: Huecos | null = huecos && perdidas.length ? { spots: huecos.spots, ocupados: new Set([...huecos.ocupados, ...perdidas]) } : huecos;
  const pidePlaza = pideHueco(sala);
  // Se ocupan todos con el mapa abierto: el mapa desaparece, y «atrás» no puede quedarse cerrando algo que no está.
  if (eligiendoPlaza && !pidePlaza) setEligiendoPlaza(false);
  // Si alguien se queda con el suyo mientras paga, deja de estar elegido.
  const spotId = pidePlaza && plaza && !sala.ocupados.has(plaza) ? plaza : null;
  /** Tenía una elegida y se la han quitado, sin otra que elegir: se le dice antes de seguir; con el siguiente toque va sin plaza. */
  const plazaPerdida = !pidePlaza && !!plaza;
  const otraPlaza = useCallback((perdida: string | null) => {
    if (perdida) setPerdidas((v) => [...v, perdida]);
    setPlaza(null);
  }, []);
  /** Quiere hacerla su clase fija: se activa con el pago confirmado, nunca antes. */
  const [quiereFija, setQuiereFija] = useState(false);
  /** Los acuerdos del estudio que se firman con el dedo, si los pide para esta clase y aún no los ha firmado. */
  const [firma, setFirma] = useState<EstadoFirmaRemoto | null>(null);
  const [firmado, setFirmado] = useState(false);
  const [elegida, setElegida] = useState<string | null>(null);
  const [acepta, setAcepta] = useState(false);
  // Con tarjeta: desde que pulsa hasta que Stripe contesta. No se cierra ni se toca nada.
  const [pagandoTarjeta, setPagandoTarjeta] = useState(false);
  const [tarjetaLista, setTarjetaLista] = useState(false);
  /** Stripe no ha podido cargar su formulario: se dice aquí, y no solo dentro de la hoja de la tarjeta, que está cerrada. */
  const [sinFormulario, setSinFormulario] = useState(false);
  // Lo elegido en el formulario de Stripe (la tarjeta entera, o Apple/Google Pay); hasta entonces no se puede pagar.
  const [tarjetaPuesta, setTarjetaPuesta] = useState<TarjetaPuesta | null>(null);
  // Su formulario va en una hoja aparte y siempre montado: abrirla o cerrarla no pierde lo escrito.
  const [poniendoTarjeta, setPoniendoTarjeta] = useState(false);
  const [leyendoAcuerdos, setLeyendoAcuerdos] = useState(false);
  // Ha pulsado pagar con algo por poner: se marca su tarjeta (no se lanza nada).
  const [marcar, setMarcar] = useState(false);
  // En un iPhone sin botón aparte de Apple Pay, el formulario de Stripe puede ofrecerlo: la fila lo dice.
  const [conApplePay] = useState(() => typeof window !== 'undefined' && 'ApplePaySession' in window);
  const tarjeta = useRef<PuenteDeTarjeta>(null);
  const pulsado = useRef(false);
  /** Se está cerrando: un pago que aún no ha salido (esperaba a las condiciones) ya no sale. */
  const seVa = useRef(false);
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
  const [codigoDicho, setCodigoDicho] = useState<CodigoDicho | null>(null);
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
    if (d.tipo === 'confirmada') {
      // Lo que acaba de comprar (la cuota que da derecho a clase fija) aún no está en lo que la app recuerda.
      invalidarCatalogo(slug, { conservarVistas: true });
      onReservada();
    }
    setEstado({ fase: 'resuelto', desenlace: d });
  }, [slug, studioId, onSegundoPaso, onReservada]);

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
    setPaso(1);
    setEstado({ fase: 'comprobando' });
    const l = await pedirOpcionesClase(studioId, clase.id, null);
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
        setEstado({ fase: 'no-se-puede', titulo: 'Antes, unas preguntas del estudio', mensaje: 'Contéstalas y vuelve a intentarlo. En este intento no te hemos cobrado nada.' });
        return;
      case 'dos-pasos':
        onSegundoPaso();
        return;
      case 'sesion':
        setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: en este intento no se te ha cobrado nada.', sesionCaducada: true });
        return;
      default:
        setEstado({ fase: 'error', mensaje: l.mensaje });
    }
  }, [studioId, clase.id, confirmar, onSegundoPaso]);

  // UNA sola vez al abrir: es la pregunta «¿hay plaza para mí?», sin efectos en el servidor. ⚠️ Con la guarda: las
  // funciones cambian de identidad en cada render del padre (al confirmarse la plaza, la ficha se relee) y, sin ella,
  // la hoja volvía a «Comprobando…» encima de «Reservada».
  const arrancada = useRef(false);
  useEffect(() => {
    if (arrancada.current) return;
    arrancada.current = true;
    void comprobar();
    void pedirSesionDeTarjetas(studioId).then((s) => { if (viva.current) setSesionTarjetas(s); });
    // Lo que haya que firmar se firma aquí, antes de pagar. Si no se ha podido saber, el servidor lo pide igual al cobrar.
    void getEstadoFirma(studioId, clase.id).then((f) => { if (viva.current && f?.necesita && f.texto) setFirma(f); });
  }, [comprobar, studioId, clase.id]);

  // El cobro en el servidor (vuelve a comprobar la plaza). En la lista de espera, sin la clase: es la compra del bono.
  const pedirCobro = useCallback(async (op: OpcionDeClase, espera: boolean, pagoAnterior?: string, abandona?: boolean): Promise<InicioPagoClase | null> => {
    const pedir = () => iniciarPagoDeClase({
      studioId, planId: op.planId, socioId, sesionId: espera ? null : clase.id, spotId: espera ? null : spotId,
      // Para que el servidor cierre antes lo que empezó para esta espera, aunque la hoja ya no lo recuerde.
      ...(espera ? { esperaDe: clase.id } : {}),
      codigoDescuento: op.tipo !== 'prueba' && codigoDicho ? codigo : null,
      aceptaCondiciones: textosLegales ? acepta : true, pagoAnterior, abandona,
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
    if (pulsado.current) return;
    pulsado.current = true;
    try {
      setFallo(null);
      if (plazaPerdida && !espera) { setPlaza(null); setFallo(SIN_MAS_PLAZAS); return; }
      if (!(await condicionesAceptadas())) { setFallo(MENSAJE_CONDICIONES); return; }
      // Si mientras aceptaba cerró la hoja (la X o «atrás»), no se reserva nada.
      if (!viva.current || seVa.current) return;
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
          setPaso(1);
          setEstado({ fase: 'elegir', opciones: resto, aviso: g.mensaje });
          return;
        }
        case 'rechazo':
          if (OTRO_SITIO.has(g.codigo ?? '')) { otraPlaza(spotId); setFallo(g.mensaje); setEstado({ fase: 'elegir', opciones, espera }); return; }
          setEstado({ fase: 'no-se-puede', titulo: 'No hemos podido reservarla', mensaje: g.mensaje });
          return;
        case 'dos-pasos': onSegundoPaso(); return;
        case 'sesion':
          setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar.', sesionCaducada: true });
          return;
        default:
          setEstado({ fase: 'error', mensaje: g.mensaje, opciones });
      }
    } finally {
      pulsado.current = false;
    }
  }, [studioId, clase.id, spotId, plazaPerdida, otraPlaza, onSegundoPaso, onReservada]);

  // El cobro de un toque anterior, mirado en Stripe: si se perdió la respuesta pudo hacerse, así que ningún «no te hemos
  // cobrado» sale sin pasar por aquí. `corta`: está hecho (se sigue con él) o no se sabe.
  const mirarElAnterior = async (): Promise<{ status?: string; corta?: Extract<CobroCreado, { ok: false }> }> => {
    const previo = ultimoCobro.current;
    if (!previo) return {};
    const s = tarjeta.current?.stripe;
    const status = s ? await estadoTrasError(s, previo.cobro.clientSecret, {}).catch(() => undefined) : undefined;
    if (!status) return { corta: { ok: false, mensaje: 'No podemos comprobar tu pago anterior. Mira tus reservas antes de volver a pagar.' } };
    if (status !== 'succeeded' && status !== 'processing') return { status };
    const pi = piDeClientSecret(previo.cobro.clientSecret);
    return {
      status,
      corta: { ok: false, mensaje: '', luego: () => { setCobrado(status === 'succeeded'); if (previo.clave.endsWith('|espera')) void apuntar(pi); else if (pi) void confirmar(pi); } },
    };
  };

  // El cobro, para tarjeta y para Apple/Google Pay. Lo que no sea un cobro listo se cuenta en la pantalla; lo que la
  // cambia va en `luego`.
  const crearCobro = async (op: OpcionDeClase, opciones: OpcionDeClase[], espera?: Espera): Promise<CobroCreado> => {
    setFallo(null);
    const no = (mensaje: string, luego?: () => void): CobroCreado => ({ ok: false, mensaje, luego });
    // Con otro plan, otro código u otro sitio, el cobro anterior no vale: el servidor lo cierra y abre el suyo.
    const clave = `${op.planId}|${codigoDicho ? codigo : ''}|${spotId ?? ''}|${espera ? 'espera' : ''}`;
    const sinPlaza = pidePlaza && !espera && !spotId;
    const previo = ultimoCobro.current;
    let cerrado: string | undefined;
    let aMedias: Extract<CobroCreado, { ok: true }> | null = null;
    let elMismo = false;
    if (previo) {
      const { status, corta } = await mirarElAnterior();
      if (corta) return corta;
      if (status !== 'canceled' && previo.clave === clave && !sinPlaza) {
        elMismo = true;
        // El bono de la lista de espera no lleva clase que se pueda llenar: el mismo cobro.
        if (espera) return previo.cobro;
        // Tarjeta rechazada o sin confirmar: se vuelve a pasar por el servidor, que mira otra vez si la clase tiene sitio
        // para ella y, si lo tiene, devuelve este mismo cobro (uno solo vivo por persona y clase). Con la verificación del
        // banco a medias no lo entrega otra vez: contesta «pago a medias» DESPUÉS de mirar la clase, y se retoma este.
        if (status === 'requires_action') aMedias = previo.cobro;
      }
      // Cerrado: se sigue recordando hasta tener otro, para reenviarlo si la petición falla y vuelve a pulsar.
      if (status === 'canceled') cerrado = previo.cobro.clientSecret;
    }
    // Con la hoja de Apple Pay abierta, el botón ya no manda: si le quitan el sitio ahí, no se cobra una plaza sin elegir.
    // Va después de mirar el cobro anterior: quien «le quita» el sitio puede ser su propia reserva, ya pagada.
    if (sinPlaza) return no('Tu plaza se acaba de ocupar: elige otra. En este intento no te hemos cobrado nada.', () => setMarcar(true));
    if (plazaPerdida && !espera) return no(`${SIN_MAS_PLAZAS} En este intento no te hemos cobrado nada.`, () => setPlaza(null));
    // El mismo cobro a medias en su banco se retoma. Con otra plaza u otra opción, o en una hoja recién abierta (el de antes
    // ya no se puede terminar desde aquí), lo deja: el servidor lo cancela antes de abrir otro, y no la hace esperar.
    const r = await pedirCobro(op, !!espera, cerrado, !elMismo);
    if (!r) return no('No se ha completado el pago. En este intento no te hemos cobrado nada.');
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
        if (OTRO_SITIO.has(r.codigo ?? '')) return no(r.mensaje, () => otraPlaza(spotId));
        if (r.codigo?.startsWith('prueba-') && resto.length > 0) {
          return no('', () => { setElegida(resto[0].planId); setPaso(1); setEstado({ fase: 'elegir', opciones: resto, aviso: r.mensaje, espera }); });
        }
        if (r.codigo === 'pago-a-medias' && aMedias) return aMedias;
        // El banco sigue esperando que confirme el de antes, y esta pantalla lo recuerda: volviendo a lo que tenía elegido
        // (la plaza, la opción) lo retoma. Cerrarle el paso la dejaría sin forma de acabarlo.
        if (r.codigo === 'pago-a-medias' && previo) return no(`${r.mensaje} Para terminarlo, vuelve a lo que tenías elegido.`);
        // La plaza ya no está, o algo cambió: lo que diga el servidor, y nada de pago.
        return no('', () => setEstado({
          fase: 'no-se-puede', titulo: r.codigo === 'pago-a-medias' ? 'Tienes un pago a medias' : r.codigo === 'ya-pagado' ? 'No pagues otra vez' : 'No hemos podido cobrarte',
          mensaje: r.mensaje, impago: r.codigo === 'impago',
        }));
      }
      case 'preparandose': return no('Estamos preparando tu pago. Inténtalo en un momento: en este intento no se te ha cobrado nada.');
      case 'faltan-preguntas':
        return no('', () => setEstado({ fase: 'no-se-puede', titulo: 'Antes, unas preguntas del estudio', mensaje: 'Contéstalas y vuelve a intentarlo. En este intento no te hemos cobrado nada.' }));
      case 'dos-pasos': return no('', onSegundoPaso);
      case 'sesion':
        return no('', () => setEstado({ fase: 'error', mensaje: 'Tu sesión ha caducado. Vuelve a entrar: en este intento no se te ha cobrado nada.', sesionCaducada: true }));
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
  // Bono o cuota: se compra algo que sirve para más que esta clase, y el botón lo dice.
  const esCompra = op?.tipo === 'bono' || op?.tipo === 'cuota';
  const admiteCodigo = !!op && !op.gratis && op.tipo !== 'prueba';
  const descuentoVisto = descuentoVisible(codigoDicho, op);
  const porRevalidar = codigoPorRevalidar(codigoDicho, op);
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
  /** La regla del servidor, con esta cuota ya comprada: hay cuotas (las que reparten las clases por actividad) que no la dan. */
  const daClaseFija = (planId: string) => tieneCuotaQueCubre([{ estado: 'ACTIVA', planId, fechaFin: null }], [...planes], hoyEnEstudio(), franja?.tipoClaseId ?? null);
  const enCartera = conCobro && centimos >= 50 && !!cartera && !esCuota && metodo === 'cartera';
  // La regla del servidor, sin contar la matrícula: con ella el total puede pasar de 0,50 € y aun así lo rechazaría.
  const codigoBajoMinimo = conCobro && !!codigoDicho && !porRevalidar && Math.round((op.importe - descuentoVisto) * 100) < 50;
  const puedeSeguir = puedeConfirmar({ op, hayCondiciones: !!textosLegales, acepta, dicho: codigoDicho }) && (!firma || firmado) && !codigoBajoMinimo;
  const conOpciones = !!opciones && !(sinCobro && !opciones.some((o) => o.gratis));
  // Lo que le queda por poner a ella (no lo que está cargando): al pulsar se marca en rojo y se lleva a la vista.
  const conFormulario = conCobro && centimos >= 50;
  const pideCondiciones = !!textosLegales && !!op && !op.gratis && !op.agotada;
  const pideAcuerdos = pideCondiciones || (!!firma && !!op && !op.agotada);
  const acuerdosHechos = (!pideCondiciones || acepta) && (!firma || firmado);
  // En la lista de espera no hay sitio que elegir: se asigna al entrar.
  const faltaPlaza = pidePlaza && !espera && !spotId;
  const falta = ocupada || porRevalidar || !op || op.agotada ? null
    : pideAcuerdos && !acuerdosHechos ? 'acuerdos'
    : conFormulario && !enCartera && (sinFormulario || (tarjetaLista && !tarjetaPuesta)) ? 'tarjeta'
    : paso === 2 && faltaPlaza ? 'plaza' : null;
  const pedirLoQueFalta = falta ? () => {
    setMarcar(true);
    if (paso === 2 && falta !== 'plaza') irAlPaso(1);
    document.querySelector(`[data-pide="${falta}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  } : undefined;
  const cerrarAcuerdos = useCallback(() => setLeyendoAcuerdos(false), []);
  // Firmar los acuerdos es también aceptar las condiciones que van en la misma hoja.
  const alFirmar = useCallback(() => { setAcepta(true); setFirmado(true); setLeyendoAcuerdos(false); }, []);
  const condiciones = textosLegales && (
    <>
      <p className="reserva__acuerdos-nota">Al aceptar, aceptas las condiciones y la política de privacidad del estudio.</p>
      {textosLegales.terminosServicio && <><h3>Condiciones</h3><p>{textosLegales.terminosServicio}</p></>}
      {textosLegales.politicaPrivacidad && <><h3>Política de privacidad</h3><p>{textosLegales.politicaPrivacidad}</p></>}
    </>
  );
  const editable = estado.fase === 'elegir' && !bloqueada;
  const volverAlPrimero = paso === 2 && editable ? () => { setFallo(null); irAlPaso(1); } : undefined;

  useEffect(() => {
    if (!atrasRef) return;
    atrasRef.current = (conLaX) => {
      if (bloqueada) return true;
      if (conLaX) { seVa.current = true; return false; }
      if (pidiendoCodigo) { setPidiendoCodigo(false); return true; }
      if (poniendoTarjeta) { setPoniendoTarjeta(false); return true; }
      if (leyendoAcuerdos) { setLeyendoAcuerdos(false); return true; }
      if (eligiendoPlaza) { setEligiendoPlaza(false); return true; }
      if (paso === 2 && editable) { setFallo(null); irAlPaso(1); return true; }
      seVa.current = true;
      return false;
    };
    return () => { atrasRef.current = () => false; };
  }, [atrasRef, bloqueada, pidiendoCodigo, poniendoTarjeta, leyendoAcuerdos, eligiendoPlaza, paso, editable]);

  // Al cambiar de opción, el código se vuelve a preguntar para su importe: hasta entonces no se enseña descuento ni se
  // puede confirmar. Una respuesta que llega para una opción que ya no está elegida se descarta.
  const planIdElegido = op?.planId;
  const importeElegido = op?.importe;
  useEffect(() => {
    if (!porRevalidar || !codigoDicho || planIdElegido === undefined || importeElegido === undefined) return;
    let vigente = true;
    const texto = codigoDicho.codigo;
    void comprobarCodigo(studioId, texto, importeElegido, socioId).then((r) => {
      if (!vigente) return;
      if (r.ok) { setCodigoDicho({ codigo: texto, planId: planIdElegido, importe: importeElegido, descuento: r.descuento }); return; }
      setCodigoDicho(null);
      setCodigo('');
      setFallo(r.motivo);
    });
    return () => { vigente = false; };
  }, [porRevalidar, codigoDicho, planIdElegido, importeElegido, studioId, socioId]);

  // Con tarjeta, todo desde este botón: datos → cobro en el servidor → confirmación, sin cambiar de pantalla.
  const pagarConTarjeta = async () => {
    const t = tarjeta.current;
    if (!op || !opciones || !t || pulsado.current) return;
    pulsado.current = true;
    // Antes de tapar la pantalla con «Compra en curso»: la hoja de condiciones tiene que verse, y sin respuesta no se cobra.
    if (!(await condicionesAceptadas())) { pulsado.current = false; setFallo(MENSAJE_CONDICIONES); return; }
    // Si entretanto cerró la hoja (la X o «atrás»), no se cobra nada.
    if (!viva.current || seVa.current) { pulsado.current = false; return; }
    setPagandoTarjeta(true);
    setFallo(null);
    // En este toque no ha salido ningún cargo hasta confirmar: si algo falla antes se puede decir, mirando el de antes.
    let confirmando = false;
    const contarElAnterior = async (): Promise<boolean> => {
      const { corta } = await mirarElAnterior();
      if (corta && viva.current) { setFallo(corta.mensaje || null); corta.luego?.(); }
      return !!corta || !viva.current;
    };
    try {
      t.elements.update({ amount: centimos });
      // Antes de crear nada: si la tarjeta está incompleta, el propio formulario lo marca.
      const { error: alRecoger } = await t.elements.submit();
      if (alRecoger) {
        if (await contarElAnterior()) return;
        // Con Apple/Google Pay esto es cerrar su hoja sin pagar: el texto de Stripe habla de una tarjeta que no hay.
        setFallo(tarjetaPuesta?.cartera
          ? `No se ha completado el pago con ${tarjetaPuesta.cartera}. En este intento no te hemos cobrado nada.`
          : textoParaElla(alRecoger, 'Revisa los datos de la tarjeta.'));
        // El propio formulario marca qué campo falla: se vuelve a abrir para que lo vea. Con otro fallo (red, Stripe) no
        // hay nada marcado dentro, y la hoja taparía el motivo.
        if (!tarjetaPuesta?.cartera && alRecoger.type === 'validation_error') setPoniendoTarjeta(true);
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
      if (!confirmando && await contarElAnterior()) return;
      // Ni «cobrado» ni «no cobrado»: no lo sabemos.
      if (viva.current) {
        setFallo(confirmando
          ? 'No sabemos si el pago se ha completado. Antes de volver a pagar, mira tus reservas o escribe al estudio.'
          : 'No se ha podido iniciar el pago. En este intento no te hemos cobrado nada.');
      }
    } finally {
      pulsado.current = false;
      if (viva.current) setPagandoTarjeta(false);
    }
  };

  const textoPagar = !op ? '' : op.gratis ? 'Reservar gratis' : espera ? 'Pagar y apuntarme' : esCompra ? 'Comprar ahora' : 'Reservar ahora';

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
      {/* Pegado al botón: lo que se cobra hoy y lo que se cobrará después, sin tener que buscarlo. */}
      {paso === 2 && op.tipo === 'cuota' && (
        <p className="t-small reserva__cuota" data-testid="cuota-condiciones">
          {`Hoy pagas ${euros(totalVisto)}${importeDesglose === op.importe ? ', la cuota completa' : ''}. Se renueva y se cobra ${euros(op.importe)} ${cadaCuanto(op.meses)}.`.replaceAll(' €', '\u00a0€')}
        </p>
      )}
      <div className="reserva__pie-fila">
        <span className="reserva__precio t-num">{op.gratis ? 'Gratis' : euros(totalVisto)}</span>
        {conCobro && !esCuota && condicionesListas && (
          <div className="reserva__cartera" data-oculta={enCartera && paso === 2 ? undefined : ''} onClick={pedirLoQueFalta}>
            <PagoExpres
              // Con otro importe, otro Elements: el de Apple Pay enseña el que ve en pantalla.
              key={`${op.planId}:${totalVisto}`}
              publishableKey={publishableKey!} stripeAccountId={stripeAccountId!} importe={totalVisto} compra={esCompra}
              deshabilitado={!puedeSeguir || pagandoTarjeta || faltaPlaza}
              crearCobro={() => crearCobro(op, opciones!, espera)}
              onPagando={setExpresEnCurso}
              onPagado={(pi, hecho) => { setCobrado(hecho); void (espera ? apuntar(pi) : confirmar(pi)); }}
              onTotalDistinto={(c) => setAjuste({ clave: claveAjuste, total: c.total, matricula: c.matricula, descuento: c.descuento })}
              onFallo={(m) => setFallo(m || null)}
              onDisponible={setCartera} onAviso={conDiagnostico ? apuntarAviso : undefined}
            />
          </div>
        )}
        {paso === 1 ? (
          // «Continuar» no cobra nada: con todo puesto pasa al resumen; si falta algo, el toque lo recoge su envoltorio.
          <span className="reserva__pagar" data-falta={falta ?? undefined} onClick={pedirLoQueFalta}>
            <Button
              disabled={ocupada || !puedeSeguir || (!op.gratis && !enCartera && !(tarjetaLista && tarjetaPuesta))}
              onClick={() => { if (!cambiando) { setFallo(null); setMarcar(false); irAlPaso(2); } }}
            >
              Continuar <ArrowRight size={20} strokeWidth={1.6} aria-hidden />
            </Button>
          </span>
        ) : !enCartera && (
          // El botón sigue desactivado hasta que está todo; el toque lo recoge su envoltorio, que dice qué falta.
          <span className="reserva__pagar" data-falta={falta ?? undefined} onClick={pedirLoQueFalta}>
            <Button
              loading={estado.fase === 'preparando' || pagandoTarjeta}
              disabled={!puedeSeguir || faltaPlaza || expresEnCurso || (!op.gratis && !(tarjetaLista && tarjetaPuesta))}
              onClick={() => { if (!cambiando) void (op.gratis ? reservarGratis(op, opciones!, espera) : pagarConTarjeta()); }}
            >
              {estado.fase === 'preparando' ? 'Reservando…' : pagandoTarjeta ? 'Pagando…' : <>{textoPagar} <ArrowRight size={20} strokeWidth={1.6} aria-hidden /></>}
            </Button>
          </span>
        )}
      </div>
    </div>
  ) : estado.fase === 'comprobando' ? <PieDeEspera /> : undefined;
  const pagoDentro = conApplePay || !!cartera;
  const pilotoMetodo = esPilotoMetodoDePago(studioId);
  /** Lo que hay puesto en el formulario de tarjeta. */
  const enFormulario = tarjetaPuesta && (tarjetaPuesta.cartera ?? (tarjetaPuesta.guardada ? 'Tarjeta guardada' : tarjetaPuesta.tipo && tarjetaPuesta.tipo !== 'card' ? 'Método elegido' : 'Tarjeta añadida'));

  const avisosDelPago = (
    <>
      {fallo && <p key={fallo} ref={aLaVista} role="alert" className="note note--warn" data-testid="fallo-pago">{fallo}</p>}
      {totalDelServidor !== null && (
        <p ref={aLaVista} role="status" data-testid="total-cambiado" className="note note--warn">
          {`El total final es ${euros(totalDelServidor)}: no te hemos cobrado nada. Revisa el desglose y vuelve a pulsar.`}
        </p>
      )}
    </>
  );
  const desglose = op && !op.gratis && !op.agotada ? (
    <Plegable titulo="Desglose del precio" className="reserva__desglose">
      <div className="reserva__linea"><span>{nombreOpcion(op, clase.nombre)} x1</span><span className="t-num">{euros(importeDesglose)}</span></div>
      {op.tipo !== 'suelta' && <p className="reserva__linea-detalle">{detalleDeOpcion(op)}</p>}
      {descuentoDesglose > 0 && <div className="reserva__linea"><span>Descuento</span><span className="t-num">−{euros(descuentoDesglose)}</span></div>}
      {matriculaVista > 0 ? <div className="reserva__linea"><span>Matrícula (solo la primera vez)</span><span className="t-num">{euros(matriculaVista)}</span></div> : null}
      <div className="reserva__linea reserva__total"><span>Total</span><span className="t-num">{euros(totalVisto)}</span></div>
    </Plegable>
  ) : null;

  // Las fases que no son elegir ni pagar ocupan el paso que se esté viendo.
  const deLaFase: ReactNode = estado.fase === 'comprobando' ? (
    <>
      <p role="status" className="sr-only">Comprobando la plaza…</p>
      <TarjetasDeEspera />
    </>
  ) : estado.fase === 'no-se-puede' ? (
    <section className="reserva__caja">
      <h3>{estado.titulo}</h3>
      <p role="alert" className="note note--warn">{estado.mensaje}</p>
      <div className="reserva__botones">
        {estado.impago && <Link replace href={hrefPagos} className="btn btn--primary" style={{ flex: 1 }}>Pagar lo pendiente</Link>}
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
  ) : estado.fase === 'confirmando' ? (
    <div role="status" aria-live="polite" className="reserva__en-curso">
      <span aria-hidden className="reserva__aro" />
      <h3>{cobrado ? 'Pago hecho.' : 'Pago en proceso.'} {estado.espera ? 'Apuntándote a la lista de espera…' : 'Confirmando tu plaza…'}</h3>
      <p className="t-meta">{cobrado ? 'Tarda unos segundos; no tienes que hacer nada.' : 'Si tu banco aún lo está procesando, puede tardar. No vuelvas a pagar.'}</p>
    </div>
  ) : estado.fase === 'resuelto' ? (
    <>
      <section className="reserva__caja">
        <Desenlace d={estado.desenlace} cobrado={cobrado} clase={clase} onCerrar={onCerrar} hrefMisReservas={hrefMisReservas} hrefMensajes={hrefMensajes} onApuntar={() => void apuntar(null)} />
      </section>
      {/* Con la plaza confirmada, la clase fija de esta franja. Si la había elegido, se abre con sus fechas: activarla sigue
          siendo su toque (y el servidor quien contesta). */}
      {estado.desenlace.tipo === 'confirmada' && franja && (
        <AutoReservable
          claseId={clase.id} fecha={clase.fecha} hora={clase.hora} salaId={franja.salaId} tipoClaseId={franja.tipoClaseId}
          ventanaCancelacionHoras={franja.ventanaCancelacionHoras} onCambio={onReservada} marco="reserva" abrirSola={quiereFija}
        />
      )}
    </>
  ) : null;

  // La misma clave al «preparar»: si se remontara, se perdería lo escrito.
  const clave = estado.fase === 'preparando' ? 'elegir' : estado.fase;

  const segundo = (
    <div className="reserva">
      <TarjetaClase clase={clase} />
      {deLaFase
        ? paso === 2 && <div key={clave} data-testid={'pagar-clase-' + estado.fase} className="reserva__fase a-fade">{deLaFase}</div>
        : conOpciones && op && (
          <div data-testid="pagar-clase-resumen" className="reserva__fase">
            {paso === 2 && avisosDelPago}
            {desglose}
            {/* Con qué se va a cobrar, a la vista junto al botón, y cómo cambiarlo. */}
            {pilotoMetodo && paso === 2 && conFormulario && (enCartera || enFormulario) && (
              <section className="reserva__caja" data-testid="metodo-resumen">
                <div className="reserva__fila">
                  <span><small className="t-dim">Método de pago</small><br />{enCartera ? cartera : enFormulario}</span>
                  {editable && <button type="button" className="reserva__enlace" aria-label="Cambiar método de pago" onClick={() => { setFallo(null); irAlPaso(1); }}>Cambiar</button>}
                </div>
              </section>
            )}
            {pidePlaza && !espera && (
              <PlazaEnLaReserva
                huecos={sala} elegido={spotId} onElegir={(id) => { setPlaza(id); setFallo(null); }}
                abierta={eligiendoPlaza} onAbierta={setEligiendoPlaza} falta={marcar && falta === 'plaza'} ocupado={ocupada}
              />
            )}
            {franja && !op.agotada && !espera && (
              <ClaseFijaEnLaReserva
                slug={slug} fecha={clase.fecha} hora={clase.hora} salaId={franja.salaId}
                cuota={!esCuota ? 'ninguna' : daClaseFija(op.planId) ? 'la-da' : 'no-la-da'} alConfirmar={T.alPagar} quiere={quiereFija} ocupado={ocupada} onQuiere={setQuiereFija}
                onVerCuotas={opciones!.some((o) => o.tipo === 'cuota' && !o.agotada && daClaseFija(o.planId)) ? volverAlPrimero : undefined}
              />
            )}
            {/* Quien llega desde el horario no ha pasado por la ficha, que es donde se leía. */}
            <div className="reserva__letra-pequena">
              {esCompra && !espera && !op.agotada && <p>{`Reservamos tu plaza en ${clase.nombre} (${fechaLarga(clase.fecha)} · ${clase.hora}) con esta compra.`}</p>}
              {cancelacion && <p data-testid="cancelacion-al-pagar">{cancelacion}</p>}
            </div>
          </div>
        )}
    </div>
  );

  return (
    <Sheet
      open onClose={bloqueada ? () => {} : onCerrar} label={`Pagar y reservar ${clase.nombre}`}
      completa={{
        titulo: 'Reserva', pie, sinCerrar: bloqueada, directa, quieta: cambiando,
        segundo: { abierto: paso === 2, children: segundo, onVolver: volverAlPrimero },
        encima: (pagandoTarjeta || expresEnCurso) && (
          <div role="status" className="reserva__tapando">
            <span aria-hidden className="reserva__aro" />
            <h3>Compra en curso…</h3>
          </div>
        ),
      }}
    >
      <div className="reserva">
        <TarjetaClase clase={clase} />

        {deLaFase ? paso === 1 && (
          <div key={clave} data-testid={'pagar-clase-' + estado.fase} className="reserva__fase a-fade">{deLaFase}</div>
        ) : (
          <div key={clave} data-testid={'pagar-clase-' + estado.fase} className="reserva__fase a-fade">
            {!conOpciones ? (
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
                    {`Esta clase está llena. Elige un bono y te apuntamos a la lista de espera${espera.posicion ? ` (serías la ${espera.posicion}.ª)` : ''}. ${textoEsperaConBono(clase.plazoEsperaMin, clase.requiereAprobacion)} Si no, el bono te sirve para otras clases.`}
                  </p>
                )}
                {paso === 1 && avisosDelPago}
                {pideAcuerdos && (
                  <section className="reserva__caja" data-pide="acuerdos" data-falta={marcar && falta === 'acuerdos' ? '' : undefined}>
                    <h3>Acuerdos <span aria-hidden className="reserva__obligatorio">*</span></h3>
                    <FilaQueAbre icono="firma" hecho={acuerdosHechos} deshabilitada={ocupada} onClick={() => setLeyendoAcuerdos(true)}>
                      Revisar y aceptar los acuerdos
                    </FilaQueAbre>
                  </section>
                )}

                <Plegable titulo={espera ? 'Elige tu membresía' : 'Explora las membresías disponibles'}>
                  <SelectorDeOpciones
                    opciones={(opciones ?? []).filter((o) => o.gratis || !sinCobro)} elegida={elegida} ocupado={ocupada}
                    onElegir={(planId) => { setElegida(planId); setFallo(null); if (planId !== elegida) setQuiereFija(false); }}
                  />
                </Plegable>

                {!op?.gratis && !op?.agotada && (
                  <section className="reserva__caja" data-pide="tarjeta" data-falta={marcar && falta === 'tarjeta' ? '' : undefined}>
                    <h3 onClick={conDiagnostico ? () => setToques((n) => n + 1) : undefined}>Método de pago <span aria-hidden className="reserva__obligatorio">*</span></h3>
                    {conDiagnostico && toques >= 5 && <DiagnosticoApplePay cuenta={stripeAccountId} clave={publishableKey} avisos={avisos} />}
                    <div className="reserva__metodos" role="group" aria-label="Método de pago">
                      {(cartera && !esCuota ? ['tarjeta', 'cartera'] as const : ['tarjeta'] as const).map((m) => (
                        <button key={m} type="button" aria-pressed={enCartera === (m === 'cartera')} disabled={ocupada} onClick={() => { setMetodo(m); setFallo(null); }}>
                          {m === 'tarjeta' ? 'Tarjeta' : cartera}
                        </button>
                      ))}
                    </div>
                    {pilotoMetodo && enCartera && <p className="reserva__detalle" data-testid="cartera-elegida">{`Pagas con ${cartera} en el último paso, sin escribir la tarjeta.`}</p>}
                    {conFormulario && (
                      <div className="reserva__grupo" hidden={enCartera}>
                        <p className="reserva__rotulo">Selecciona una tarjeta</p>
                        {sinFormulario ? (
                          <p role="alert" className="note note--warn" data-testid="tarjeta-no-disponible">El pago con tarjeta no está disponible ahora mismo en este estudio.</p>
                        ) : (
                          <FilaQueAbre icono="tarjeta" testId="fila-tarjeta" hecho={!!tarjetaPuesta} deshabilitada={ocupada} onClick={() => setPoniendoTarjeta(true)}>
                            {!tarjetaPuesta
                              ? pagoDentro && (esCuota || !cartera) ? `Añadir tarjeta o ${cartera ?? 'Apple Pay'}` : sesionTarjetas ? 'Elegir o añadir tarjeta' : 'Añadir nueva tarjeta'
                              : enFormulario}
                          </FilaQueAbre>
                        )}
                      </div>
                    )}
                    {admiteCodigo && (
                      <div className="reserva__grupo">
                        <p className="reserva__rotulo">Descuento</p>
                        {codigoDicho ? (
                          <div className="reserva__fila">
                            <span><b>{codigo}</b> <small className="t-dim">{porRevalidar ? 'comprobando…' : `−${euros(descuentoVisto)}`}</small></span>
                            <button type="button" className="reserva__enlace" disabled={ocupada} onClick={() => { setCodigo(''); setCodigoDicho(null); }}>Quitar código</button>
                          </div>
                        ) : (
                          <button type="button" className="reserva__campo" disabled={ocupada} onClick={() => setPidiendoCodigo(true)}>
                            Código promocional
                          </button>
                        )}
                        {/* Stripe no cobra menos de 0,50 €: sin decirlo, el botón se quedaba apagado sin motivo. */}
                        {codigoBajoMinimo && (
                          <p role="status" className="reserva__detalle" data-testid="codigo-bajo-minimo">
                            {`Este código deja el precio en ${euros(Math.max(0, op.importe - descuentoVisto))} y aquí no se puede pagar menos de 0,50 €. Quítalo o escribe al estudio.`}
                          </p>
                        )}
                      </div>
                    )}
                  </section>
                )}

                {desglose}

                {/* La tarjeta, en su hoja (referencia). Montada siempre que haya cobro: Stripe pierde lo escrito si se desmonta. */}
                {conFormulario && (
                  <Sheet
                    open={poniendoTarjeta && !enCartera && !sinFormulario} onClose={() => setPoniendoTarjeta(false)} label="Tarjeta"
                    alta={{
                      titulo: pagoDentro && (esCuota || !cartera) ? 'Método de pago' : 'Tarjeta',
                      pie: <Button full disabled={!tarjetaPuesta} onClick={() => setPoniendoTarjeta(false)}>Usar {tarjetaPuesta?.cartera ?? 'esta tarjeta'}</Button>,
                    }}
                  >
                    <TarjetaEnLaReserva
                      // De cuota a suelta (o al revés) se monta OTRO formulario: `elements.update` no quita una opción que
                      // desaparece, y Stripe se quedaba con `off_session` para un cobro sin él («setup_future_usage»).
                      key={esCuota ? 'cuota' : 'suelto'}
                      publishableKey={publishableKey!} stripeAccountId={stripeAccountId!} importeCentimos={centimos}
                      sesionTarjetas={sesionTarjetas}
                      guardaParaRenovar={planes.find((p) => p.id === op!.planId)?.tipo === 'MENSUAL'}
                      puenteRef={tarjeta} onListo={setTarjetaLista} onPuesta={setTarjetaPuesta} onFallo={setSinFormulario} conCartera={!!cartera && !esCuota}
                    />
                  </Sheet>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {firma ? (
        <FirmaAcuerdos
          sesionId={clase.id} onCerrar={cerrarAcuerdos}
          enHoja={{ abierta: leyendoAcuerdos, inicial: firma, antes: textosLegales && condiciones, onFirmado: alFirmar }}
        />
      ) : textosLegales && (
        <Sheet
          open={leyendoAcuerdos} onClose={cerrarAcuerdos} label="Acuerdos"
          alta={{ titulo: 'Acuerdos', pie: <Button full onClick={() => { setAcepta(true); cerrarAcuerdos(); }}>Aceptar</Button> }}
        >
          <div className="reserva__acuerdos">{condiciones}</div>
        </Sheet>
      )}

      {pidiendoCodigo && op && (
        <HojaCodigo
          inicial={codigo}
          onCerrar={() => setPidiendoCodigo(false)}
          comprobar={async (texto) => {
            const r = await comprobarCodigo(studioId, texto, op.importe, socioId);
            if (r.ok) { setCodigo(texto); setCodigoDicho({ codigo: texto, planId: op.planId, importe: op.importe, descuento: r.descuento }); setPidiendoCodigo(false); return null; }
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
        {/* Pagó por un sitio que otra se llevó mientras tanto: la clase es suya, ese sitio no. */}
        {d.sitioPerdido && (
          <p className="note note--warn" data-testid="sitio-perdido" style={{ marginTop: 12, textAlign: 'left' }}>
            {mensajeConfirmarReserva({ estado: 'CONFIRMADA', spotAsignado: null }, 'el-que-eligio')}
          </p>
        )}
        <Link replace href={hrefMisReservas} className="btn btn--primary" style={{ display: 'flex', marginTop: 14 }}>Ver mi reserva</Link>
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
      cuerpo = `Tu bono ya está activo. ${textoEsperaConBono(clase.plazoEsperaMin, clase.requiereAprobacion)}`;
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
          ? <Link replace href={hrefMensajes} className="btn btn--secondary" style={{ flex: 1 }}>Escribir al estudio</Link>
          : <Link replace href={hrefMisReservas} className="btn btn--secondary" style={{ flex: 1 }}>Mis reservas</Link>}
        <Button variant="secondary" onClick={onCerrar}>Cerrar</Button>
      </div>
    </div>
  );
}
