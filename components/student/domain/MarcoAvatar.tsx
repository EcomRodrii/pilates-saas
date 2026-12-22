import type { ReactNode } from 'react';
import { MarcoCordon } from '@/components/student/domain/Reto';
import { MARCOS } from '@/lib/student/nivel';
import { MARCO_CORDON } from '@/lib/student/reto';

/**
 * El dibujo de un marco de nivel (`public/marcos/<id>.webp`, el hueco de la cara es 1/1,3 del lienzo). La API manda el
 * `valor` (un color), así que se busca por él; el panel sigue pintando ese color como aro.
 */
export function imagenDeMarco(marco?: string | null): string | null {
  const id = MARCOS.find((m) => m.valor === marco)?.id;
  return id ? `/marcos/${id}.webp` : null;
}

/**
 * La cara con el marco que lleve puesto. UNA sola forma de pintarlo: los de nivel son dibujos, el del reto es un cordón, y
 * en la tarjeta de identidad y en la lista de amigas salían como un aro liso porque cada sitio pintaba su propio borde.
 */
export function MarcoAvatar({ marco, lado, reservaHueco = false, children }: {
  /** El `valor` del marco (`marcoDe`), o nada. */
  marco?: string | null;
  /** Lado del avatar que va dentro. */
  lado: number;
  /** Ocupa lo mismo con marco que sin él (la tarjeta no salta al ponérselo y las filas quedan alineadas). */
  reservaHueco?: boolean;
  children: ReactNode;
}) {
  const imagen = imagenDeMarco(marco);
  const cordon = marco === MARCO_CORDON;
  if (!imagen && !cordon && !reservaHueco) return children;
  const caja = Math.round(lado * 1.3);
  return (
    <span data-testid={cordon ? 'marco-cordon' : undefined} style={{ position: 'relative', width: caja, height: caja, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {cordon && <span style={{ position: 'absolute', inset: 0 }}><MarcoCordon tamano={caja} /></span>}
      <span style={{ display: 'flex' }}>{children}</span>
      {imagen && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imagen} alt="" width={caja} height={caja} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      )}
    </span>
  );
}
