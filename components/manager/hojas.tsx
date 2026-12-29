'use client';

// Las hojas de Tentare Manager, todas sobre `<dialog>` nativo: foco dentro, Esc cierra y el fondo no se toca
// mientras están abiertas. Cinco formas: acciones de una fila, confirmación, hoja completa, panel de arriba y el
// menú que sale de un título. Las que suben desde abajo se cierran también tirando de ellas; siempre hay además un botón.

import { Component, createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { UMBRAL_TECLADO_PX } from '@/lib/asistente/teclado';

/** Mientras la hoja se va, se queda como estaba: lo que la abrió ya no existe y se vería vacía. */
class Quieto extends Component<{ vivo: boolean; children: ReactNode }> {
  shouldComponentUpdate(siguiente: { vivo: boolean }) { return siguiente.vivo; }
  render() { return this.props.children; }
}

type Forma = 'acciones' | 'alerta' | 'completa' | 'panel' | 'menu';

/** El campo por el que empieza una hoja: al abrirla, el foco va a él y el teclado sale ya. Lo pone quien pinta el campo. */
export const primerCampo = (es: boolean | undefined) => (es ? { 'data-primero': '' } : {});

/**
 * ⚠️ El iPhone, al sacar el teclado, corre la pantalla hasta donde está el campo EN ESE MOMENTO. Con la hoja aún abajo, de
 * camino, la corría hasta el fondo: al llegar, lo que quedaba sobre el teclado era el final de la hoja, vacío. Así que
 * primero se coloca, luego se enfoca y solo entonces sube (`data-entra`, en manager.css).
 */
function mostrar(d: HTMLDialogElement) {
  const campo = d.querySelector<HTMLElement>('[data-primero]');
  if (!campo) { d.showModal(); return; }
  d.dataset.entra = 'colocada';
  d.showModal();
  campo.focus({ preventScroll: true });
  d.dataset.entra = 'sube';
}

function Dialogo({ abierta, forma, corta, etiqueta, alCerrar, children }: {
  abierta: boolean; forma: Forma; corta?: boolean; etiqueta: string; alCerrar: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const sigueAbierta = useRef(abierta);
  useEffect(() => {
    sigueAbierta.current = abierta;
    const d = ref.current;
    if (!d) return;
    if (abierta && !d.open) mostrar(d);
    if (!abierta && d.open) d.close();
  }, [abierta]);
  // El teclado tapa el final de la hoja sin encogerla: se le cuenta cuánto, y ese hueco deja deslizar hasta el último campo.
  useEffect(() => {
    const vista = window.visualViewport;
    if (!abierta || !vista) return;
    const medir = () => {
      const tapado = Math.round(document.documentElement.clientHeight - vista.height * vista.scale);
      ref.current?.style.setProperty('--gm-teclado', `${tapado < UMBRAL_TECLADO_PX ? 0 : tapado}px`);
    };
    medir();
    vista.addEventListener('resize', medir);
    return () => vista.removeEventListener('resize', medir);
  }, [abierta]);
  return (
    <dialog
      ref={ref}
      className="gm-hoja"
      data-forma={forma}
      data-corta={corta || undefined}
      aria-label={etiqueta}
      // React sube el `close` de una pregunta abierta encima: sin mirar de quién es, cancelarla cerraría también esta hoja.
      // Escape o «atrás» de Android: decide quien la abrió (puede preguntar antes), no el navegador.
      onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); alCerrar(); } }}
      // Si el navegador la cierra igualmente y sigue pedida, vuelve con lo escrito.
      onClose={(e) => {
        if (e.target !== e.currentTarget || !sigueAbierta.current) return;
        const d = e.currentTarget;
        alCerrar();
        requestAnimationFrame(() => { if (sigueAbierta.current && !d.open) mostrar(d); });
      }}
      onClick={(e) => { if (e.target === e.currentTarget) alCerrar(); }}
    >
      <Quieto vivo={abierta}>{children}</Quieto>
    </dialog>
  );
}

/** Mueve la hoja con el dedo (y el velo se aclara con ella); `null` la devuelve a su sitio, o a donde la lleve su animación. */
function llevar(zona: HTMLElement, y: number | null): void {
  const hoja = zona.closest('dialog');
  if (!hoja) return;
  hoja.style.transition = y === null ? '' : 'none';
  hoja.style.translate = y === null ? '' : `0 ${y}px`;
  hoja.toggleAttribute('data-tirando', y !== null);
  if (y === null) hoja.style.removeProperty('--gm-tirado');
  else hoja.style.setProperty('--gm-tirado', String(Math.min(1, y / Math.max(1, hoja.offsetHeight))));
}

