'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBloquearScrollFondo } from '@/components/ui/use-dialog-a11y';
import { Icono } from '@/components/student/ui/Icono';

/**
 * Bottom sheet del kit: handle 34×4, radio 24, entrada con spring, y cierre por
 * velo, Esc o arrastre de más de 90 px.
 *
 * El FOCO lo gestiona esta hoja, y el paquete no lo contempla: al abrirse, el
 * foco se quedaba en el botón que la había abierto —debajo del velo—, así que
 * con teclado Tab seguía recorriendo la página tapada y un lector de pantalla
 * anunciaba «diálogo» sin entrar en él. Ahora entra en la hoja, se queda dentro
 * mientras está abierta y VUELVE a donde estaba al cerrarse, que es lo que
 * espera quien navega sin ratón.
 *
 * Dos desviaciones respecto al fichero del paquete, las dos TÉCNICAS — la forma,
 * las medidas y el movimiento son idénticos:
 *
 * 1. El paquete resetea el arrastre con `useEffect(() => { if (!open) setDy(0) })`.
 *    El lint de este repo (React Compiler) lo rechaza, y tiene razón: es un
 *    `setState` síncrono dentro de un efecto, que provoca un render en cascada.
 *    Aquí el desplazamiento se DERIVA (`open ? dy : 0`) en vez de sincronizarse,
 *    así que no hacen falta ni el efecto ni el render de más.
 *
 * 2b. ⚠️ **Se pinta con un PORTAL a `document.body`, y esto no es estética.**
 *    `position: fixed` deja de referirse a la ventana en cuanto un ANCESTRO
 *    tiene `transform`, y en esta app eso pasa sin que se vea venir: `.a-up`
 *    —la animación de entrada que llevan medio Inicio y media ficha de clase—
 *    es `animation: apUp … both`, y aunque su último fotograma dice
 *    `transform: none`, el `fill-mode` deja el estilo calculado en
 *    `matrix(1, 0, 0, 1, 0, 0)`. Una matriz identidad SIGUE creando bloque
 *    contenedor.
 *
 *    Medido al abrir esta hoja desde el buscador de Inicio, que vive dentro de
 *    un `<form className="px a-up">`: el panel salía a `y=212` en vez de
 *    pegado abajo, y el velo —`inset: 0`— cubría solo la caja del formulario,
 *    así que la página de detrás ni se oscurecía. Con el portal, la hoja cuelga
 *    de un anfitrión propio, hermano de `<main>`, y no hay ancestro que la
 *    pueda mover. Mismo fallo que ya documentó `.panel-page-in` en el panel.
 *
 * 2. El paquete decide si hay transición leyendo `y0.current` DURANTE el render.
 *    Leer una ref en render es lo que prohíbe `react-hooks/refs`, y además no es
 *    fiable: una ref no provoca re-render, así que el valor leído puede ser el
 *    del render anterior. Se sustituye por un estado `arrastrando`, que es lo
 *    que de verdad tiene que repintar.
 */
/** Lo que tarda en irse la pantalla completa (`--dur-pantalla`), menos el final de la curva, que ya no se ve. */
const SALIDA_MS = 360;

/** No hay nada a lo que suscribirse: solo interesa servidor vs. cliente. */
const sinSuscripcion = () => () => {};

