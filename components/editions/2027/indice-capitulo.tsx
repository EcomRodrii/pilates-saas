'use client';

import { useEffect, useRef, useState } from 'react';

/** El índice lateral de un capítulo: fijo mientras se lee, subraya la novedad que está en pantalla. */
export function IndiceCapitulo({ nombre, novedades }: { nombre: string; novedades: { id: string; titulo: string }[] }) {
  const [activa, setActiva] = useState<string | null>(null);
  const ids = useRef(novedades.map((n) => n.id));
  useEffect(() => {
    const els = ids.current.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => Boolean(e));
    const io = new IntersectionObserver(
      (entradas) => {
        const vista = entradas.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (vista) setActiva(vista.target.id);
      },
      { rootMargin: '-30% 0px -60% 0px' },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, []);
  return (
    <nav className="fe27-indice" aria-label={`Novedades de ${nombre}`}>
      <ul>
        {novedades.map((n) => (
          <li key={n.id}>
            <a href={`#${n.id}`} aria-current={activa === n.id ? 'true' : undefined}>{n.titulo}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
