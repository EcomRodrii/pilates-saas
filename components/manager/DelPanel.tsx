'use client';

// Las pantallas del panel que se abren desde Manager, por grupos. En «Más» con el aspecto del menú; en Configuración, el de
// sus filas.

import { ChevronRight } from 'lucide-react';
import Link from './enlace';
import { Seccion } from './piezas';
import { EMPUJE } from './recorrido';
import type { GrupoPanel } from '@/lib/gestion/menu-panel';

export function FilasDelPanel({ grupos }: { grupos: GrupoPanel[] }) {
  return grupos.map((g) => {
    const filas = (
      <Seccion titulo={g.titulo} plana>
        {g.enlaces.map(({ href, texto }) => (
          <li key={href}>
            <Link href={href} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
              <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span></span>
              <ChevronRight aria-hidden size={18} className="gm-chevron" />
            </Link>
          </li>
        ))}
      </Seccion>
    );
    // La lista completa repite lo de arriba: queda plegada, sin quitar nada.
    return g.titulo === 'Toda la configuración' ? (
      <details key={g.titulo} className="gm-plegado">
        <summary className="gm-fila gm-fila-boton"><span className="gm-fila-centro"><span className="gm-fila-titulo">{g.titulo}</span></span><ChevronRight aria-hidden size={18} className="gm-chevron" /></summary>
        {filas}
      </details>
    ) : <div key={g.titulo}>{filas}</div>;
  });
}

/** En «Más», cada grupo plegado: un destino por área y sus pantallas al tocarlo, no decenas de filas seguidas. */
export function MenuDelPanel({ grupos }: { grupos: GrupoPanel[] }) {
  return (
    <div className="gm-seccion">
      {grupos.map((g) => (
        <details key={g.titulo} className="gm-menu-grupo">
          <summary className="gm-menu-fila"><span className="gm-menu-texto">{g.titulo}</span><ChevronRight aria-hidden size={18} /></summary>
          <ul className="gm-menu-lista">
            {g.enlaces.map(({ href, texto }) => (
              <li key={href}><Link href={href} transitionTypes={EMPUJE} className="gm-menu-fila"><span className="gm-menu-texto">{texto}</span></Link></li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
