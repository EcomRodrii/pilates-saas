'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export type TocItem = { id: string; label: string };

// «En esta página»: el índice de la guía, con la sección que se está leyendo marcada, y la línea de avance de lectura de
// arriba. Los enlaces van en el HTML del servidor; esto solo los marca. En el móvil el índice se pliega.
export function IndiceArticulo({ items }: { items: TocItem[] }) {
  const [activo, setActivo] = useState(items[0]?.id);
  const [abierto, setAbierto] = useState(false);
  const avance = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const cuerpo = document.querySelector<HTMLElement>('.art-body');
    let pendiente = 0;
    const medir = () => {
      pendiente = 0;
      // La última sección cuyo titular ya ha pasado por debajo de la isla.
      let actual = items[0]?.id;
      for (const { id } of items) if ((document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= 150) actual = id;
      setActivo(actual);
      if (cuerpo && avance.current) {
        const { top, height } = cuerpo.getBoundingClientRect();
        const recorrido = Math.max(1, height - window.innerHeight);
        avance.current.style.transform = `scaleX(${Math.min(1, Math.max(0, -top / recorrido))})`;
      }
    };
    const pedir = () => { pendiente ||= requestAnimationFrame(medir); };
    pedir();
    window.addEventListener('scroll', pedir, { passive: true });
    window.addEventListener('resize', pedir);
    return () => {
      cancelAnimationFrame(pendiente);
      window.removeEventListener('scroll', pedir);
      window.removeEventListener('resize', pedir);
    };
  }, [items]);

  return (
    <nav className="blg-indice" aria-label="En esta página">
      <span className="blg-avance" aria-hidden ref={avance} />
      <p className="blg-indice-titulo">En esta página</p>
      <button type="button" className="blg-indice-abrir" aria-expanded={abierto} aria-controls="blg-indice-lista" onClick={() => setAbierto(!abierto)}>
        En esta página <ChevronDown size={20} aria-hidden />
      </button>
      <ul id="blg-indice-lista" data-abierto={abierto || undefined}>
        {items.map((t) => (
          <li key={t.id}><a href={`#${t.id}`} aria-current={t.id === activo ? 'true' : undefined} onClick={() => setAbierto(false)}>{t.label}</a></li>
        ))}
      </ul>
    </nav>
  );
}
