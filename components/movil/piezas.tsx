'use client';

// Las piezas del panel en el teléfono, calcadas de la app de Shopify (diseño aprobado el 30-dic-2026). Solo se pintan con
// `usePanelMovil()`: el ordenador y los demás estudios no las ven. Su aspecto y sus medidas, en `movil.css`.
// Aquí no hay datos ni permisos: cada pantalla trae los suyos y los mismos manejadores que usa en el ordenador.

import { TirarParaActualizar } from '@/components/movil/tirar';
import './movil.css';
import { Fragment, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type Ref } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { ArrowUpDown, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Ellipsis, ListFilter, Search, SquareCheck, X, type LucideIcon } from 'lucide-react';
import { DashboardDrawer } from '@/components/ui/dashboard-drawer';
import { anfitrionPortal } from '@/lib/panel-portal';
import { iniciales } from '@/lib/mensajeria/presentacion';

export function Pantalla({ children, ...resto }: { children: ReactNode; 'data-tour'?: string; 'data-testid'?: string }) {
  return <div className="mv mv-pantalla" {...resto}>{children}</div>;
}

export interface Vista { id: string; texto: string; n?: number; alElegir: () => void }
export interface Accion {
  texto: string; nota?: string; icono?: LucideIcon; peligro?: boolean; apagada?: boolean; href?: string;
  /** WhatsApp, correo o teléfono: sale del panel. */
  externo?: boolean; alElegir?: () => void;
  /** Abre un grupo con este rótulo. */
  grupo?: string;
}

/** El título de una sección. Con `vistas`, se pulsa y las despliega; con `atras`, es una pantalla de dentro. */
export function Cabecera({ titulo, sub, vistas, vista, atras, tour, children }: {
  /** Lo que el tutorial señala en el título con vistas. */
  tour?: string;
  titulo: string; sub?: ReactNode; vistas?: readonly Vista[]; vista?: string; atras?: (e: React.MouseEvent) => void;
  /** Los botones de la derecha: `BotonCabecera` dentro de una cápsula. */
  children?: ReactNode;
}) {
  const boton = useRef<HTMLButtonElement>(null);
  const [abierto, setAbierto] = useState(false);
  const conVistas = vistas && vistas.length > 1;
  return (
    <>
    <header className="mv-cabecera" data-dentro={atras ? '' : undefined}>
      {atras && <button type="button" className="mv-redondo mv-vidrio" aria-label="Atrás" onClick={atras}><ChevronLeft size={24} aria-hidden /></button>}
      <h1>
        {conVistas ? (
          <button ref={boton} type="button" className="mv-titulo" data-tour={tour} aria-haspopup="menu" aria-expanded={abierto} onClick={() => setAbierto(true)}>
            <span>{titulo}</span><ChevronDown size={18} aria-hidden />
          </button>
        ) : titulo}
        {sub && <small>{sub}</small>}
      </h1>
      {children && <div className="mv-capsula mv-vidrio">{children}</div>}
      {conVistas && (
        <MenuCristal abierto={abierto} ancla={boton} etiqueta="Vistas" alCerrar={() => setAbierto(false)}>
          {vistas.map((v) => (
            <button key={v.id} type="button" role="menuitemradio" aria-checked={v.id === vista} onClick={() => { setAbierto(false); v.alElegir(); }}>
              {v.id === vista ? <Check size={16} strokeWidth={2.6} aria-hidden /> : <i data-hueco aria-hidden />}
              <span>{v.texto}</span>
              {!!v.n && <small data-n>{v.n}</small>}
            </button>
          ))}
        </MenuCristal>
      )}
    </header>
    {/* En las de dentro no: ahí se está rellenando algo. */}
    {!atras && <TirarParaActualizar />}
    </>
  );
}

export function BotonCabecera({ etiqueta, Icono, ref, ...resto }: { etiqueta: string; Icono: LucideIcon; ref?: Ref<HTMLButtonElement> } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button ref={ref} type="button" aria-label={etiqueta} {...resto}><Icono size={24} strokeWidth={2} aria-hidden /></button>;
}

