'use client';

// La cabecera de una sección o de una herramienta de Configuración en el teléfono (diseño aprobado): volver, el nombre y el «?»
// del tutorial. Lleva el `h2` y la `ref` de las de siempre: al abrir una fila, el foco va al título.

import type { RefObject } from 'react';
import { ChevronLeft } from 'lucide-react';
import { BotonTutorial } from '@/components/tutorial/boton-tutorial';
import '@/components/movil/movil.css';

export function CabeceraDentro({ titulo, volverA, atras, idTitulo, tituloRef, ruta, frase, ...resto }: {
  titulo: string; volverA: string; atras: () => void; idTitulo: string; tituloRef: RefObject<HTMLHeadingElement | null>; ruta: string;
  /** Qué hay en la sección, para quien la oye. */
  frase?: string; 'data-cabecera-seccion'?: ''; 'data-cabecera-herramienta'?: '';
}) {
  return (
    <>
      <div className="mv-cabecera" data-dentro="" {...resto}>
        <button type="button" className="mv-redondo mv-vidrio" aria-label={`Volver a ${volverA}`} onClick={atras}><ChevronLeft size={24} aria-hidden /></button>
        <h2 id={idTitulo} ref={tituloRef} tabIndex={-1}>{titulo}</h2>
        <BotonTutorial ruta={ruta} />
      </div>
      {frase && <p className="sr-only">{frase}</p>}
    </>
  );
}
