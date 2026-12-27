'use client';

// Las piezas de la bienvenida del alta: el marco (logo, volver, omitir, ayuda), el título, la tarjeta, el botón con su espera
// y su visto bueno, y los campos. El dibujo está en `bienvenida.css`.

import { useRef, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { SOPORTE_WHATSAPP } from '@/lib/soporte';
import { Icono, TRAZOS } from './boton';
import './bienvenida.css';

export { Boton, Icono, type EstadoBoton } from './boton';

export type PantallaBienvenida = 'registro' | 'codigo' | 'estudio' | 'plan' | 'ayuda';

export function IconoOjo({ tachado }: { tachado: boolean }) {
  return (
    <svg width={22} height={22} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {TRAZOS.ojo}{tachado && TRAZOS.tachado}
    </svg>
  );
}

export function IconoApple() {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M16.37 12.64c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.71-3.19-1.73-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.1 8.78.73 1.06 1.6 2.25 2.74 2.21 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.7.71 2.87.69 1.19-.02 1.94-1.08 2.66-2.14.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.32-.89-2.29-3.54ZM14.2 6.17c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.65-1.05 1.69-.92 2.68.97.07 1.96-.49 2.56-1.23Z" />
    </svg>
  );
}

/** El orden en que entra una pieza (`--i` en el CSS). */
export const orden = (i: number) => ({ '--i': i }) as CSSProperties;

/** El titular, línea a línea. Recibe el foco al cambiar de pantalla si no hay nada que escribir. */
export function Titulo({ lineas }: { lineas: readonly string[] }) {
  return (
    <h1 className="bz-titulo" data-titulo="" tabIndex={-1}>
      {/* El espacio entre líneas es para quien lo escucha o lo copia: cada una va en su renglón. */}
      {lineas.map((l, i) => <span key={l} className="bz-linea" style={orden(i)}><span>{l}{i < lineas.length - 1 ? ' ' : ''}</span></span>)}
    </h1>
  );
}

/** Campo con la etiqueta dentro, que sube al escribir. */
export function Campo({ etiqueta, mal, boton, ...input }: { etiqueta: string; mal?: boolean; boton?: ReactNode } & ComponentProps<'input'>) {
  return (
    <div style={{ position: 'relative' }}>
      <label className="bz-campo" data-mal={mal || undefined} data-boton={boton ? '' : undefined}>
        <input placeholder=" " aria-invalid={mal || undefined} {...input} />
        <span>{etiqueta}</span>
      </label>
      {boton}
    </div>
  );
}

/** El pie con la ayuda, y su hoja: WhatsApp y el centro de ayuda. `<dialog>` del navegador: foco, Escape y lectores resueltos. */
function Ayuda({ mensaje, pie }: { mensaje: string; pie?: ReactNode }) {
  const hoja = useRef<HTMLDialogElement>(null);
  const abrir = () => hoja.current?.showModal();
  const cerrar = () => hoja.current?.close();
  const whatsapp = enlaceWhatsApp(SOPORTE_WHATSAPP, mensaje);
  return (
    <>
      {pie
        ? <footer className="bz-pie"><button type="button" onClick={abrir} style={{ minHeight: 32, color: '#fff' }}>¿Necesitas ayuda?</button><div style={{ marginTop: 8 }}>{pie}</div></footer>
        : <footer className="bz-duda">¿Alguna duda?<button type="button" onClick={abrir}><Icono de="chat" t={18} />Escríbenos</button></footer>}
      <dialog ref={hoja} className="bz-hoja" aria-labelledby="bz-hoja-titulo" onClick={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
        <div className="bz-hoja-cabeza">
          <div><h2 id="bz-hoja-titulo">¿Te echamos una mano?</h2><p>Lo que hayas escrito se queda aquí.</p></div>
          <button type="button" className="bz-hoja-cerrar" onClick={cerrar} aria-label="Cerrar"><Icono de="cerrar" /></button>
        </div>
        <div className="bz-grupo">
          {whatsapp && (
            <a className="bz-fila bz-opcion" href={whatsapp} target="_blank" rel="noopener noreferrer" onClick={cerrar}>
              <Icono de="chat" t={22} /><span><b>Escríbenos por WhatsApp</b><small>Te responde una persona del equipo.</small></span>
            </a>
          )}
          <a className="bz-fila bz-opcion" href="/ayuda" target="_blank" rel="noopener noreferrer" onClick={cerrar}>
            <Icono de="libro" t={22} /><span><b>Centro de ayuda</b><small>Guías cortas, paso a paso.</small></span>
          </a>
        </div>
      </dialog>
    </>
  );
}

export function Marco({ pantalla, quieta, onVolver, onOmitir, ocupado, mensajeAyuda, pie, children }: {
  pantalla: PantallaBienvenida;
  /** La que pinta el servidor: sin animación de entrada. */
  quieta?: boolean;
  onVolver?: () => void;
  onOmitir?: () => void;
  ocupado?: boolean;
  mensajeAyuda: string;
  /** Solo el registro: la línea legal, bajo «¿Necesitas ayuda?». */
  pie?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="bz" data-pantalla={pantalla} data-quieta={quieta ? '' : undefined}>
      <div className="bz-luz" aria-hidden="true" />
      <header className="bz-barra">
        {onVolver && <button type="button" className="bz-volver" onClick={onVolver} disabled={ocupado} aria-label="Volver"><Icono de="volver" g={2} /></button>}
        <span className="bz-logo"><LogoTentare alto={26} tinta="blanco" /></span>
        {onOmitir && <button type="button" className="bz-omitir" onClick={onOmitir} disabled={ocupado}>Omitir</button>}
      </header>
      <main className="bz-cuerpo">{children}</main>
      <Ayuda mensaje={mensajeAyuda} pie={pie} />
    </div>
  );
}
