'use client';

import { useVolver } from './volver';
import type { ReactNode } from 'react';
import { Icono } from '@/components/student/ui/Icono';
import { usePathname } from 'next/navigation';
import { useCapaNueva } from '@/lib/student/use-capa-nueva';

/** Cabecera de pantalla. Literal del paquete (`components/shell/PageHeader.tsx`). */
export function PageHeader({ titulo, sub, back, accion }: { titulo: string; sub?: string; back?: boolean; accion?: ReactNode }) {
  const volver = useVolver();
  // Sin barra abajo (diseño nuevo), toda pantalla de la alumna necesita por dónde volver.
  const nueva = useCapaNueva();
  const path = usePathname();
  const conVolver = back || (nueva && !path?.includes('/equipo'));
  return (
    <div className="px a-up cabecera-titulo" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, paddingTop: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {conVolver && (
          <button type="button" onClick={volver} aria-label="Volver" className="tap tap--icono" style={{ width: 36, height: 36, border: '1px solid var(--border)', borderRadius: 999, background: 'var(--card)', color: 'var(--foreground)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {/* Un icono del set, no el carácter «←»: el carácter lo dibuja
                la fuente del sistema —cada móvil uno distinto— y no casaba con
                ningún otro icono de la app. */}
            <Icono nombre="flecha-izquierda" tamano={18} />
          </button>
        )}
        <div>
          <h1 className="t-h1">{titulo}</h1>
          {sub && <p className="t-meta" style={{ marginTop: 3 }}>{sub}</p>}
        </div>
      </div>
      {accion}
    </div>
  );
}
