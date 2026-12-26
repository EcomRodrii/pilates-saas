import { anchosImagen, imagenCanonica, srcSetImagen, type FotoResuelta } from '@/lib/recursos/imagenes';

// Una foto del blog (lib/recursos/imagenes.ts): AVIF con WebP de respaldo, en varios anchos y con sus medidas para que la
// página no salte al cargar. Los textos salen del registro.
//
// `decorativa` la deja con `alt=""`: solo cuando la foto no cuenta nada que no esté ya escrito al lado.
export function FotoBlog({ foto, sizes, prioritaria = false, decorativa = false, className }: {
  foto: FotoResuelta;
  sizes: string;
  /** La portada de la guía: es lo primero que se ve, así que se pide cuanto antes. */
  prioritaria?: boolean;
  decorativa?: boolean;
  className?: string;
}) {
  const { ruta, ancho, alto } = imagenCanonica(foto);
  return (
    <picture className={className ? `blg-foto ${className}` : 'blg-foto'}>
      {anchosImagen(foto, 'avif').length > 0 && <source type="image/avif" srcSet={srcSetImagen(foto, 'avif')} sizes={sizes} />}
      { }
      <img
        src={ruta}
        srcSet={srcSetImagen(foto, 'webp')}
        sizes={sizes}
        width={ancho}
        height={alto}
        alt={decorativa ? '' : foto.alt}
        title={decorativa ? undefined : foto.titulo}
        loading={prioritaria ? 'eager' : 'lazy'}
        fetchPriority={prioritaria ? 'high' : undefined}
        decoding="async"
        style={foto.foco ? { objectPosition: foto.foco } : undefined}
      />
    </picture>
  );
}
