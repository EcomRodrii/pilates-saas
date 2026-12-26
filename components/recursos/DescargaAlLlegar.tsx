'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';

const DescargaRecurso = dynamic(() => import('./DescargaRecurso').then((m) => m.DescargaRecurso), { ssr: false });

// El formulario de descarga del pie de cada guía y del listado. Trae el captcha de un tercero, y está al final de TODAS las
// guías: se carga cuando la persona se acerca a él, para no frenar la lectura de quien no llega.
export function DescargaAlLlegar(props: { recurso: string; formato: string; llamada: string; promesa: string }) {
  const hueco = useRef<HTMLDivElement>(null);
  const [cerca, setCerca] = useState(false);

  useEffect(() => {
    if (!hueco.current) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setCerca(true); io.disconnect(); } }, { rootMargin: '500px 0px' });
    io.observe(hueco.current);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={hueco} className="blg-descarga-hueco">
      {cerca && <DescargaRecurso {...props} enBanda />}
    </div>
  );
}
