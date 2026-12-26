import Link from 'next/link';
import { TarjetaGuia } from '@/components/recursos/TarjetaGuia';
import type { TarjetaBlog } from '@/lib/recursos/tarjetas';

// «Sigue leyendo» al final de una guía: una fila de tarjetas con su foto. La elección es de
// lib/recursos/articulos/relacionados.ts (determinista). Sin colores por categoría (#2458, 1-oct-2026).
export function ArticulosRelacionados({ guias, deProducto }: {
  guias: TarjetaBlog[];
  /** Páginas de producto que la guía también enlaza (precios, soluciones…). */
  deProducto: { href: string; etiqueta: string }[];
}) {
  return (
    <section aria-labelledby="sigue-leyendo" className="blg-banda">
      <div className="blg-ancho">
        <div className="blg-cabecera">
          <h2 id="sigue-leyendo" className="blg-t2">Sigue leyendo</h2>
          <Link href="/recursos" className="blg-vermas">Ver todo el blog</Link>
        </div>
        <div className="blg-tarjetas">
          {guias.map((g) => <TarjetaGuia key={g.slug} guia={g} />)}
        </div>
        {deProducto.length > 0 && (
          <p className="art-rel-mas">
            En Tentare:{' '}
            {deProducto.map((p, i) => <span key={p.href}>{i > 0 && ' · '}<Link href={p.href}>{p.etiqueta}</Link></span>)}
          </p>
        )}
      </div>
    </section>
  );
}
