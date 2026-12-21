// Las fotos de la edición: public/editions/2027/fotos/<clave>-{800,1600,2400}.webp. Todas con la Licencia de Unsplash
// (uso comercial, sin atribución obligatoria); autoría y enlace de cada una en brand/editions/2027/originales/fotos/LICENCIAS.md.

export type ClaveFoto = 'portada' | 'encuentran' | 'comunidad' | 'diadia' | 'membresias' | 'crecimiento' | 'confianza';

const ANCHOS = [800, 1600, 2400];

export function FotoEdicion({ clave, alt, sizes = '100vw', prioridad = false, className }: { clave: ClaveFoto; alt: string; sizes?: string; prioridad?: boolean; className?: string }) {
  const ruta = (a: number) => `/editions/2027/fotos/${clave}-${a}.webp`;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- ya optimizada en WebP en tres anchos; sin pasar por el optimizador
    <img
      className={className}
      src={ruta(1600)}
      srcSet={ANCHOS.map((a) => `${ruta(a)} ${a}w`).join(', ')}
      sizes={sizes}
      alt={alt}
      loading={prioridad ? 'eager' : 'lazy'}
      fetchPriority={prioridad ? 'high' : undefined}
      decoding="async"
    />
  );
}