/** Un menú de cristal que crece desde `ancla`. Flechas y Escape, como cualquier menú. */
export function MenuCristal({ abierto, ancla, etiqueta, alCerrar, children }: {
  abierto: boolean; ancla: { current: HTMLElement | null }; etiqueta: string; alCerrar: () => void; children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const m = menu.current;
    const a = ancla.current;
    if (!abierto || !m || !a) return;
    const r = a.getBoundingClientRect();
    const derecha = r.left + r.width / 2 > window.innerWidth / 2;
    m.style.top = `${r.bottom + 8}px`;
    if (derecha) { m.style.right = '16px'; m.style.transformOrigin = `calc(100% - ${Math.max(0, window.innerWidth - 16 - r.right + r.width / 2)}px) -24px`; }
    else { m.style.left = '16px'; m.style.transformOrigin = '40px -24px'; }
    const filas = () => [...m.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
    (m.querySelector<HTMLElement>('[aria-checked="true"]') ?? filas()[0])?.focus({ preventScroll: true });
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); alCerrar(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const f = filas();
      f[(f.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1) + f.length) % f.length]?.focus();
    };
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('keydown', tecla); a.focus({ preventScroll: true }); };
  }, [abierto, ancla, alCerrar]);
  if (!abierto) return null;
  return createPortal(
    <div className="mv"><div className="mv-fondo" onClick={alCerrar} /><div ref={menu} className="mv-menu" role="menu" aria-label={etiqueta}>{children}</div></div>,
    anfitrionPortal(),
  );
}

export function FilaMenu({ accion, alCerrar }: { accion: Accion; alCerrar: () => void }) {
  const { texto, icono: Icono, peligro, href, alElegir, apagada } = accion;
  const dentro = <>{Icono && <Icono size={20} aria-hidden />}<span>{texto}</span></>;
  if (href) return <Link href={href} role="menuitem" onClick={alCerrar}>{dentro}</Link>;
  return <button type="button" role="menuitem" disabled={apagada} data-peligro={peligro || undefined} onClick={() => { alCerrar(); alElegir?.(); }}>{dentro}</button>;
}

/** El buscador de una lista, con ordenar y filtrar dentro. Al escribir, la ✕ que lo vacía ocupa su sitio. */
export function Buscador({ valor, alCambiar, etiqueta, alOrdenar, alFiltrar, puestos = 0, alSeleccionar, seleccionando, testidCampo, ...resto }: {
  valor: string; alCambiar: (v: string) => void; etiqueta: string; alOrdenar?: () => void; alFiltrar?: () => void;
  /** Cuántos filtros hay puestos: se dice en el botón. */
  puestos?: number;
  /** Marcar varias filas a la vez. */
  alSeleccionar?: () => void; seleccionando?: boolean; 'data-tour'?: string; testidCampo?: string;
}) {
  return (
    <div className="mv-buscar mv-vidrio" role="search" {...resto}>
      <Search size={22} aria-hidden />
      <input type="search" enterKeyHint="search" autoComplete="off" value={valor} onChange={(e) => alCambiar(e.target.value)} placeholder="Buscar" aria-label={etiqueta} data-testid={testidCampo} />
      {valor && <button type="button" aria-label="Borrar la búsqueda" onClick={() => alCambiar('')}><X size={20} aria-hidden /></button>}
      {alSeleccionar && <button type="button" aria-pressed={!!seleccionando} aria-label={seleccionando ? 'Dejar de seleccionar' : 'Seleccionar varias'} onClick={alSeleccionar}>{seleccionando ? <X size={21} aria-hidden /> : <SquareCheck size={21} aria-hidden />}</button>}
      {!valor && alOrdenar && <button type="button" aria-label="Ordenar" onClick={alOrdenar}><ArrowUpDown size={21} aria-hidden /></button>}
      {!valor && alFiltrar && <button type="button" aria-label={puestos ? `Filtrar (${puestos} puestos)` : 'Filtrar'} data-puestos={puestos || undefined} onClick={alFiltrar}><ListFilter size={22} aria-hidden /></button>}
    </div>
  );
}

