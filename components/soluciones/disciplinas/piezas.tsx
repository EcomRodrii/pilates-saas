import Link from 'next/link';
import { Check } from 'lucide-react';
import { Boton } from '@/components/web/hub/Hub';
import { estadoDemo } from '@/lib/demo/interruptor';
import { CTA_ALTA, GRATIS_CON_LIMITES } from '@/lib/landing/founding-gratis';
import { DISCIPLINAS, rutaDisciplina, type Disciplina } from './fotos';
import './disciplinas.css';

// Lo que comparten las tres páginas por disciplina (/soluciones/programa-de-gestion-para-estudio-de-pilates, /estudio-de-yoga y
// /estudio-de-barre). Solo lo mínimo: desde el 25-dic-2026 cada una tiene su propia maqueta, ordenada por lo que hace distinta a esa
// disciplina —Pilates, la sala de reformers; yoga, la semana de clases; barre, las plazas de la barra—, para que no se lean como la
// misma página con otra palabra.

export function MigasDisciplina({ aqui }: { aqui: string }) {
  return (
    <nav aria-label="Migas de pan" className="hx-miga">
      <Link href="/">Inicio</Link>
      <span aria-hidden>/</span>
      <Link href="/soluciones">Soluciones</Link>
      <span aria-hidden>/</span>
      <span className="hx-miga-aqui">{aqui}</span>
    </nav>
  );
}

/** Los dos botones de la portada. La demo personalizada, si está abierta a todos; si no, el contacto de la home. */
export function AccionesDisciplina() {
  return (
    <div className="hx-acciones hx-acciones--izq">
      <Boton href="/crear-estudio">{CTA_ALTA}</Boton>
      <Link href={estadoDemo(process.env.DEMO_PERSONALIZADA).boton ? '/demo' : '/#contacto'} className="hx-boton-linea">Pedir una demo</Link>
    </div>
  );
}

export function CondicionesDisciplina() {
  return (
    <ul className="ft-lista">
      {['Sin tarjeta', 'Sin permanencia', GRATIS_CON_LIMITES].map((t) => <li key={t}><Check size={17} strokeWidth={2.2} aria-hidden />{t}</li>)}
    </ul>
  );
}

/** La foto de la portada, sobre blanco. Es la imagen principal de la página: se pide la primera, salvo que vaya más abajo (`perezosa`). */
export function FotoDisciplina({ disciplina, sizes, perezosa = false }: { disciplina: Disciplina; sizes: string; perezosa?: boolean }) {
  const f = DISCIPLINAS[disciplina];
  const srcset = (ext: 'avif' | 'webp') => f.anchos.map((w) => `${rutaDisciplina(disciplina, w, ext)} ${w}w`).join(', ');
  return (
    <picture>
      <source type="image/avif" srcSet={srcset('avif')} sizes={sizes} />
      <img src={rutaDisciplina(disciplina, f.ancho, 'webp')} srcSet={srcset('webp')} sizes={sizes} alt={f.alt} title={f.titulo} width={f.ancho} height={f.alto}
        loading={perezosa ? 'lazy' : 'eager'} fetchPriority={perezosa ? undefined : 'high'} decoding="async" />
    </picture>
  );
}

/**
 * Lo que hace Tentare, en frases sueltas que se pueden citar y comprobar: cada una nombra a Tentare y enlaza la página que lo explica.
 * Las leen bien quien va con prisa y los buscadores con IA. ⚠️ Solo hechos del producto: ni comparaciones ni superlativos.
 */
export function EnClaro({ titulo, frases }: { titulo: string; frases: { texto: string; href: string; enlace: string }[] }) {
  return (
    <section className="sol-zona di-claro" aria-labelledby="di-claro-t">
      <h2 id="di-claro-t" className="sol-h2">{titulo}</h2>
      <ul>
        {frases.map((f) => <li key={f.texto}><p>{f.texto}</p><Link href={f.href}>{f.enlace}</Link></li>)}
      </ul>
    </section>
  );
}
