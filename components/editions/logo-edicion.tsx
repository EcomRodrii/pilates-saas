// El logo de una edición: el símbolo de Tentare, siempre con la misma forma, pintado con el material de esa edición (como
// Shopify con su bolsa). Es arte con volumen dibujado en Affinity, por eso es imagen y no <LogoTentare>. Sale de
// scripts/iconos-editions.mjs, igual que el favicon de cada página. Decorativo: el nombre va siempre escrito al lado.
export function LogoEdicion({ src, alto, className }: { src: string; alto?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- WebP de 20 kB ya escalada; no gana nada con el optimizador
    <img src={src} alt="" width={480} height={322} decoding="async" className={className} style={alto === undefined ? undefined : { height: alto, width: 'auto' }} />
  );
}