export interface Chip { id: string; texto: string; n?: number; testid?: string }
export function Chips({ chips, activo, alElegir, etiqueta, ...resto }: { chips: readonly Chip[]; activo: string; alElegir: (id: string) => void; etiqueta: string; 'data-tour'?: string }) {
  const tira = useRef<HTMLDivElement>(null);
  useEffect(() => { tira.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [activo]);
  return (
    <div ref={tira} className="mv-chips" role="radiogroup" aria-label={etiqueta} {...resto}>
      {chips.map((c) => (
        <button key={c.id} type="button" role="radio" aria-checked={c.id === activo} data-testid={c.testid} onClick={() => alElegir(c.id)}>{c.texto}{!!c.n && c.id !== chips[0].id && <small>{c.n}</small>}</button>
      ))}
    </div>
  );
}

export function Cifras({ children, ...resto }: { children: ReactNode; 'data-tour'?: string }) { return <div className="mv-cifras" {...resto}>{children}</div>; }
export function Cifra({ que, cuanto, variacion, mal, neutra, puesta, alPulsar }: {
  /** El detalle no es ni bueno ni malo: en gris. */
  neutra?: boolean;
  /** Es la que está filtrando la lista. */
  puesta?: boolean; que: string; cuanto: ReactNode; variacion?: ReactNode; mal?: boolean; alPulsar?: () => void }) {
  const dentro = <><small>{que}</small><strong>{cuanto}</strong>{variacion && <em data-mal={mal || undefined} data-neutra={neutra || undefined}>{variacion}</em>}</>;
  return alPulsar ? <button type="button" aria-pressed={puesta} onClick={alPulsar}>{dentro}</button> : <div>{dentro}</div>;
}

export type Tono = 'verde' | 'azul' | 'rosa' | 'amarillo';
export function Sello({ children, tono }: { children: ReactNode; tono?: Tono }) { return <span className="mv-sello" data-tono={tono}>{children}</span>; }

/** Las iniciales (o lo que se le pase) en el cuadrado de la izquierda. Es adorno: el nombre va al lado. */
export function Mosaico({ nombre, marcado, children }: { nombre?: string; marcado?: boolean; children?: ReactNode }) {
  return <span className="mv-mosaico" data-marcado={marcado || undefined} aria-hidden>{marcado ? <Check size={26} strokeWidth={2.4} /> : children ?? iniciales(nombre ?? '')}</span>;
}

/** Una fila de lista. `datos`, los detalles cortos bajo el título; los vacíos no salen. */
export function Fila({ mosaico, titulo, datos = [], derecha, href, alPulsar, ...resto }: {
  mosaico?: ReactNode; titulo: ReactNode; datos?: ReadonlyArray<ReactNode>; derecha?: ReactNode; href?: string; alPulsar?: (e: React.MouseEvent) => void;
  [dato: `data-${string}`]: string | undefined; 'aria-pressed'?: boolean; 'aria-label'?: string; disabled?: boolean;
}) {
  const vivos = datos.filter((d) => d != null && d !== false && d !== '');
  const dentro = <>{mosaico}<span className="mv-texto"><b>{titulo}</b>{vivos.length > 0 && <span className="mv-datos">{vivos.map((d, i) => <span key={i}>{d}</span>)}</span>}</span>{derecha}</>;
  const { disabled, ...atributos } = resto;
  return href
    ? <Link href={href} className="mv-fila" onClick={alPulsar} {...atributos}>{dentro}</Link>
    : <button type="button" className="mv-fila" disabled={disabled} onClick={alPulsar} {...atributos}>{dentro}</button>;
}

/** Una fila que además lleva su propio botón: todo lo demás de la fila abre `href` o hace `alPulsar`. */
export function FilaConBoton({ mosaico, titulo, datos = [], derecha, sello, abajo, href, alPulsar, lee, marcada, ...resto }: {
  /** Al lado del nombre: así los detalles tienen todo el ancho. */
  sello?: ReactNode;
  mosaico?: ReactNode; titulo: ReactNode; datos?: ReadonlyArray<ReactNode>; derecha?: ReactNode; abajo?: ReactNode; href?: string; alPulsar?: (e: React.MouseEvent) => void;
  lee?: string; marcada?: boolean; [dato: `data-${string}`]: string | undefined;
}) {
  const vivos = datos.filter((d) => d != null && d !== false && d !== '');
  return (
    <div className="mv-fila" {...resto}>
      {mosaico}
      <span className="mv-texto">
        <span className="mv-linea"><b>{href ? <Link href={href} className="mv-cubre" onClick={alPulsar} aria-label={lee} aria-pressed={marcada}>{titulo}</Link> : <button type="button" className="mv-cubre" onClick={alPulsar} aria-label={lee} aria-pressed={marcada}>{titulo}</button>}</b>{sello}</span>
        {vivos.length > 0 && <span className="mv-datos">{vivos.map((d, i) => <span key={i}>{d}</span>)}</span>}
        {abajo && <span className="mv-encima">{abajo}</span>}
      </span>
      {derecha}
    </div>
  );
}

export function Seccion({ titulo, n, children }: { titulo: string; n?: number; children?: ReactNode }) {
  return <div className="mv-seccion"><h2>{titulo}</h2>{n != null && <span data-n>{n}</span>}{children}</div>;
}
export function Tarjeta({ children, rayas, dentro, etiqueta, ...resto }: { 'data-testid'?: string; children: ReactNode; rayas?: boolean; dentro?: boolean; etiqueta?: string }) {
  return <section className="mv-tarjeta" data-rayas={rayas || undefined} data-dentro={dentro || undefined} aria-label={etiqueta} {...resto}>{children}</section>;
}
export function Renglon({ Icono, texto, nota, valor, fuerte, href, alPulsar, derecha, flecha = !!(href || alPulsar), abierto }: {
  /** Si lo que hace es desplegar algo debajo. */
  abierto?: boolean;
  Icono?: LucideIcon; texto: ReactNode; nota?: ReactNode; valor?: ReactNode; fuerte?: boolean; href?: string; alPulsar?: () => void; derecha?: ReactNode; flecha?: boolean;
}) {
  const dentro = (
    <>
      {Icono && <Icono size={21} aria-hidden />}
      <span data-centro>{nota ? <><b>{texto}</b><small>{nota}</small></> : texto}</span>
      {valor != null && <span data-valor={fuerte ? 'fuerte' : ''}>{valor}</span>}
      {derecha}
      {flecha && <ChevronRight size={20} data-flecha aria-hidden />}
    </>
  );
  if (href) return <Link href={href} className="mv-renglon">{dentro}</Link>;
  if (alPulsar) return <button type="button" aria-expanded={abierto} className="mv-renglon" onClick={alPulsar}>{dentro}</button>;
  return <div className="mv-renglon">{dentro}</div>;
}

/** Un ajuste que se enciende. */
export function RenglonInterruptor({ texto, nota, valor, alCambiar }: { texto: ReactNode; nota?: ReactNode; valor: boolean; alCambiar: (v: boolean) => void }) {
  return (
    <label className="mv-renglon">
      <span data-centro>{nota ? <><b>{texto}</b><small>{nota}</small></> : texto}</span>
      <input type="checkbox" className="mv-inter" checked={valor} onChange={(e) => alCambiar(e.target.checked)} />
    </label>
  );
}
/** Un apartado dentro de una pantalla: su título, lo que se le puede añadir y una línea que lo explica. */
export function Apartado({ titulo, n, accion, nota, children, ...resto }: {
  titulo: string; n?: number; accion?: { texto: string; etiqueta?: string; alPulsar: () => void } | null; nota?: ReactNode; children: ReactNode; 'data-testid'?: string; id?: string;
}) {
  return (
    <section className="mv" aria-label={titulo} {...resto}>
      <Seccion titulo={titulo} n={n}>{accion && <button type="button" aria-label={accion.etiqueta} onClick={accion.alPulsar}>{accion.texto}</button>}</Seccion>
      {nota && <p className="mv-texto-largo">{nota}</p>}
      {children}
    </section>
  );
}
/** Un renglón con más de una cosa que hacer: «…» abre su hoja. Sin acciones, es un renglón de solo leer. */
export function RenglonMas({ texto, nota, sello, acciones = [], de, children, ...resto }: {
  texto: ReactNode; nota?: ReactNode; sello?: ReactNode; acciones?: readonly Accion[];
  /** De qué son las acciones: lo lee el botón y titula la hoja. */
  de: string; children?: ReactNode; 'data-testid'?: string;
}) {
  const [abierta, setAbierta] = useState(false);
  return (
    <div className="mv-renglon mv-renglon-mas" {...resto}>
      <span data-centro><span className="mv-linea"><b>{texto}</b>{sello}</span>{nota && <small>{nota}</small>}{children}</span>
      {acciones.length > 0 && <button type="button" className="mv-mas" aria-label={`Acciones: ${de}`} aria-haspopup="dialog" onClick={() => setAbierta(true)}><Ellipsis size={22} aria-hidden /></button>}
      {acciones.length > 0 && <HojaAcciones abierta={abierta} titulo={de} acciones={acciones} alCerrar={() => setAbierta(false)} />}
    </div>
  );
}
/** Un ajuste con una lista de valores: el selector del sistema, puesto encima. */
export function RenglonSelector({ texto, valor, alCambiar, opciones, vacio }: {
  texto: string; valor: string; alCambiar: (v: string) => void; opciones: ReadonlyArray<{ valor: string; texto: string }>;
  /** Cómo se llama no elegir nada. Sin él, siempre hay un valor. */
  vacio?: string;
}) {
  return (
    <label className="mv-renglon mv-selector">
      <span data-centro>{texto}</span>
      <span data-valor={valor ? 'fuerte' : ''}>{opciones.find((o) => o.valor === valor)?.texto ?? vacio}</span>
      <ChevronsUpDown size={18} data-flecha aria-hidden />
      <select value={valor} onChange={(e) => alCambiar(e.target.value)} aria-label={texto}>
        {vacio !== undefined && <option value="">{vacio}</option>}
        {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
      </select>
    </label>
  );
}
/** Un campo de formulario, con su nombre encima. */
export function Campo({ etiqueta, ayuda, children }: { etiqueta: string; ayuda?: ReactNode; children: ReactNode }) {
  return <label className="mv-campo"><span>{etiqueta}</span>{children}{ayuda && <small>{ayuda}</small>}</label>;
}
/** Ir de un periodo al anterior o al siguiente. */
export function Periodo({ texto, alAnterior, alSiguiente, anterior = 'Periodo anterior', siguiente = 'Periodo siguiente', children }: {
  texto: ReactNode; alAnterior?: () => void; alSiguiente?: () => void; anterior?: string; siguiente?: string;
  /** Al final, «Hoy». */
  children?: ReactNode;
}) {
  return (
    <div className="mv-periodo">
      <button type="button" aria-label={anterior} disabled={!alAnterior} onClick={alAnterior}><ChevronLeft size={22} aria-hidden /></button>
      <span aria-live="polite">{texto}</span>
      <button type="button" aria-label={siguiente} disabled={!alSiguiente} onClick={alSiguiente}><ChevronRight size={22} aria-hidden /></button>
      {children}
    </div>
  );
}

export function Boton({ tono, children, ...resto }: { tono?: 'negro' | 'rojo' } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="mv-boton" data-tono={tono} {...resto}>{children}</button>;
}
export function Aviso({ children, tono, accion, alCerrar, ...resto }: {
  children: ReactNode; tono?: 'amarillo'; accion?: { texto: string; href?: string; alPulsar?: () => void }; alCerrar?: () => void; 'aria-label'?: string; 'data-testid'?: string;
}) {
  return (
    <div className="mv-aviso" role="status" data-tono={tono} {...resto}>
      {alCerrar && <button type="button" className="mv-cerrar" aria-label="Cerrar el aviso" onClick={alCerrar}><X size={20} aria-hidden /></button>}
      <div>{children}</div>
      {accion && (accion.href ? <Link href={accion.href} className="mv-boton">{accion.texto}</Link> : <button type="button" className="mv-boton" onClick={accion.alPulsar}>{accion.texto}</button>)}
    </div>
  );
}
export function Vacio({ titulo, children, accion }: { titulo: string; children?: ReactNode; accion?: ReactNode }) { return <div className="mv-vacio"><b>{titulo}</b>{children}{accion && <div className="mv-hueco">{accion}</div>}</div>; }

/** De aquí se tira hacia abajo para cerrar. Mueve la hoja entera con el dedo; un tirón corto y rápido también vale. */
function Agarre({ alCerrar, clase, children }: { alCerrar: () => void; clase?: string; children: ReactNode }) {
  const inicio = useRef<{ y: number; en: number } | null>(null);
  const mover = (e: { currentTarget: HTMLElement }, y: string) => { const h = e.currentTarget.closest<HTMLElement>('[role="dialog"]'); if (h) h.style.translate = y; };
  return (
    <div
      className={clase ? `mv-agarre ${clase}` : 'mv-agarre'}
      onTouchStart={(e) => { inicio.current = { y: e.touches[0].clientY, en: e.timeStamp }; }}
      onTouchMove={(e) => { if (inicio.current) mover(e, `0 ${Math.max(0, e.touches[0].clientY - inicio.current.y)}px`); }}
      onTouchCancel={(e) => { inicio.current = null; mover(e, ''); }}
      onTouchEnd={(e) => {
        if (!inicio.current) return;
        const y = e.changedTouches[0].clientY - inicio.current.y;
        const rapido = y / Math.max(1, e.timeStamp - inicio.current.en) > 0.5;
        inicio.current = null;
        if (y > 110 || (y > 24 && rapido)) alCerrar(); else mover(e, '');
      }}
    >
      {children}
    </div>
  );
}

/** Lo que se hace con lo marcado. Mientras hay algo marcado ocupa el sitio de la barra de abajo. */
export function BarraSeleccion({ etiqueta, texto, children }: { etiqueta: string; texto: ReactNode; children: ReactNode }) {
  return createPortal(<div className="mv mv-seleccion" data-barra-seleccion role="toolbar" aria-label={etiqueta}><strong>{texto}</strong>{children}</div>, anfitrionPortal());
}

/** Una hoja que sube. Flotante de cristal (acciones) o `grande`, casi a pantalla completa, con ✕, título y su botón.
 *  Sobre `DashboardDrawer`, y no sobre `<dialog>`: los diálogos del panel que se abren desde ella tienen que quedar encima. */
export function Hoja({ abierta, titulo, sub, alCerrar, grande, accion, etiqueta, children }: {
  abierta: boolean; titulo: string; sub?: ReactNode; alCerrar: () => void; grande?: boolean; accion?: ReactNode; etiqueta?: string; children: ReactNode;
}) {
  return (
    <DashboardDrawer
      open={abierta} onClose={alCerrar} label={etiqueta ?? titulo} desdeAbajo
      backdropClassName="mv mv-velo" sheetClassName={grande ? 'mv-hoja mv-hoja-grande' : 'mv-hoja'}
    >
      {grande ? (
        <Agarre alCerrar={alCerrar} clase="mv-hoja-cabeza">
          <button type="button" className="mv-redondo mv-vidrio" aria-label="Cerrar" onClick={alCerrar}><X size={22} aria-hidden /></button>
          <h2>{titulo}</h2>
          {accion ?? <i aria-hidden />}
        </Agarre>
      ) : <Agarre alCerrar={alCerrar}><h2>{titulo}</h2></Agarre>}
      <div className="mv-hoja-cuerpo">
        {sub && <p className="mv-hoja-sub">{sub}</p>}
        {children}
      </div>
    </DashboardDrawer>
  );
}

/** Para un cajón del ordenador que trae su propia cabecera: en el teléfono sube desde abajo, como una hoja grande. */
export const HOJA_MOVIL = { desdeAbajo: true, backdropClassName: 'mv mv-velo', sheetClassName: 'mv-hoja mv-hoja-grande cajon-modal mv-cajon' } as const;

export function HojaAcciones({ abierta, titulo, sub, pie, acciones, alCerrar }: { abierta: boolean; titulo: string; sub?: ReactNode; pie?: ReactNode; acciones: readonly Accion[]; alCerrar: () => void }) {
  return (
    <Hoja abierta={abierta} titulo={titulo} sub={sub} alCerrar={alCerrar}>
      <div role="menu" aria-label={titulo}>
        {acciones.map(({ texto, nota, icono: Icono, peligro, apagada, href, externo, alElegir, grupo }) => {
          const dentro = <>{Icono && <Icono size={22} aria-hidden />}<span>{texto}{nota && <small>{nota}</small>}</span></>;
          return (
            <Fragment key={texto}>
              {grupo && <p className="mv-grupo">{grupo}</p>}
              {href && externo
                ? <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" role="menuitem" className="mv-accion" onClick={alCerrar}>{dentro}</a>
                : href
                ? <Link href={href} role="menuitem" className="mv-accion" onClick={() => { alCerrar(); alElegir?.(); }}>{dentro}</Link>
                : <button type="button" role="menuitem" className="mv-accion" data-peligro={peligro || undefined} disabled={apagada} onClick={() => { alCerrar(); alElegir?.(); }}>{dentro}</button>}
            </Fragment>
          );
        })}
      </div>
      {pie && <p className="mv-hoja-sub">{pie}</p>}
    </Hoja>
  );
}

/** Elegir una de varias (ordenar, un filtro). */
export function HojaElegir<T extends string>({ abierta, titulo, opciones, valor, alElegir, alCerrar, children }: {
  children?: ReactNode; abierta: boolean; titulo: string; opciones: ReadonlyArray<{ id: T; texto: string }>; valor: T; alElegir: (id: T) => void; alCerrar: () => void;
}) {
  return (
    <Hoja abierta={abierta} titulo={titulo} alCerrar={alCerrar}>
      <div role="radiogroup" aria-label={titulo}>
        {opciones.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={o.id === valor} className="mv-accion" onClick={() => { alElegir(o.id); alCerrar(); }}>
            <span>{o.texto}</span>{o.id === valor && <Check size={20} strokeWidth={2.4} aria-hidden />}
          </button>
        ))}
      </div>
      {children}
    </Hoja>
  );
}
