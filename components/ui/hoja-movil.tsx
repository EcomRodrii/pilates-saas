'use client';

// Una hoja que sube desde abajo, como las de la app de Shopify: ✕, el título en medio y, si hace falta, un botón al pie.
// Solo la usan las pantallas con la forma nueva del teléfono (`usePanelMovil`); su aspecto, `app/estilos/panel-movil.css`.

import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { DashboardDrawer } from './dashboard-drawer';

export function HojaMovil({ abierta, titulo, alCerrar, pie, children }: {
  abierta: boolean; titulo: string; alCerrar: () => void; pie?: ReactNode; children: ReactNode;
}) {
  return (
    <DashboardDrawer
      open={abierta}
      onClose={alCerrar}
      label={titulo}
      desdeAbajo
      backdropClassName="fixed inset-0 z-50 flex items-end justify-center bg-black/35"
      sheetClassName="pm-hoja relative flex max-h-[88dvh] w-full max-w-[40rem] flex-col rounded-t-[2rem] bg-card text-foreground shadow-2xl"
    >
      <div className="pm-hoja-cabecera">
        <button type="button" className="pm-redondo" aria-label="Cerrar" onClick={alCerrar}><X size={20} aria-hidden /></button>
        <h2>{titulo}</h2>
      </div>
      <div className="pm-hoja-cuerpo">{children}</div>
      <div className="pm-hoja-pie">{pie}</div>
    </DashboardDrawer>
  );
}
