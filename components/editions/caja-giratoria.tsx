'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Caja as DatosCaja } from '@/lib/editions/2027/cajas';
import { GIRO_MAX, GIRO_REPOSO } from '@/lib/editions/caja-geometria';
import { Caja } from './caja';

// La caja de un lanzamiento gira sobre su eje vertical mientras pasa por la pantalla, como los objetos de Shopify
// Editions: entra por abajo girada hacia un lado y sale por arriba girada hacia el otro. Solo escucha el scroll
// mientras se ve, y con «reducir movimiento» se queda quieta en su ángulo de reposo.
export function CajaGiratoria({ caja, className, style }: { caja: DatosCaja; className?: string; style?: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [giro, setGiro] = useState(GIRO_REPOSO);

  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let marco = 0;
    const medir = () => {
      marco = 0;
      const r = el.getBoundingClientRect();
      // -1 arriba del todo, 0 en el centro, 1 abajo del todo.
      const t = Math.max(-1, Math.min(1, ((r.top + r.height / 2) / window.innerHeight - 0.5) * 2));
      setGiro(Math.round(Math.max(-GIRO_MAX, Math.min(GIRO_MAX, 10 + t * 34))));
    };
    const pedir = () => { if (!marco) marco = requestAnimationFrame(medir); };
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { window.addEventListener('scroll', pedir, { passive: true }); pedir(); }
      else window.removeEventListener('scroll', pedir);
    });
    io.observe(el);
    return () => { io.disconnect(); window.removeEventListener('scroll', pedir); cancelAnimationFrame(marco); };
  }, []);

  return (
    <span ref={ref} className="fe-caja-gira">
      <Caja caja={caja} giro={giro} className={className} style={style} />
    </span>
  );
}
