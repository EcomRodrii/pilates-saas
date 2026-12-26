'use client';

// ─────────────────────────────────────────────────────────────────────────────
// El marco del alta, el mismo de «Crea tu estudio» a «¡Listo!» de la primera clase: cabecera, línea
// de horario con los cinco pasos, la app del estudio montándose y la hoja blanca
// con la pregunta. Los estilos, en alta.css.
//
// · La primera vez se pinta en el servidor y tiene que valer SIN JavaScript
//   (#3377): «Entrar» y WhatsApp son enlaces, y la hoja no espera a nada.
// · En el móvil la app queda detrás y «Ver en grande» baja la hoja; mientras está
//   abajo, sus campos están fuera de la pantalla y por eso va `inert`.
// ─────────────────────────────────────────────────────────────────────────────

import './alta.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import { LogoTentare } from '@/components/marca/logo-tentare';
import { enlaceWhatsApp } from '@/lib/decision/mensajes-socia';
import { SOPORTE_WHATSAPP } from '@/lib/soporte';
import { conMenosMovimiento, type Paso } from './use-paso';

export const PASOS_DEL_ALTA = ['Cuenta', 'Estudio', 'Horario', 'Clientes', 'Marca'] as const;

const ANCHO_DE_ESCRITORIO = 900;
const HOJA_MS = 620;

export type SalidaAlta =
  | { label: string; href: string }
  /** `largo`: lo mismo dicho entero, para quien no ve la pantalla. */
  | { label: string; largo?: string; onClick: () => void; disabled?: boolean };

export interface PropsMarcoAlta {
  /** Identifica la pantalla: al cambiar, la hoja vuelve arriba. */
  pantalla: string;
  paso: Paso;
  /** Los pasos de la línea. Sin decir nada, los del alta. */
  pasos?: readonly string[];
  /** Para qué son esos pasos, para quien no ve la línea. */
  etiquetaPasos?: string;
  /** Si se abre por encima de una pantalla del panel: es un diálogo con este nombre, y la página ya tiene su `<main>`. */
  dialogo?: string;
  /** En cuál de los pasos va (desde 0); el siguiente al último = terminado, la línea en verde. */
  indice: number;
  /** Cuánto lleva contestado de ese paso (0–1). */
  parte?: number;
  /** El color del estudio, en cuanto lo elige; sin él, la luz de Tentare. */
  suColor?: string | null;
  escena: ReactNode;
  /** La app de al lado es la de verdad y se puede tocar, no un dibujo. */
  escenaViva?: boolean;
  salida?: SalidaAlta;
  mensajeWhatsApp: string;
  /** El final, justo antes de las felicidades: la app con su color. En el móvil la hoja «baja» para verla entera; en escritorio ya está al lado. */
  desvela?: '' | 'baja' | 'luce';
  fiesta?: ReactNode;
  screen: string;
  children: ReactNode;
}

