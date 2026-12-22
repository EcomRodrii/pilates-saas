'use client';

import { useEffect, useState } from 'react';

// El índice de los lanzamientos de un capítulo, fijo a la izquierda como en Shopify Editions: subraya el que tienes
// delante y lleva a cada uno. Solo en escritorio (en el móvil lo esconde el CSS).
export function IndiceLanzamientos({ items, etiqueta }: { items: { id: string; nombre: string }[]; etiqueta: string }) {
  const [actual, setActual] = useState(items[0]?.id);

  useEffect(() => {
    const vistos = new Map<string, number>();
    const io = new IntersectionObserver((entradas) => {
      for (const e of entradas) vistos.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : Infinity);
      // El primero que asoma en la franja central de la pantalla.
      const [primero] = [...vistos].filter(([, top]) => top !== Infinity).sort((a, b) => a[1] - b[1]);
      if (primero) setActual(primero[0]);
    }, { rootMargin: '-30% 0px -55% 0px' });
    for (const { id } of items) { const el = document.getElementById(id); if (el) io.observe(el); }
    return () => io.disconnect();
  }, [items]);

  return (
    <nav className="fe27-indice" aria-label={etiqueta}>
      <ul>
        {items.map((it) => (
          <li key={it.id}><a href={`#${it.id}`} aria-current={it.id === actual ? 'true' : undefined}>{it.nombre}</a></li>
        ))}
      </ul>
    </nav>
  );
}
