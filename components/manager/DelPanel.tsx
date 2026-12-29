'use client';

// Las pantallas del panel que se abren desde Manager, por grupos. En «Más» con el aspecto del menú; en Configuración, el de
// sus filas.

import { ChevronRight } from 'lucide-react';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { useManager } from './contexto';
import Link from './enlace';
import { Seccion } from './piezas';
import { EMPUJE } from './recorrido';
import { puedeAbrir } from '@/lib/gestion/destino-aviso';
import type { GrupoPanel } from '@/lib/gestion/menu-panel';

/**
 * Lo que la pantalla corta no tiene, en la del panel, pedido a propósito: con `?completo=1` el teléfono no la cambia por la
 * de Manager (`pantallaEnMovil`). Solo al equipo y solo si su rol la puede abrir.
 */
export function TodasLasOpciones({ ruta, texto }: { ruta: string; texto: string }) {
  const { sesion } = useManager();
  const enApp = useAppManager();
  const href = `${ruta}?completo=1`;
  if (!sesion.capacidades.equipo || !puedeAbrir(href, sesion, enApp)) return null;
  return (
    <Seccion etiqueta={texto} plana>
      <li>
        <Link href={href} transitionTypes={EMPUJE} className="gm-fila gm-fila-boton">
          <span className="gm-fila-centro"><span className="gm-fila-titulo">{texto}</span></span>
          <ChevronRight aria-hidden size={18} className="gm-chevron" />
        </Link>
      </li>
    </Seccion>
  );
}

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