export function MarcoAlta({
  pantalla, paso, pasos = PASOS_DEL_ALTA, etiquetaPasos = 'Pasos para crear tu estudio', dialogo, indice, parte = 0, suColor = null,
  escena, escenaViva = false, salida, mensajeWhatsApp, desvela = '', fiesta, screen, children,
}: PropsMarcoAlta) {
  const raiz = useRef<HTMLDivElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const hoja = useRef<HTMLDivElement>(null);
  const dentro = useRef<HTMLDivElement>(null);
  // Guarda EN QUÉ pantalla se pidió ver la app en grande: al pasar a otra, deja de valer solo.
  const [grandeEn, setGrandeEn] = useState<string | null>(null);
  const grande = desvela === 'baja' || grandeEn === pantalla;

  // La hoja cambia de alto sin saltos. En el móvil se desliza entera (solo
  // `transform`); en escritorio, que es una tarjeta centrada, se anima el alto.
  useEffect(() => {
    const [r, c, h, d] = [raiz.current, caja.current, hoja.current, dentro.current];
    if (!r || !c || !h || !d || typeof ResizeObserver === 'undefined') return;
    let antes = d.offsetHeight;
    let arriba = c.offsetTop;
    let anim: Animation | undefined;
    let saltos: Animation[] = [];
    const medida = () => `${window.innerWidth}x${window.innerHeight}`;
    let ventana = medida();
    const mira = new ResizeObserver(() => {
      const ancho = r.offsetWidth >= ANCHO_DE_ESCRITORIO;
      // En escritorio no hay nada que bajar: la app ya se ve entera al lado.
      if (ancho) setGrandeEn(null);
      const ahora = d.offsetHeight;
      if (!ahora) return;
      const cambia = Math.abs(ahora - antes) >= 2;
      const desde = anim?.playState === 'running' ? h.offsetHeight : antes;
      const salto = arriba - c.offsetTop;
      antes = ahora;
      arriba = c.offsetTop;
      // Girar el iPad o cambiar la ventana no es cambiar de pantalla: la hoja va a su sitio, sin volar.
      if (ventana !== medida()) {
        ventana = medida();
        anim?.cancel();
        for (const s of saltos) s.cancel();
        saltos = [];
        return;
      }
      if (!cambia) return;
      if (conMenosMovimiento() || typeof h.animate !== 'function') return;
      const easing = getComputedStyle(r).getPropertyValue('--al-firme').trim() || 'cubic-bezier(.2,.8,0,1)';
      try {
        if (ancho) {
          anim?.cancel();
          anim = h.animate([{ height: `${desde}px` }, { height: `${ahora}px` }], { duration: HOJA_MS, easing });
        } else if (Math.abs(salto) > 1) {
          saltos = saltos.filter(s => s.playState === 'running');
          saltos.push(c.animate([{ transform: `translateY(${salto}px)` }, { transform: 'translateY(0)' }], { duration: HOJA_MS, easing, composite: 'add' }));
        }
      } catch { /* un navegador sin `linear()` o sin `composite`: la hoja cambia de alto sin animar */ }
    });
    mira.observe(d);
    // También la raíz: al cambiar la ventana, la hoja se mueve aunque mida lo mismo.
    mira.observe(r);
    return () => mira.disconnect();
  }, []);

  const terminado = indice >= pasos.length;
  const avance = `${Math.max(1.5, (Math.min(indice, pasos.length) + (terminado ? 0 : parte)) / pasos.length * 100).toFixed(1)}%`;
  const par = paso.vuelta % 2 ? 'a' : 'b';
  const Hoja = dialogo ? 'div' : 'main';

  return (
    <div
      ref={raiz}
      className={`al${grande ? ' al-es-grande' : ''}${desvela ? ' al-desvela' : ''}`}
      style={{ '--al-dir': paso.dir } as CSSProperties}
      data-screen={screen}
      data-onboarding-nuevo=""
      {...(dialogo ? { role: 'dialog', 'aria-modal': true, 'aria-label': dialogo } : null)}
    >
      <div className="al-marco">
        <div className="al-luz al-luz-tentare" style={{ opacity: suColor ? 0 : 0.36 }} aria-hidden />
        <div className="al-luz al-luz-estudio" style={{ opacity: suColor ? 0.8 : 0, backgroundColor: suColor ?? undefined }} aria-hidden />

        <header className="al-cab">
          <LogoTentare formato="horizontal" tinta="blanco" className="al-logo" />
          <a
            className="al-vidrio" target="_blank" rel="noopener noreferrer"
            href={enlaceWhatsApp(SOPORTE_WHATSAPP, mensajeWhatsApp) ?? undefined}
            aria-label="¿Dudas? Escríbenos por WhatsApp, te responde una persona"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 21l1.7-4.9A8.5 8.5 0 1 1 8 19.4L3 21z" /></svg>
            ¿Dudas?<span className="al-solo-g">Te responde una persona</span>
          </a>
          {salida && ('href' in salida
            ? <Link className="al-vidrio" href={salida.href}>{salida.label}</Link>
            : <button type="button" className="al-vidrio" onClick={salida.onClick} disabled={salida.disabled} aria-label={salida.largo}>{salida.label}</button>)}
        </header>

        <nav className="al-linea" aria-label={etiquetaPasos}>
          <div className={`al-via${terminado ? ' al-toda' : ''}`} aria-hidden>
            <i className="al-hecho" style={{ width: avance }} />
            <i className="al-ahora" style={{ left: avance }}>
              <i className="al-pulso" style={paso.vuelta ? { animation: `al-onda-${par} 900ms var(--al-suave) both` } : undefined} />
            </i>
          </div>
          <ol className="al-nombres">
            {pasos.map((nombre, i) => (
              <li key={nombre} data-estado={i < indice ? 'hecho' : i === indice ? 'ahora' : undefined} aria-current={i === indice ? 'step' : undefined}>
                {nombre}{i < indice && <span className="sr-only"> (hecho)</span>}
              </li>
            ))}
          </ol>
        </nav>

        <div className="al-cuerpo">
          <div className={`al-escena${escenaViva ? ' al-viva' : ''}`} aria-hidden={!escenaViva}>{escena}</div>
          <div className="al-caja" ref={caja}>
            <button type="button" className="al-vidrio al-engrande" onClick={() => setGrandeEn(grande ? null : pantalla)}>
              {grande ? 'Volver' : 'Ver en grande'}
            </button>
            {fiesta}
            {/* Mientras la pantalla se va ya no se contesta por ella, tampoco con Intro (el navegador lo
                convierte en un clic del botón). El ratón, además, espera a que asiente la que llega (`data-quieta`). */}
            <Hoja
              className="al-hoja" ref={hoja} inert={grande} data-quieta={paso.fase === 'sale' || paso.asentando || undefined}
              onClickCapture={e => { if (paso.fase === 'sale') { e.preventDefault(); e.stopPropagation(); } }}
            >
              <div className="al-dentro" ref={dentro}>{children}</div>
            </Hoja>
          </div>
        </div>
      </div>
    </div>
  );
}
