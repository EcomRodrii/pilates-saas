'use client';

import { useState } from 'react';

/**
 * Una foto que no frena la pantalla: se pide al acercarse (`lazy`), se decodifica fuera del hilo principal y entra con
 * un fundido al llegar. Si el enlace está roto queda el hueco gris del contenedor, nunca el icono de imagen rota.
 * `children` va encima (p. ej. «Recomendado»).
 */
export function FotoDiferida({ src, className, alto = false, children }: { src: string; className: string; alto?: boolean; children?: React.ReactNode }) {
  const [estado, setEstado] = useState<'cargando' | 'lista' | 'rota'>('cargando');
  return (
    <span className={className} data-foto={estado}>
      {estado !== 'rota' && (
        // eslint-disable-next-line @next/next/no-img-element -- fotos de los estudios en su almacenamiento, de cualquier tamaño
        <img
          src={src} alt="" loading={alto ? 'eager' : 'lazy'} decoding="async" fetchPriority={alto ? 'high' : 'auto'}
          // Ya en caché antes de hidratar, `onLoad` no llega: se mira al montar.
          ref={(img) => { if (img?.complete && img.naturalWidth > 0) setEstado('lista'); }}
          onLoad={() => setEstado('lista')} onError={() => setEstado('rota')}
        />
      )}
      {children}
    </span>
  );
}
