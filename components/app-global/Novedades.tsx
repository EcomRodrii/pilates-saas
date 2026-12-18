import Link from 'next/link';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { fondo } from '@/components/app-global/foto';
import type { Novedad } from '@/lib/descubrir/modelo';
import { horaEstudio, TZ_ESTUDIO } from '@/lib/utils';

const fechaLarga = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ_ESTUDIO });
const fecha = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: TZ_ESTUDIO });

/** Lo que los estudios han sacado fuera. `enSuFicha`: sin repetir el nombre ni enlazar a donde ya está. */
export function Novedades({ novedades, enSuFicha = false, sinTitulo = false }: { novedades: Novedad[]; enSuFicha?: boolean; sinTitulo?: boolean }) {
  if (!novedades.length) return null;
  return (
    <>
      {!sinTitulo && <h2>Novedades</h2>}
      {novedades.map((n) => (
        <article key={n.id} className="gl-novedad" data-novedad={n.id}>
          {!enSuFicha && (
            <Link href={`/app/buscar/${encodeURIComponent(n.slug)}`} className="gl-novedad-quien">
              <AvatarEstudio icono={n.icono} nombre={n.estudio} color={n.color} lado={34} radio={17} />
              <span><b>{n.estudio}</b>{!sinTitulo && <small>{fecha.format(new Date(n.fecha))}</small>}</span>
            </Link>
          )}
          {n.imagen && <span className="gl-portada" style={fondo(n.imagen)} />}
          {n.evento && (
            <b className="gl-novedad-evento">
              {[`${fecha.format(new Date(n.evento.fecha))}, ${horaEstudio(n.evento.fecha)}`, n.evento.lugar].filter(Boolean).join(' · ')}
            </b>
          )}
          {sinTitulo && !enSuFicha && <small className="gl-novedad-fecha">{fechaLarga.format(new Date(n.fecha))}</small>}
          <p>{n.texto}</p>
          {enSuFicha && <small>{fecha.format(new Date(n.fecha))}</small>}
        </article>
      ))}
    </>
  );
}
