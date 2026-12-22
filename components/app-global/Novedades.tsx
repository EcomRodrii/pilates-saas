'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { FotoDiferida } from '@/components/app-global/FotoDiferida';
import { hace } from '@/lib/app-nativa/hace';
import type { Novedad } from '@/lib/descubrir/modelo';
import { horaEstudio, TZ_ESTUDIO } from '@/lib/utils';

const fecha = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: TZ_ESTUDIO });
const semana = new Intl.DateTimeFormat('es-ES', { weekday: 'short', timeZone: TZ_ESTUDIO });

// A partir de aquí el texto se corta a 4 líneas con «Ver más»; por longitud, sin medir el DOM en cada publicación.
const LARGO = 180;

function Texto({ texto }: { texto: string }) {
  const [abierto, setAbierto] = useState(false);
  const largo = texto.length > LARGO;
  return (
    <>
      <p className="gl-post__texto" data-cortado={largo && !abierto ? '' : undefined}>{texto}</p>
      {largo && !abierto && <button type="button" className="gl-post__mas" onClick={() => setAbierto(true)}>Ver más</button>}
    </>
  );
}

function Evento({ evento }: { evento: NonNullable<Novedad['evento']> }) {
  const d = new Date(evento.fecha);
  const dia = semana.format(d).replace('.', '');
  return (
    <p className="gl-post__evento">
      <CalendarDays size={18} strokeWidth={1.8} aria-hidden />
      <span>
        <b>{`${dia.charAt(0).toUpperCase()}${dia.slice(1)}, ${fecha.format(d)}`}</b>
        <small>{[horaEstudio(evento.fecha), evento.lugar].filter(Boolean).join(' · ')}</small>
      </span>
    </p>
  );
}

/** Lo que los estudios han sacado fuera. `enSuFicha`: sin repetir el nombre ni enlazar a donde ya está. */
export function Novedades({ novedades, enSuFicha = false, sinTitulo = false }: { novedades: Novedad[]; enSuFicha?: boolean; sinTitulo?: boolean }) {
  if (!novedades.length) return null;
  return (
    <>
      {!sinTitulo && <h2>Novedades</h2>}
      <div className="gl-posts">
        {novedades.map((n, i) => (
          <article key={n.id} className="gl-post" data-novedad={n.id}>
            {enSuFicha
              ? <small className="gl-post__cuando">{hace(n.fecha)}</small>
              : (
                <Link href={`/app/buscar/${encodeURIComponent(n.slug)}`} className="gl-post__quien">
                  <AvatarEstudio icono={n.icono} nombre={n.estudio} color={n.color} lado={40} radio={20} />
                  <span><b>{n.estudio}</b><small>{hace(n.fecha)}</small></span>
                </Link>
              )}
            {n.imagen && <FotoDiferida src={n.imagen} className="gl-post__foto" alto={i === 0} />}
            {n.evento && <Evento evento={n.evento} />}
            <Texto texto={n.texto} />
          </article>
        ))}
      </div>
    </>
  );
}
