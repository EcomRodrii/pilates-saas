'use client';

// Lo que se repite en las pantallas del alta: el título, la flecha de atrás, el
// check verde, el confeti y el teclado de los grupos de «elige una».

import type { CSSProperties, FormEvent, KeyboardEvent, ReactNode } from 'react';
import type { Paso } from './use-paso';

/** Una pantalla: entra y sale con el paso, e Intro es seguir. */
export function Pantalla({ paso, onSeguir, children }: { paso: Paso; onSeguir: () => void; children: ReactNode }) {
  const enviar = (e: FormEvent) => { e.preventDefault(); onSeguir(); };
  return <form className={`al-paso${paso.fase ? ` al-${paso.fase}` : ''}`} noValidate onSubmit={enviar}>{children}</form>;
}

/** El título recibe el foco al llegar a la pantalla (use-paso.ts): quien usa lector de pantalla oye dónde está. */
export function Titulo({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <h1 className="al-tit" tabIndex={-1} data-titulo="">{children}</h1>
      {sub && <p className="al-sub">{sub}</p>}
    </div>
  );
}

export function IconoOk({ lado = 9 }: { lado?: number }) {
  return (
    <span className="al-ok" aria-hidden>
      <svg width={lado} height={lado} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M2 6.5l2.8 2.7L10 3.5" /></svg>
    </span>
  );
}

export function CheckVerde() {
  return (
    <svg className="al-bola" width="60" height="60" viewBox="0 0 60 60" aria-hidden>
      <circle className="al-aro" cx="30" cy="30" r="29" /><circle className="al-aro" cx="30" cy="30" r="29" />
      <circle cx="30" cy="30" r="30" fill="#aafb6a" />
      <path className="al-check" d="M18 31l8.5 8.5L43 22" fill="none" stroke="#214b03" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const TINTAS = ['#aafb6a', '#4C9CB0', '#B4537E', '#f2b84b'] as const;

/** Repartido a mano, sin azar: sube en abanico desde el check y cae, una vez. */
export function Confeti({ color }: { color: string }) {
  const tintas = [color, ...TINTAS];
  return (
    <div className="al-fiesta" aria-hidden>
      {Array.from({ length: 30 }, (_, j) => {
        const angulo = -(18 + (j * 55) % 144) * Math.PI / 180;
        const lejos = 120 + (j * 61) % 130;
        const tipo = j % 3;
        return (
          <i
            key={j}
            style={{
              '--al-x': `${Math.round(Math.cos(angulo) * lejos * 1.35)}px`, '--al-y': `${Math.round(Math.sin(angulo) * lejos)}px`,
              '--al-g': `${((j * 97) % 720) - 360}deg`, '--al-w': tipo === 1 ? '7px' : '8px', '--al-h': ['14px', '7px', '10px'][tipo],
              '--al-b': tipo === 1 ? '50%' : '2px', '--al-c': tintas[j % 5], '--al-t': `${380 + (j * 13) % 140}ms`,
            } as CSSProperties}
          />
        );
      })}
    </div>
  );
}

export function Atras({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="al-btn al-claro al-redondo" aria-label="Atrás" onClick={onClick} disabled={disabled}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
    </button>
  );
}

/** El botón de seguir, con su rueda mientras guarda (`mientras`: qué está haciendo). */
export function Seguir({ children, guardando, mientras = 'Guardando…', className = '', ...resto }: {
  children: ReactNode; guardando?: boolean; mientras?: string; className?: string; onClick?: () => void; type?: 'submit' | 'button'; disabled?: boolean;
}) {
  return (
    <button type="button" {...resto} className={`al-btn al-negro ${className}`} disabled={resto.disabled || guardando}>
      {guardando && <span className="al-rueda" aria-hidden />}
      {guardando ? mientras : children}
    </button>
  );
}

/** El aviso de un campo: el contenedor está siempre, o un lector de pantalla no lo anuncia. */
export function Aviso({ id, error }: { id: string; error?: string | null }) {
  return <div className="al-vivo" id={id} aria-live="polite">{error && <p className="al-pista al-err al-despl">{error}</p>}</div>;
}

/** Lo que ha fallado al guardar, encima de los botones. El contenedor está siempre, para que se anuncie. */
export function ErrorAlta({ children }: { children?: string | null }) {
  return <div aria-live="assertive">{children ? <p className="al-aviso-error" data-testid="error-guardar">{children}</p> : null}</div>;
}

/** «Elige una» de dos a cuatro opciones cortas, con la pastilla que se desliza a la elegida. */
export function Segmento<T extends string | number>({ etiqueta, opciones, valor, onElegir }: {
  /** El `id` del rótulo que ya se ve encima. */
  etiqueta: string; opciones: readonly { valor: T; texto: string }[]; valor: T; onElegir: (v: T) => void;
}) {
  return (
    <div className="al-segm" role="radiogroup" aria-labelledby={etiqueta} onKeyDown={flechas} style={{ '--al-partes': opciones.length } as CSSProperties}>
      {opciones.map(o => <button key={o.valor} type="button" role="radio" aria-checked={o.valor === valor} onClick={() => onElegir(o.valor)}>{o.texto}</button>)}
      <i className="al-pastilla" style={{ translate: `${opciones.findIndex(o => o.valor === valor) * 100}% 0` }} aria-hidden />
    </div>
  );
}

/** Sí o no, con lo que significa debajo. */
export function Interruptor({ titulo, activo, onCambio, children }: { titulo: string; activo: boolean; onCambio: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={activo} className="al-int" onClick={() => onCambio(!activo)}>
      <span><b>{titulo}</b><span>{children}</span></span>
      <i aria-hidden />
    </button>
  );
}

/** Flechas dentro de un grupo de «elige una», como en cualquier grupo de opciones. */
export function flechas(e: KeyboardEvent<HTMLElement>) {
  const paso = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!paso) return;
  const todas = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
  const aqui = todas.indexOf(document.activeElement as HTMLElement);
  if (aqui < 0) return;
  e.preventDefault();
  const otra = todas[(aqui + paso + todas.length) % todas.length];
  otra.focus();
  otra.click();
}

/** Dónde se coloca la marca de elegido (`.al-sel`) en una rejilla de dos columnas. */
export function casilla(n: number): string {
  return `calc(${n % 2} * (100% + 9px)) calc(${Math.floor(n / 2)} * (100% + 9px))`;
}
