// Pin de mapa con estrella para el permiso de ubicación. Icono «Map Location Star Pin» del set Plump Duo de
// Streamline (licencia gratuita: pide atribución a Streamline), con los colores de Tentare (`--accent`).
export function PinEstrella({ lado = 72 }: { lado?: number }) {
  const borde = { stroke: 'var(--accent, #5b4de0)', strokeWidth: 2, strokeLinejoin: 'round' as const };
  const pin = 'M86.6024 42.61c0 24.8212 -22.9826 41.5786 -33.481 47.9384 -3.1782 1.9254 -7.0646 1.9254 -10.2426 0C32.3802 84.1886 9.3976 67.4312 9.3976 42.61 9.3976 21.2904 26.6806 4.0076 48 4.0076s38.6024 17.2828 38.6024 38.6024Z';
  const estrella = 'M44.3918 23.152c1.5162 -2.9232 5.6978 -2.9232 7.214 0l4.379 8.4426 9.3732 1.8456c3.0946 0.6094 4.3454 4.3584 2.2366 6.7036l-6.6742 7.4228 1.219 9.8772c0.397 3.2168 -2.9474 5.5808 -5.8474 4.1332l-8.2932 -4.1392 -8.293 4.1392c-2.9 1.4476 -6.2444 -0.9164 -5.8474 -4.1332l1.2188 -9.8772 -6.6742 -7.4228c-2.1086 -2.3452 -0.858 -6.0942 2.2366 -6.7036l9.3732 -1.8456 4.379 -8.4426Z';
  return (
    <svg width={lado} height={lado} viewBox="0 0 96 96" fill="none" aria-hidden>
      <path d={pin} fill="color-mix(in srgb, var(--accent, #5b4de0) 28%, #fff)" {...borde} />
      <path d={estrella} fill="#fff" {...borde} strokeLinecap="round" />
    </svg>
  );
}
