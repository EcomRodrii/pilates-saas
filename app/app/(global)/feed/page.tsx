'use client';

import Link from 'next/link';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { Marco } from '@/components/app-global/Marco';
import { Novedades } from '@/components/app-global/Novedades';
import { useCuentaGlobal } from '@/components/app-global/useCuentaGlobal';

/** Lo que publican sus estudios y los que sigue. */
export default function FeedGlobal() {
  const { cuenta, reintentar } = useCuentaGlobal();
  const estado = cuenta === null ? 'cargando' : cuenta === 'error' ? 'error' : 'listo';
  return (
    <Marco titulo="Feed" activa="feed" estado={estado} reintentar={reintentar}>
      {cuenta && cuenta !== 'error' && cuenta.estudios.length > 0 && (
        <div className="gl-logos gl-logos--feed">
          {cuenta.estudios.map((e) => (
            <Link key={e.slug} href={`/portal/${encodeURIComponent(e.slug)}`} data-estudio={e.slug}>
              <AvatarEstudio icono={e.icono} nombre={e.nombre} color={e.color} lado={64} radio={32} />
              <span>{e.nombre}</span>
            </Link>
          ))}
        </div>
      )}
      {cuenta && cuenta !== 'error' && <h2>Publicaciones</h2>}
      {cuenta && cuenta !== 'error' && (cuenta.novedades.length > 0
        ? <Novedades novedades={cuenta.novedades} sinTitulo />
        : (
          <div className="gl-vacio">
            <p><b>Aún no hay publicaciones</b></p>
            <p className="gl-suave">Aquí verás las novedades de tus estudios y de los que sigas.</p>
            <Link href="/app/buscar" className="gl-boton">Buscar estudios</Link>
          </div>
        ))}
    </Marco>
  );
}
