import type { ReactNode } from 'react';
import { MarcoCordon } from '@/components/student/domain/Reto';
import { MARCO_CORDON } from '@/lib/student/reto';

/**
 * La cara con el marco que lleve puesto. UNA sola forma de pintarlo: el del reto es un cordón dibujado, y en la tarjeta de
 * identidad y en la lista de amigas salía como un aro liso porque cada sitio pintaba su propio borde.
 */
export function MarcoAvatar({ marco, lado, grosor, separacion = 0, reservaHueco = false, children }: {
  /** El `valor` del marco (`marcoDe`), o nada. */
  marco?: string | null;
  /** Lado del avatar que va dentro. */
  lado: number;
  grosor: number;
  separacion?: number;
  /** Ocupa lo mismo con marco que sin él (la tarjeta no salta al ponérselo). */
  reservaHueco?: boolean;
  children: ReactNode;
}) {
  if (marco === MARCO_CORDON) {
    const caja = Math.round(lado * 1.3);
    return (
      <span data-testid="marco-cordon" style={{ position: 'relative', width: caja, height: caja, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ position: 'absolute', inset: 0 }}><MarcoCordon tamano={caja} /></span>
        <span style={{ display: 'flex' }}>{children}</span>
      </span>
    );
  }
  if (!marco && !reservaHueco) return children;
  return (
    <span style={{ display: 'flex', flex: 'none', borderRadius: 999, padding: separacion, border: `${grosor}px solid ${marco ?? 'transparent'}` }}>
      {children}
    </span>
  );
}
