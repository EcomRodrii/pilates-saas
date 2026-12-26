'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { CategoriaRecursos } from '@/lib/recursos/guias';

/** Una guía para buscar en ella: su texto, y la tarjeta ya pintada por el servidor. */
export interface GuiaBuscable { slug: string; categoria: CategoriaRecursos; texto: string; tarjeta: ReactNode }

/** Sin tildes ni mayúsculas: «cancelacion» encuentra «Cancelación». */
const llano = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// El resultado de /recursos?q=… y de /recursos?categoria=…: sustituye a la portada del blog (blog.css, `.blg-resultados`).
// Sin ninguno de los dos no pinta nada, y la portada sale tal cual la envió el servidor.
export function ResultadosBlog({ guias, categorias }: { guias: GuiaBuscable[]; categorias: { key: CategoriaRecursos; label: string }[] }) {
  const params = useSearchParams();
  const q = params.get('q')?.trim() ?? '';
  const categoria = categorias.find((c) => c.key === params.get('categoria'));
  const todas = params.has('todas');
  if (!q && !categoria && !todas) return null;

  const palabras = llano(q).split(/\s+/).filter(Boolean);
  const salen = guias.filter((g) => (!categoria || g.categoria === categoria.key) && palabras.every((p) => llano(g.texto).includes(p)));

  return (
    <section className="blg-resultados blg-ancho" aria-labelledby="resultados">
      <div className="blg-cabecera">
        <h2 id="resultados" className="blg-t2" role="status">
          {q ? `${salen.length === 1 ? '1 guía' : `${salen.length} guías`} sobre «${q}»` : categoria?.label ?? 'Todas las guías'}
        </h2>
        <Link href="/recursos" className="blg-vermas">Volver al blog</Link>
      </div>
      {salen.length > 0
        ? <div className="blg-tarjetas">{salen.map((g) => <div key={g.slug}>{g.tarjeta}</div>)}</div>
        : (
          <p className="blg-sin-resultados">
            No hay ninguna guía con esas palabras. Prueba con una sola, por ejemplo «bonos» o «cancelaciones», o mira el{' '}
            <Link href="/glosario">glosario</Link> y el <Link href="/ayuda">centro de ayuda</Link>.
          </p>
        )}
    </section>
  );
}
