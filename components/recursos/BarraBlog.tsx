import Link from 'next/link';
import { Search } from 'lucide-react';
import { CATEGORIAS_RECURSOS, type CategoriaRecursos } from '@/lib/recursos/guias';

// La barra del blog, debajo de la isla: sus secciones y el buscador. El buscador es un formulario normal que lleva a
// /recursos?q=…: funciona sin JavaScript y desde cualquier guía (components/recursos/ResultadosBlog.tsx pinta el resultado).
export function BarraBlog({ actual }: { actual?: CategoriaRecursos }) {
  return (
    <nav className="blg-barra" aria-label="Secciones del blog">
      <div className="blg-ancho">
        <ul>
          <li><Link href="/recursos" className="blg-barra-casa">Blog</Link></li>
          <li><Link href="/recursos#recientes">Más reciente</Link></li>
          {CATEGORIAS_RECURSOS.map((c) => (
            <li key={c.key}><Link href={`/recursos#${c.key}`} aria-current={c.key === actual ? 'true' : undefined}>{c.label}</Link></li>
          ))}
        </ul>
        <form action="/recursos" role="search" className="blg-buscar">
          <input type="search" name="q" aria-label="Buscar en las guías" placeholder="Buscar" autoComplete="off" />
          <button type="submit" aria-label="Buscar"><Search size={18} strokeWidth={1.8} aria-hidden /></button>
        </form>
      </div>
    </nav>
  );
}
