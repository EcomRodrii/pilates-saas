'use client';

import { use, useCallback } from 'react';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { getOnDemand } from '@/lib/student/ondemand';
import { Reproductor } from '@/components/student/ondemand/Reproductor';
import { EmptyState, ErrorState, ListSkeleton, OfflineState } from '@/components/student/ui/States';

// Una clase en directo por YouTube Live, dentro de la app. El enlace solo llega con plaza confirmada y dentro de la
// ventana de entrada (lo decide el servidor): fuera de ella, esta pantalla dice que todavía no se puede entrar.
export default function DirectoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const cargar = useCallback(async () => {
    const r = await getOnDemand(estudio.slug);
    const d = r.activo ? r.directos.find((x) => x.sesionId === id) : undefined;
    return d && d.entrada?.proveedor === 'youtube' && d.entrada.youtubeId ? { titulo: d.titulo, youtubeId: d.entrada.youtubeId } : null;
  }, [estudio.slug, id]);
  const { data, estado, reintentar } = useAsync(cargar, (d) => d === null);

  return (
    <StudentShell>
      <PageHeader titulo={data?.titulo ?? 'Clase en directo'} back />
      <div className="px od-pagina">
        {estado === 'loading' && <ListSkeleton n={1} h={220} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && <OfflineState cuerpo="Necesitas conexión para entrar a la clase." />}
        {estado === 'empty' && <EmptyState ilustracion="calendario" titulo="Todavía no puedes entrar" cuerpo="Se abre unos minutos antes de empezar, y solo si tienes plaza reservada." href={href('/ondemand')} accion="Volver a On Demand" />}
        {estado === 'ready' && data && <Reproductor youtubeId={data.youtubeId} titulo={data.titulo} directo />}
      </div>
    </StudentShell>
  );
}
