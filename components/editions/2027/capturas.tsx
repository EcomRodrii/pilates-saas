// Capturas reales del producto (e2e/editions-capturas.spec.ts, con datos inventados) servidas en WebP a dos anchos.

export function CapturaApp({ nombre, alt, prioridad = false, alto = 1688, dato }: {
  nombre: string; alt: string; prioridad?: boolean;
  /** Alto a 780 px de ancho: 1688 en las pantallas del móvil; el del correo es el suyo. */
  alto?: number;
  /** Para elegirla desde el CSS cuando hay varias en el mismo marco (las disciplinas de la primera escena). */
  dato?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- WebP ya optimizado a dos anchos, sin el optimizador de Vercel
    <img
      src={`/editions/2027/capturas/${nombre}-780.webp`}
      srcSet={`/editions/2027/capturas/${nombre}-390.webp 390w, /editions/2027/capturas/${nombre}-780.webp 780w`}
      sizes="320px" width={780} height={alto} alt={alt} loading={prioridad ? 'eager' : 'lazy'} decoding="async" data-captura={dato}
    />
  );
}

export function CapturaPanel({ nombre, alt }: { nombre: string; alt: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- WebP ya optimizado a dos anchos
    <img
      src={`/editions/2027/capturas/${nombre}-1920.webp`}
      srcSet={`/editions/2027/capturas/${nombre}-1200.webp 1200w, /editions/2027/capturas/${nombre}-1920.webp 1920w`}
      sizes="(max-width: 960px) 92vw, 60vw" width={1920} height={1200} alt={alt} loading="lazy" decoding="async"
    />
  );
}
