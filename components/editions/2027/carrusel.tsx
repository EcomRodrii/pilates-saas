'use client';

import { Children, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';

// El carrusel de tarjetas de un capítulo: se pasa con el dedo (scroll-snap nativo), los puntos dicen dónde estás y
// llevan a cada tarjeta, y el (+) de una tarjeta la abre entera. Sin JS es una fila que se desplaza igual.
export function Carrusel({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  const fila = useRef<HTMLDivElement>(null);
  const [actual, setActual] = useState(0);
  const total = Children.count(children);

  useEffect(() => {
    const el = fila.current;
    if (!el) return;
    let raf = 0;
    const medir = () => {
      raf = 0;
      const tarjetas = Array.from(el.children) as HTMLElement[];
      const izquierda = el.getBoundingClientRect().left;
      let mejor = 0;
      let distancia = Infinity;
      tarjetas.forEach((t, i) => {
        const d = Math.abs(t.getBoundingClientRect().left - izquierda - parseFloat(getComputedStyle(el).paddingLeft));
        if (d < distancia) { distancia = d; mejor = i; }
      });
      setActual(mejor);
    };
    const pedir = () => { if (!raf) raf = requestAnimationFrame(medir); };
    el.addEventListener('scroll', pedir, { passive: true });
    return () => { el.removeEventListener('scroll', pedir); cancelAnimationFrame(raf); };
  }, []);

  const abrir = (ev: MouseEvent<HTMLDivElement>) => {
    const boton = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-mas]');
    if (!boton) return;
    const tarjeta = boton.closest('article');
    const abierta = boton.getAttribute('aria-expanded') !== 'true';
    boton.setAttribute('aria-expanded', String(abierta));
    tarjeta?.toggleAttribute('data-abierta', abierta);
  };

  const ir = (i: number) => {
    const t = fila.current?.children[i] as HTMLElement | undefined;
    t?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });
  };

  return (
    <div className="fe27-carrusel">
      <div ref={fila} className="fe27-carrusel-fila" role="group" aria-label={etiqueta} onClick={abrir}>
        {children}
      </div>
      {total > 1 && (
        <div className="fe27-carrusel-puntos">
          {Array.from({ length: total }, (_, i) => (
            <button key={i} type="button" aria-label={`Tarjeta ${i + 1} de ${total}`} aria-current={i === actual ? 'true' : undefined} onClick={() => ir(i)} />
          ))}
        </div>
      )}
    </div>
  );
}
