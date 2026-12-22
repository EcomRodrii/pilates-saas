'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';
import { dibujoMarca, encuadre, type FormatoMarca, type ProductoMarca, type TintaMarca } from './dibujo.ts';

// El logotipo de Tentare, en línea y no como <img>: así el CSS alcanza cada
// pieza (modo oscuro y las animaciones de marca). El dibujo vive en dibujo.ts.
//
// 'use client' es por useId(): cada instancia necesita sus propios ids de
// degradado. Con ids fijos, dos logos en la misma página (la barra móvil y la
// de escritorio conviven en el DOM, ocultas con lg:hidden) se pisarían.

export type { FormatoMarca, ProductoMarca, TintaMarca };
export type AnimacionMarca = 'construccion' | 'cargando' | 'barrido';

export function LogoTentare({
  formato = 'horizontal',
  tinta = 'color',
  producto,
  animacion,
  alto,
  titulo = 'Tentare',
  decorativo = false,
  className,
}: {
  formato?: FormatoMarca;
  tinta?: TintaMarca;
  producto?: ProductoMarca;
  /** `barrido` se dispara al pasar el ratón, las otras dos al montar. */
  animacion?: AnimacionMarca;
  /** Altura en px del dibujo. El ancho sale del viewBox, así que no hay salto
   *  de maquetación. Si prefieres dimensionar por CSS, omítelo y usa className. */
  alto?: number;
  /** Se anuncia como imagen con este nombre. Varía por rol: «Tentare Core». */
  titulo?: string;
  /** Cuando el enlace que lo envuelve ya tiene nombre accesible, para no
   *  anunciar la marca dos veces. */
  decorativo?: boolean;
  className?: string;
}) {
  const uid = `marca${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const conNombre = formato === 'isotipo' ? undefined : producto;

  return (
    <svg
      viewBox={encuadre(formato, conNombre).join(' ')}
      className={cn('t-logo', tinta === 'auto' && 'marca-auto', animacion && `t-${animacion}`, className)}
      style={alto === undefined ? undefined : { height: alto, width: 'auto' }}
      role={decorativo ? undefined : 'img'}
      aria-label={decorativo ? undefined : titulo}
      aria-hidden={decorativo || undefined}
      // El contenido es nuestro (constantes del repo), sin nada del usuario.
      dangerouslySetInnerHTML={{
        __html: dibujoMarca({ formato, tinta, producto: conNombre, uid, barrido: animacion === 'barrido' }),
      }}
    />
  );
}
