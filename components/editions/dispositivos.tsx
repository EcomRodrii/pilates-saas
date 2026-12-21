import type { ReactNode, CSSProperties } from 'react';

function IconosEstado() {
  return (
    <span aria-hidden="true">
      <svg viewBox="0 0 18 12"><path fill="currentColor" d="M1 8h3v4H1zM5.5 6h3v6h-3zM10 3.5h3V12h-3zM14.5 1h3v11h-3z" /></svg>
      <svg viewBox="0 0 26 12"><rect x="0.5" y="0.5" width="22" height="11" rx="3.2" fill="none" stroke="currentColor" opacity=".4" /><rect x="2" y="2" width="17" height="8" rx="2" fill="currentColor" /><path d="M24 4v4a2 2 0 000-4z" fill="currentColor" opacity=".4" /></svg>
    </span>
  );
}

/** Un iPhone dibujado en CSS (sin imágenes): marco, isla y barra de estado. Dentro, una captura o una demo viva. */
export function Iphone({ children, ancho = 300, hora = '9:41', estadoClaro = false, className, style, etiqueta }: {
  children: ReactNode; ancho?: number; hora?: string; estadoClaro?: boolean; className?: string; style?: CSSProperties; etiqueta?: string;
}) {
  return (
    <div
      className={`fe-iphone${className ? ` ${className}` : ''}`}
      style={{ '--w': `${ancho}px`, ...style } as CSSProperties}
      role={etiqueta ? 'img' : undefined}
      aria-label={etiqueta}
    >
      <div className="fe-iphone-pantalla" style={estadoClaro ? ({ '--fe-estado': '#fff' } as CSSProperties) : undefined}>
        <div className="fe-iphone-isla" aria-hidden="true" />
        <div className="fe-iphone-estado" aria-hidden="true"><span>{hora}</span><IconosEstado /></div>
        {children}
      </div>
    </div>
  );
}

/** Un portátil para las pantallas del panel. */
export function Portatil({ children, etiqueta }: { children: ReactNode; etiqueta?: string }) {
  return (
    <div className="fe-portatil" role={etiqueta ? 'img' : undefined} aria-label={etiqueta}>
      <div className="fe-portatil-tapa"><div className="fe-portatil-pantalla">{children}</div></div>
      <div className="fe-portatil-base" aria-hidden="true" />
    </div>
  );
}
