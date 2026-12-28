'use client';

// Las pantallas del panel que se abren desde Manager, por grupos. En «Más» con el aspecto del menú; en Configuración, el de
// sus filas.

import { ChevronRight } from 'lucide-react';
import Link from './enlace';
import { Seccion } from './piezas';
import { EMPUJE } from './recorrido';
import type { GrupoPanel } from '@/lib/gestion/menu-panel';

export function FilasDelPanel({ grupos }: { grupos: GrupoPanel[] }) {
  return grupos.map((g) => (
    <Seccion key={g.titulo} titulo={g.titulo} plana>
      {g.enlaces.map(({ href, texto }) => (
        <li key={href}>
          <Link href={href} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
            <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span></span>
            <ChevronRight aria-hidden size={18} className="gm-chevron" />
          </Link>
        </li>
      ))}
    </Seccion>
  ));
}

export function MenuDelPanel({ grupos }: { grupos: GrupoPanel[] }) {
  return grupos.map((g) => (
    <section key={g.titulo} className="gm-seccion" aria-label={g.titulo}>
      <h2 className="gm-menu-titulo">{g.titulo}</h2>
      <ul className="gm-menu-lista">
        {g.enlaces.map(({ href, texto }) => (
          <li key={href}><Link href={href} transitionTypes={EMPUJE} className="gm-menu-fila"><span className="gm-menu-texto">{texto}</span></Link></li>
        ))}
      </ul>
    </section>
  ));
}