export function Sheet({ open, onClose, children, label, completa, alta }: {
  open: boolean; onClose: () => void; children: ReactNode; label: string;
  /**
   * A pantalla completa (la «Reserva» de la referencia): cabecera con ✕ y título, el contenido con su propio scroll y
   * `pie` fijo abajo. Sin asa ni arrastre: se cierra con la ✕ (o Escape). La trampa de foco y el bloqueo del fondo, los mismos.
   * El contenido pasa por debajo de la cabecera y del pie. Entra empujando desde la derecha, como cualquier pantalla de
   * iOS, y al cerrar se va por donde vino antes de avisar a quien la abrió.
   * `directa`: ya ha llegado con la navegación (desde el horario): ni entra ni sale por su cuenta, la mueve la página.
   * `segundo`: el paso siguiente, dentro de la misma pantalla («Continuar»). Entra desde la derecha mientras el primero se
   * aparta, con la cabecera y el pie quietos: «‹» vuelve al primero, que sigue montado con lo que se haya escrito.
   * `quieta`: está cambiando de paso y todavía no se toca. El botón que cobra ocupa el sitio de «Continuar» y la ✕ el de
   * «‹»: el segundo toque de un doble toque caería en ellos.
   */
  completa?: {
    titulo: string; pie?: ReactNode; sinCerrar?: boolean; directa?: boolean; quieta?: boolean;
    segundo?: { abierto: boolean; children: ReactNode; onVolver?: () => void };
    /** Lo que tapa la pantalla entera, también la cabecera y el pie («Compra en curso…»). */
    encima?: ReactNode;
  };
  /** Hoja alta con ✕ y título (acuerdos, tarjeta): sube desde abajo y deja ver la pantalla de detrás por arriba. */
  alta?: { titulo: string; pie?: ReactNode };
}) {
  // M-7 (auditoría 58ª pasada): con la hoja abierta, `body` seguía en
  // `overflow: visible` — «scroll chaining» clásico, el gesto que llega al
  // final del contenido de la hoja arrastra la página de detrás. Mismo hook
  // ya usado por `PublicSheet`/`DashboardSheet` (components/ui/use-dialog-
  // a11y.ts), con su cuenta de hojas anidadas — no se reinventa aquí.
  useBloquearScrollFondo(open);

  const [dy, setDy] = useState(0);
  const [arrastrando, setArrastrando] = useState(false);
  const y0 = useRef<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pie = useRef<HTMLDivElement>(null);
  const pasoDos = useRef<HTMLDivElement>(null);

  // Quien abre esta pantalla suele desmontarla al cerrar, y así desaparecía de golpe: primero se va y luego se avisa.
  const [saliendo, setSaliendo] = useState(false);
  const esCompleta = !!completa;
  // Hoja alta recién cerrada: su velo sigue recogiendo toques un momento. Su botón («Usar esta plaza») está justo encima del
  // que paga: el segundo toque de un doble toque caería en él. Con un reloj y no con la transición, que con «reducir
  // movimiento» no existe.
  const [antes, setAntes] = useState(open);
  const [recogiendo, setRecogiendo] = useState(false);
  if (antes !== open) { setAntes(open); setRecogiendo(!!alta && !open); }
  useEffect(() => {
    if (!recogiendo) return;
    const reloj = window.setTimeout(() => setRecogiendo(false), SALIDA_MS);
    return () => window.clearTimeout(reloj);
  }, [recogiendo]);
  const sinCerrar = completa?.sinCerrar === true;
  const directa = completa?.directa === true;
  const enPasoDos = completa?.segundo?.abierto === true;
  const quieta = completa?.quieta === true;
  const volver = enPasoDos && !sinCerrar ? completa?.segundo?.onVolver : undefined;
  const cerrarCompleta = useCallback(() => {
    if (sinCerrar || saliendo || quieta) return;
    if (directa || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { onClose(); return; }
    setSaliendo(true);
    window.setTimeout(() => { setSaliendo(false); onClose(); }, SALIDA_MS);
  }, [sinCerrar, saliendo, quieta, directa, onClose]);

  // Lo que puede recibir foco DENTRO de la hoja, en orden de tabulación. Se
  // recalcula en cada Tab a propósito: el contenido cambia mientras está
  // abierta (la hoja de compra pasa de un botón a un formulario de tarjeta).
  const focosables = useCallback(() => Array.from(
    panel.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])',
    ) ?? [],
  ).filter((el) => (el.offsetParent !== null || el.tagName === 'IFRAME') && !el.closest('[inert]')), []);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      // Con una hoja encima de otra (el código de descuento sobre la «Reserva»), Escape y Tab son de la de ARRIBA: sin
      // esto Escape cerraba las dos a la vez. La de arriba es la de mayor `z-index` y, a igualdad, la última del documento:
      // el orden solo no vale, porque una hoja que vive DENTRO de otra se monta antes que ella.
      const capa = (n: Element) => Number(getComputedStyle(n).zIndex) || 0;
      const abiertos = [...document.querySelectorAll('[role="dialog"][aria-modal]:not([inert])')];
      if (abiertos.length > 1 && abiertos.reduce((a, b) => (capa(b) >= capa(a) ? b : a)) !== panel.current) return;
      if (e.key === 'Escape') { if (volver) volver(); else if (esCompleta) cerrarCompleta(); else onClose(); return; }
      if (e.key !== 'Tab') return;
      // Trampa de foco. Sin esto, Tab desde el último control de la hoja se
      // iba a la página de debajo —que está tapada por el velo— y no había
      // forma de volver sin ratón.
      //
      // Ojo: cuando el foco está DENTRO de un iframe (el bloque de tarjeta de
      // Stripe), sus eventos no llegan a este documento, así que este manejador
      // ni se ejecuta y el tabulado interno de Stripe funciona como siempre.
      const items = focosables();
      if (items.length === 0) { e.preventDefault(); panel.current?.focus(); return; }
      const primero = items[0];
      const ultimo = items[items.length - 1];
      const activo = document.activeElement;
      // El foco puede estar FUERA del panel sin que nadie haya tabulado hacia
      // afuera: basta con que desaparezca el control que lo tenía. Pasa en esta
      // misma app —al pulsar «Continuar al pago», ese botón se va del DOM y el
      // foco cae al <body>—, y desde ahí el siguiente Tab se iba a la página
      // tapada. Comprobar solo los extremos no lo cubría.
      if (!panel.current?.contains(activo)) {
        e.preventDefault();
        (e.shiftKey ? ultimo : primero).focus();
        return;
      }
      if (!e.shiftKey && activo === ultimo) { e.preventDefault(); primero.focus(); }
      else if (e.shiftKey && (activo === primero || activo === panel.current)) { e.preventDefault(); ultimo.focus(); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [open, onClose, focosables, esCompleta, cerrarCompleta, volver]);

  // Lo que ocupa el pie (cambia con la opción elegida), para que lo último del contenido no se quede debajo.
  const conPie = !!completa?.pie;
  useEffect(() => {
    const barra = pie.current;
    const hoja = panel.current;
    if (!conPie || !barra || !hoja) return;
    const medir = () => hoja.style.setProperty('--alto-pie', `${barra.offsetHeight}px`);
    medir();
    const o = new ResizeObserver(medir);
    o.observe(barra);
    return () => { o.disconnect(); hoja.style.removeProperty('--alto-pie'); };
  }, [conPie]);

  // Entrar al abrir y VOLVER al cerrar. El destino de vuelta se captura al
  // abrir: en ese momento `document.activeElement` sigue siendo el control que
  // la abrió.
  useEffect(() => {
    if (!open) return;
    const previo = document.activeElement as HTMLElement | null;
    // Al panel, no al primer botón: leer el título antes que la primera acción
    // es lo que hace un diálogo bien hecho, y evita disparar sin querer un
    // control con la barra espaciadora nada más abrir.
    panel.current?.focus({ preventScroll: true });
    return () => { previo?.focus?.({ preventScroll: true }); };
  }, [open]);

  // Al cambiar de paso, el foco va al que se ve (el botón que lo tenía ha desaparecido) y el segundo empieza por arriba.
  const pasoVisto = useRef(false);
  useEffect(() => {
    if (pasoVisto.current === enPasoDos) return;
    pasoVisto.current = enPasoDos;
    if (enPasoDos) pasoDos.current?.scrollTo({ top: 0 });
    panel.current?.focus({ preventScroll: true });
  }, [enPasoDos]);

  // Derivado, no sincronizado: cerrada, el desplazamiento es 0 sin más.
  const desplazamiento = open ? dy : 0;

  const soltar = () => {
    // El umbral del kit: por debajo de 90 px vuelve a su sitio, por encima cierra.
    if (dy > 90) onClose();
    y0.current = null;
    setArrastrando(false);
    setDy(0);
  };

  // El portal solo existe tras montar: en el render del servidor no hay
  // `document`. Con `useSyncExternalStore` y no con un `useState` + efecto,
  // que es lo que rechaza el React Compiler de este repo (y con razón: sería
  // un render en cascada por cada hoja de la app). Mismo patrón que
  // `lib/use-atajo-buscar.ts`.
  const montado = useSyncExternalStore(sinSuscripcion, () => true, () => false);
  if (!montado) return null;

  const anfitrion = document.getElementById('student-portal-host') ?? document.body;
  if (completa) {
    const puesta = open && !saliendo ? '' : undefined;
    return createPortal(
      <>
        {/* La pantalla de detrás se oscurece un poco mientras se aparta (`.va-detras`), como al entrar en una pantalla de iOS. */}
        {!directa && <div aria-hidden className="pantalla-completa__velo" data-abierta={puesta} />}
        <div
          ref={panel} tabIndex={-1} role="dialog" aria-modal aria-label={label} inert={!open || saliendo}
          className="pantalla-completa" data-abierta={puesta} data-directa={directa ? '' : undefined}
        >
          <CabeceraDePantalla titulo={completa.titulo} onCerrar={cerrarCompleta} sinCerrar={completa.sinCerrar} onVolver={volver} />
          <div className="pantalla-completa__cuerpo" data-apartado={enPasoDos ? '' : undefined} inert={enPasoDos}>{children}</div>
          {completa.segundo && (
            <div ref={pasoDos} className="pantalla-completa__cuerpo pantalla-completa__cuerpo--segundo" data-abierto={enPasoDos ? '' : undefined} inert={!enPasoDos}>
              {completa.segundo.children}
            </div>
          )}
          {completa.pie && <div ref={pie} className="pantalla-completa__pie">{completa.pie}</div>}
          {completa.encima}
          {quieta && <div aria-hidden className="pantalla-completa__quieta" />}
        </div>
      </>,
      anfitrion,
    );
  }

  if (alta) {
    return createPortal(
      <>
        <div aria-hidden onClick={onClose} className="hoja-alta__velo" data-abierta={open ? '' : undefined} data-recogiendo={recogiendo ? '' : undefined} />
        <div
          ref={panel} tabIndex={-1} role="dialog" aria-modal aria-label={label} inert={!open}
          className="hoja-alta" data-abierta={open ? '' : undefined}
        >
          <CabeceraDePantalla titulo={alta.titulo} onCerrar={onClose} />
          <div className="hoja-alta__cuerpo">{children}</div>
          {alta.pie && <div className="hoja-alta__pie">{alta.pie}</div>}
        </div>
      </>,
      anfitrion,
    );
  }

  return createPortal(
    <>
      <div
        onClick={onClose}
        aria-hidden
        style={{
          position: 'fixed', inset: 0, zIndex: 50, background: 'var(--overlay, rgba(15,15,15,.42))',
          opacity: open ? 1 : 0, pointerEvents: open ? 'auto' : 'none', transition: 'opacity .3s',
        }}
      />
      <div
        ref={panel}
        // Sin `tabIndex` un <div> no puede recibir foco, y sin foco dentro no
        // hay nada que atrapar: es lo que hace del diálogo el punto de partida.
        tabIndex={-1}
        role="dialog"
        aria-modal
        aria-label={label}
        // Cerrada solo está DESPLAZADA fuera de pantalla (para la animación de
        // salida): sin esto, Tab desde el CTA entraba en sus enlaces invisibles
        // y VoiceOver la leía como parte de la página.
        inert={!open}
        style={{
          position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 51, maxWidth: 640, margin: '0 auto',
          background: 'var(--background)',
          borderRadius: 'var(--radius-sheet) var(--radius-sheet) 0 0',
          boxShadow: 'var(--shadow-sheet)',
          paddingBottom: 'var(--safe-bottom)',
          transform: open ? `translateY(${desplazamiento}px)` : 'translateY(110%)',
          // Cerrada, además de desplazada, OCULTA (cuando termina de salir): solo
          // desplazada asomaba en cualquier captura de página entera —y en las
          // que se le enseñan al fundador— como una hoja fantasma a media
          // pantalla («Filtrar clases», «¿Cerrar sesión?») (auditoría del 6-oct).
          visibility: open ? 'visible' : 'hidden',
          // Mientras se arrastra no hay transición: el panel tiene que seguir al
          // dedo. Al soltar vuelve el spring. La visibilidad cambia al instante
          // al abrir y al FINAL de la salida al cerrar.
          transition: arrastrando ? 'none' : `transform var(--dur-sheet) var(--ease-spring), visibility 0s linear ${open ? '0s' : 'var(--dur-sheet)'}`,
          outline: 'none',
        }}
      >
        <div
          onPointerDown={(e) => { y0.current = e.clientY; setArrastrando(true); }}
          onPointerMove={(e) => { if (y0.current !== null) setDy(Math.max(0, e.clientY - y0.current)); }}
          onPointerUp={soltar}
          // Sin esto, soltar fuera del handle deja el panel pegado al dedo.
          onPointerCancel={soltar}
          // M-6 (auditoría 58ª): el padding de antes (9px arriba, 4px abajo)
          // dejaba una zona de arrastre de 17px de alto (9+4 del asa+4) —
          // menos de la mitad del mínimo táctil de 44px. El asa VISUAL (34×4)
          // no cambia; solo crece el área invisible que la rodea.
          style={{ padding: '20px 0 20px', touchAction: 'none', cursor: 'grab' }}
        >
          <div style={{ width: 34, height: 4, borderRadius: 99, background: 'var(--border-strong)', margin: '0 auto' }} />
        </div>
        {/* Tope de altura: con mucho contenido (bio larga + lista) el panel
            tapaba el velo y el handle quedaba fuera de pantalla — sin forma
            táctil de cerrar. */}
        <div style={{ padding: '10px 18px 26px', maxHeight: 'calc(100dvh - 120px)', overflowY: 'auto', overscrollBehavior: 'contain' }}>{children}</div>
      </div>
    </>,
    // ⚠️ El anfitrión va DENTRO de `.student-app` (lo pinta `StudentShell`).
    // A `document.body` la hoja sale bien colocada pero sin una sola regla del
    // kit encima: todo está scopeado en `.student-app`. El respaldo a `body`
    // es para las pantallas sueltas que no montan el shell — mejor descolocada
    // que no pintada.
    document.getElementById('student-portal-host') ?? document.body,
  );
}

/**
 * La ✕ redonda a la izquierda y el título centrado: la misma barra en la pantalla completa, en las hojas altas y en la carga.
 * Con `onVolver` (el segundo paso), a la izquierda va «‹» y la ✕ pasa a la derecha.
 */
export function CabeceraDePantalla({ titulo, onCerrar, sinCerrar = false, onVolver }: {
  titulo: string; onCerrar: () => void; sinCerrar?: boolean; onVolver?: () => void;
}) {
  return (
    <header className="cabecera-pantalla">
      {onVolver && (
        <button type="button" className="cabecera-pantalla__cerrar" aria-label="Volver" onClick={onVolver}>
          <Icono nombre="chevron-izquierda" tamano={22} grosor={1.8} aria-hidden />
        </button>
      )}
      <button type="button" className={`cabecera-pantalla__cerrar${onVolver ? ' cabecera-pantalla__cerrar--derecha' : ''}`} aria-label="Cerrar" onClick={onCerrar} disabled={sinCerrar}>
        <Icono nombre="cerrar" tamano={22} grosor={1.8} aria-hidden />
      </button>
      <h2>{titulo}</h2>
    </header>
  );
}