/** La zona de la que se tira hacia abajo para cerrar. Sigue al dedo; un tirón corto y rápido también vale. */
function Agarre({ alCerrar, clase, children }: { alCerrar: () => void; clase?: string; children: ReactNode }) {
  const inicio = useRef<{ y: number; en: number } | null>(null);
  return (
    <div
      className={clase ? `gm-agarre ${clase}` : 'gm-agarre'}
      onPointerDown={(e) => {
        if (!e.isPrimary || (e.target as Element).closest('button, a')) return;
        inicio.current = { y: e.clientY, en: e.timeStamp };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => { if (inicio.current) llevar(e.currentTarget, Math.max(0, e.clientY - inicio.current.y)); }}
      onPointerUp={(e) => {
        if (!inicio.current) return;
        const y = e.clientY - inicio.current.y;
        const rapido = y / Math.max(1, e.timeStamp - inicio.current.en) > 0.5;
        inicio.current = null;
        llevar(e.currentTarget, null);
        if (y > 110 || (y > 24 && rapido)) alCerrar();
      }}
      onPointerCancel={(e) => { inicio.current = null; llevar(e.currentTarget, null); }}
    >
      <span className="gm-tirador" aria-hidden />
      {children}
    </div>
  );
}

export interface AccionHoja { texto: string; peligro?: boolean; icono?: ReactNode; alElegir: () => void }

/**
 * Lo que se puede hacer con una fila, y «Cancelar». Con `confirmar`, la misma pregunta en el centro de la pantalla:
 * para lo que no tiene vuelta atrás.
 */
export function HojaAcciones({ abierta, titulo, sub, acciones, alCerrar, textoCerrar = 'Cancelar', confirmar, children }: {
  abierta: boolean; titulo: string; sub?: string; acciones: AccionHoja[]; alCerrar: () => void;
  /** El detalle de la fila, entre el título y lo que se puede hacer con ella. */
  children?: ReactNode;
  /** Para cuando «Cancelar» sería ambiguo (la propia acción es cancelar algo). */
  textoCerrar?: string;
  confirmar?: boolean;
}) {
  const elegir = (a: AccionHoja) => { alCerrar(); a.alElegir(); };
  if (confirmar) {
    return (
      <Dialogo abierta={abierta} forma="alerta" etiqueta={titulo} alCerrar={alCerrar}>
        <div className="gm-alerta">
          <p className="gm-hoja-titulo">{titulo}</p>
          {sub && <p className="gm-hoja-sub">{sub}</p>}
          <div className="gm-alerta-botones">
            <button type="button" onClick={alCerrar}>{textoCerrar}</button>
            {acciones.map((a) => (
              <button key={a.texto} type="button" data-peligro={a.peligro || undefined} onClick={() => elegir(a)}>{a.texto}</button>
            ))}
          </div>
        </div>
      </Dialogo>
    );
  }
  return (
    <Dialogo abierta={abierta} forma="acciones" etiqueta={titulo} alCerrar={alCerrar}>
      <div className="gm-hoja-tarjeta">
        <Agarre alCerrar={alCerrar}>
          <div className="gm-hoja-cabecera">
            <p className="gm-hoja-titulo">{titulo}</p>
            {sub && <p className="gm-hoja-sub">{sub}</p>}
          </div>
        </Agarre>
        {children}
        {acciones.map((a, i) => (
          <button key={`${i}-${a.texto}`} type="button" className="gm-hoja-accion" data-peligro={a.peligro || undefined} onClick={() => elegir(a)}>
            {a.icono}
            {a.texto}
          </button>
        ))}
        <button type="button" className="gm-hoja-cancelar" onClick={alCerrar}>{textoCerrar}</button>
      </div>
    </Dialogo>
  );
}

/** El sitio de la cabecera donde va el botón de la hoja: lo pone quien está dentro (un formulario que aún se está leyendo no tiene). */
const Hueco = createContext<HTMLElement | null>(null);
export function AccionDeHoja({ children }: { children: ReactNode }) {
  const hueco = useContext(Hueco);
  return hueco && createPortal(children, hueco);
}

/** Casi toda la pantalla: ✕ a la izquierda, título centrado y, si hace falta, su botón a la derecha. `corta`: solo lo que ocupa. */
export function HojaCompleta({ abierta, titulo, etiqueta, sub, accion, corta, alCerrar, textoCerrar = 'Cancelar', children }: {
  abierta: boolean; titulo: string;
  /** Cómo se llama la hoja para quien no la ve, si no es el título. */
  etiqueta?: string;
  sub?: ReactNode; accion?: ReactNode; corta?: boolean; alCerrar: () => void; textoCerrar?: string; children: ReactNode;
}) {
  const [hueco, setHueco] = useState<HTMLElement | null>(null);
  return (
    <Dialogo abierta={abierta} forma="completa" corta={corta} etiqueta={etiqueta ?? titulo} alCerrar={alCerrar}>
      <div className="gm-hoja-entera">
        <Agarre alCerrar={alCerrar} clase="gm-hoja-barra">
          <div className="gm-hoja-barra-fila">
            <button type="button" className="gm-circulo" aria-label={textoCerrar} onClick={alCerrar}><X aria-hidden size={20} /></button>
            <p className="gm-hoja-titulo">{titulo}</p>
            <div ref={setHueco} className="gm-hoja-barra-accion">{accion}</div>
          </div>
          {sub}
        </Agarre>
        <Hueco.Provider value={hueco}>{children}</Hueco.Provider>
      </div>
    </Dialogo>
  );
}

/** Baja desde la cabecera: tu cuenta o las sedes. */
export function PanelArriba({ abierta, etiqueta, alCerrar, children }: { abierta: boolean; etiqueta: string; alCerrar: () => void; children: ReactNode }) {
  return (
    <Dialogo abierta={abierta} forma="panel" etiqueta={etiqueta} alCerrar={alCerrar}>
      <ul className="gm-panel">{children}</ul>
    </Dialogo>
  );
}

/** Sale del título de la pantalla y crece desde él: cambiar entre las secciones del estudio. */
export function MenuDelTitulo({ abierta, etiqueta, alCerrar, children }: { abierta: boolean; etiqueta: string; alCerrar: () => void; children: ReactNode }) {
  return (
    <Dialogo abierta={abierta} forma="menu" etiqueta={etiqueta} alCerrar={alCerrar}>
      <ul className="gm-menu-cristal">{children}</ul>
    </Dialogo>
  );
}
