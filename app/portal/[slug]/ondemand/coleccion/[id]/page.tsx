'use client';

import { use, useCallback } from 'react';
import Link from 'next/link';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { getOnDemand, miniaturaDe, minutosLegibles } from '@/lib/student/ondemand';
import { TarjetaVideo } from '@/components/student/ondemand/Tarjetas';
import { Icono } from '@/components/student/ui/Icono';
import { EmptyState, ErrorState, ListSkeleton, OfflineState } from '@/components/student/ui/States';

// Una colección (cuadrícula) o un programa (lista de clases en orden, con por dónde va). Solo sale si el servidor se la
// reparte: una colección que no le toca contesta como una que no existe.
export default function ColeccionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const cargar = useCallback(async () => {
    const r = await getOnDemand(estudio.slug);
    return r.activo ? (r.colecciones.find((c) => c.id === id) ?? null) : null;
  }, [estudio.slug, id]);
  const { data: c, estado, reintentar } = useAsync(cargar, (d) => d === null);

  return (
    <StudentShell>
      <PageHeader titulo={c?.titulo ?? 'On Demand'} back />
      <div className="px od-pagina">
        {estado === 'loading' && <ListSkeleton n={3} h={90} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && <OfflineState cuerpo="Necesitas conexión para ver las clases." />}
        {estado === 'empty' && <EmptyState ilustracion="busqueda" titulo="No hemos encontrado esto" cuerpo="Puede que ya no esté disponible para ti." href={href('/ondemand')} accion="Volver a On Demand" />}
        {estado === 'ready' && c && (
          <>
            {c.descripcion && <p className="od-descripcion">{c.descripcion}</p>}
            {c.tipo === 'PROGRAMA' ? (
              <ol className="od-lista">
                {c.videos.map((v, i) => (
                  <li key={v.id}>
                    <Link href={href(`/ondemand/video/${v.id}?c=${encodeURIComponent(c.id)}`)} className="od-leccion tap">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={miniaturaDe(v.youtubeId)} alt="" loading="lazy" decoding="async" width={120} height={68} />
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <span className="od-leccion__n">Clase {i + 1}</span>
                        <span className="od-leccion__titulo">{v.titulo}</span>
                        <span className="od-leccion__meta">{minutosLegibles(v.duracionMinutos)}</span>
                      </span>
                      {v.visto && <Icono nombre="hecho" tamano={20} />}
                    </Link>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="od-cuadricula">
                {c.videos.map((v) => <TarjetaVideo key={v.id} v={v} coleccionId={c.id} />)}
              </div>
            )}
          </>
        )}
      </div>
    </StudentShell>
  );
}
