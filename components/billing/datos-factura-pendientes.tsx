'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { DatosFacturaNuevos } from '@/lib/billing/datos-facturacion-cliente';

/**
 * Lo que falta para emitir la factura, pedido en la propia pantalla de pago (la
 * de reactivación funciona con el panel cerrado: no puede mandar a Configuración).
 */
export function DatosFacturaPendientes({ inicial, mensaje, onEnviar, onCerrar }: {
  inicial: { razonSocial: string; nif: string };
  mensaje: string;
  onEnviar: (datos: DatosFacturaNuevos) => void;
  onCerrar: () => void;
}) {
  const [razonSocial, setRazonSocial] = useState(inicial.razonSocial);
  const [nif, setNif] = useState(inicial.nif);
  const [noResidente, setNoResidente] = useState(false);
  return (
    // En diálogo: se pide desde la hoja de planes, desde abajo de la página y desde otro diálogo, y siempre debe verse.
    <Dialog open onOpenChange={v => { if (!v) onCerrar(); }}>
    <DialogContent className="sm:max-w-md">
    <DialogTitle>Datos para tu factura</DialogTitle>
    <DialogDescription>{mensaje} El nombre y el NIF español se guardan en tus datos fiscales, que también usan las facturas a tus alumnas.</DialogDescription>
    <form className="grid gap-3 text-left" onSubmit={e => { e.preventDefault(); onEnviar({ razonSocial, nif, noResidente }); }}>
      <label className="grid gap-1 text-xs font-semibold">
        Nombre fiscal o razón social
        <Input value={razonSocial} maxLength={120} required autoComplete="organization" onChange={e => setRazonSocial(e.target.value)} />
      </label>
      <label className="grid gap-1 text-xs font-semibold">
        NIF / CIF o identificación fiscal
        <Input value={nif} maxLength={30} required autoCapitalize="characters" onChange={e => setNif(e.target.value)} />
      </label>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" className="mt-0.5" checked={noResidente} onChange={e => setNoResidente(e.target.checked)} />
        Mi negocio está fuera de España
      </label>
      <Button type="submit">Guardar y continuar al pago</Button>
    </form>
    </DialogContent>
    </Dialog>
  );
}
