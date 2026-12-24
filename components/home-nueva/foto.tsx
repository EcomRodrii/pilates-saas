// Una foto o captura de ./fotos.ts, en AVIF y WebP. Con `ancho`/`alto` la caja reserva su sitio antes de que llegue el fichero (sin saltos).
import { FOTOS, rutaFoto, type DatosFoto, type NombreFoto } from './fotos';

export type { NombreFoto };

const MAX_ANCHO_MOVIL = 600;

/**
 * `alt` solo hace falta si la página cuenta la imagen con otras palabras que las de ./fotos.ts.
 * `oculta`: va en una pestaña cerrada. El navegador no pide una imagen perezosa que no se pinta y al abrirla saldría en blanco: se pide ya, la última.
 */
export function Foto({ nombre, alt, sizes, prioridad, oculta, className }: { nombre: NombreFoto; alt?: string; sizes: string; prioridad?: boolean; oculta?: boolean; className?: string }) {
  const f: DatosFoto = FOTOS[nombre];
  const { movil } = f;
  const srcset = (archivo: string, anchos: readonly number[], ext: 'avif' | 'webp') => anchos.map(w => `${rutaFoto(archivo, w, ext)} ${w}w`).join(', ');
  const medio = `(max-width: ${MAX_ANCHO_MOVIL}px)`;
  return (
    <picture>
      {movil && <source media={medio} type="image/avif" srcSet={srcset(movil.archivo, movil.anchos, 'avif')} sizes={movil.sizes ?? '100vw'} />}
      {movil && <source media={medio} type="image/webp" srcSet={srcset(movil.archivo, movil.anchos, 'webp')} sizes={movil.sizes ?? '100vw'} />}
      <source type="image/avif" srcSet={srcset(f.archivo, f.anchos, 'avif')} sizes={sizes} />
      <source type="image/webp" srcSet={srcset(f.archivo, f.anchos, 'webp')} sizes={sizes} />
      <img
        src={rutaFoto(f.archivo, f.anchos[f.anchos.length - 1], 'webp')}
        alt={alt ?? f.alt}
        title={f.titulo}
        width={f.ancho}
        height={f.alto}
        className={className}
        loading={prioridad || oculta ? 'eager' : 'lazy'}
        fetchPriority={prioridad ? 'high' : oculta ? 'low' : undefined}
        decoding="async"
      />
    </picture>
  );
}
