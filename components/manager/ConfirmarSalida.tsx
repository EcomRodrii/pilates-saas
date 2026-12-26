'use client';

import { HojaAcciones } from './hojas';

/**
 * Cerrar sesión pide confirmación: al salir, este móvil deja de recibir avisos. Con `sinPin` se pide desde «Salir del
 * kiosco», y un «Salir» a secas se entiende como salir de él: se dice qué se pierde, y «atrás» vuelve al PIN.
 */
export function ConfirmarSalida({ abierta, sinPin, alCerrar, salir }: { abierta: boolean; sinPin?: boolean; alCerrar: () => void; salir: () => Promise<void> }) {
  return (
    <HojaAcciones
      confirmar
      abierta={abierta}
      titulo="¿Cerrar sesión?"
      sub={sinPin
        ? 'Sin el PIN, el kiosco solo se quita saliendo de tu cuenta: tendrás que volver a entrar.'
        : 'Tendrás que volver a entrar y este móvil dejará de recibir avisos.'}
      textoCerrar={sinPin ? 'Volver al PIN' : undefined}
      acciones={[{ texto: sinPin ? 'Salir de mi cuenta' : 'Salir', peligro: true, alElegir: () => { void salir(); } }]}
      alCerrar={alCerrar}
    />
  );
}
