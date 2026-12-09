import { APP_STORE_URL } from '@/lib/landing/app-store';

/** El distintivo oficial de Apple, en español y sin retocar (sus normas no permiten redibujarlo). Mide al menos 40 px de alto. */
export function BadgeAppStore({ alto = 48 }: { alto?: number }) {
  return (
    <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', lineHeight: 0 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- SVG oficial de Apple, sin transformaciones */}
      <img src="/apple/app-store-es.svg" alt="Descargar Tentare en el App Store" width={Math.round(alto * 2.9916)} height={alto} loading="lazy" decoding="async" />
    </a>
  );
}
