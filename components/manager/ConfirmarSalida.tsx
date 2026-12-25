'use client';

import { HojaAcciones } from './hojas';

/** Cerrar sesión pide confirmación: al salir, este móvil deja de recibir avisos. */
export function ConfirmarSalida({ abierta, alCerrar, salir }: { abierta: boolean; alCerrar: () => void; salir: () => Promise<void> }) {
  return (
    <HojaAcciones
      confirmar
      abierta={abierta}
      titulo="¿Cerrar sesión?"
      sub="Tendrás que volver a entrar y este móvil dejará de recibir avisos."
      acciones={[{ texto: 'Salir', peligro: true, alElegir: () => { void salir(); } }]}
      alCerrar={alCerrar}
    />
  );
}
