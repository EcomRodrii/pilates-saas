// El botón de la bienvenida y sus iconos. Aparte de `piezas.tsx` porque el código del correo (components/auth/otp-verificacion.tsx)
// también lo usa y va en el login y en Network, que no necesitan ni el marco ni sus estilos.

import type { ComponentProps } from 'react';

export type EstadoBoton = 'quieto' | 'gira' | 'listo';

export const TRAZOS = {
  volver: <path d="M17 10H3.5M8 5.2 3.200 10 8 14.800" />,
  mas: <path d="M10 4.500v11M4.500 10h11" />,
  ok: <path d="M5.200 10.400l3.200 3.200 6.400-6.800" />,
  cerrar: <path d="M4.700 4.700l10.600 10.600M15.300 4.700 4.700 15.300" />,
  subir: <><path d="M10 13V3.700M6.200 7.200 10 3.500l3.800 3.700" /><path d="M3 12.500v2A2.500 2.500 0 0 0 5.500 17h9a2.500 2.500 0 0 0 2.500-2.500v-2" /></>,
  chat: <path d="M10 3.200c4.200 0 7.300 2.700 7.300 6.300s-3.100 6.300-7.300 6.300c-.9 0-1.700-.1-2.500-.3L4 17l.6-3.300A5.900 5.900 0 0 1 2.700 9.500c0-3.600 3.100-6.300 7.300-6.300z" />,
  libro: <path d="M10 5.300C8.600 4 6.300 3.500 3 3.600v11.600c3.300-.1 5.600.4 7 1.700 1.400-1.300 3.700-1.800 7-1.700V3.600c-3.300-.1-5.600.4-7 1.700zM10 5.300v11.600" />,
  ojo: <><path d="M10 4.600c4.200 0 6.900 3.300 7.700 4.700.3.400.3 1 0 1.400-.8 1.400-3.500 4.700-7.700 4.700S3.100 12.100 2.300 10.700a1.400 1.400 0 0 1 0-1.400C3.100 7.900 5.800 4.600 10 4.600z" /><circle cx="10" cy="10" r="2.300" /></>,
  tachado: <path d="M4 16.500 16 3.500" />,
} as const;

export function Icono({ de, t = 20, g = 1.7 }: { de: keyof typeof TRAZOS; t?: number; g?: number }) {
  return (
    <svg width={t} height={t} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={g} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {TRAZOS[de]}
    </svg>
  );
}

/**
 * El botón de la pantalla. Mientras espera no se puede volver a pulsar; al terminar enseña un visto bueno. Esperando va con
 * `aria-disabled`, no con `disabled`: el navegador le quitaría el foco, y si falla quien usa teclado volvería al principio.
 */
export function Boton({ estado = 'quieto', children, disabled, onClick, ...resto }: { estado?: EstadoBoton } & ComponentProps<'button'>) {
  return (
    <button type="button" {...resto} className="bz-btn" data-estado={estado} disabled={disabled} aria-disabled={estado !== 'quieto' || undefined}
      onClick={(e) => { if (estado !== 'quieto') { e.preventDefault(); return; } onClick?.(e); }} aria-busy={estado === 'gira' || undefined}>
      <span className="bz-btn-texto">{children}</span>
      <span className="bz-btn-rueda" aria-hidden="true"><i className="bz-rueda" /></span>
      <span className="bz-btn-tic" aria-hidden="true"><Icono de="ok" t={22} g={2} /></span>
    </button>
  );
}
