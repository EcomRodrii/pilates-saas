'use client';

import { use, useCallback, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { getOnDemand, guardarProgreso, miniaturaDe, minutosLegibles, type ColeccionApp, type VideoApp } from '@/lib/student/ondemand';
import { Reproductor } from '@/components/student/ondemand/Reproductor';
import { Button } from '@/components/student/ui/Button';
import { Icono } from '@/components/student/ui/Icono';
import { EmptyState, ErrorState, ListSkeleton, OfflineState } from '@/components/student/ui/States';

// Un vídeo: se ve dentro de la app, se guarda por dónde vas y puedes marcarlo como visto o guardarlo. Ver no gasta nada
// del plan. «A continuación» son los demás de su colección.
export default function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const pedida = useSearchParams().get('c');
  const cargar = useCallback(async () => {
    const r = await getOnDemand(estudio.slug);
    if (!r.activo) return null;
    const c = r.colecciones.find((x) => x.id === pedida && x.videos.some((v) => v.id === id)) ?? r.colecciones.find((x) => x.videos.some((v) => v.id === id));
    const v = c?.videos.find((x) => x.id === id);
    return c && v ? { c, v } : null;
  }, [estudio.slug, id, pedida]);
  const { data, estado, reintentar } = useAsync(cargar, (d) => d === null);

  return (
    <StudentShell>
      <PageHeader titulo={data?.v.titulo ?? 'On Demand'} back />
      <div className="px od-pagina">
        {estado === 'loading' && <ListSkeleton n={2} h={200} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && <OfflineState cuerpo="Necesitas conexión para ver el vídeo." />}
        {estado === 'empty' && <EmptyState ilustracion="busqueda" titulo="No hemos encontrado este vídeo" cuerpo="Puede que ya no esté disponible para ti." href={href('/ondemand')} accion="Volver a On Demand" />}
        {estado === 'ready' && data && <Ficha slug={estudio.slug} c={data.c} v={data.v} />}
      </div>
    </StudentShell>
  );
}

function Ficha({ slug, c, v }: { slug: string; c: ColeccionApp; v: VideoApp }) {
  const href = usePortalHref();
  const [visto, setVisto] = useState(v.visto);
  const [favorito, setFavorito] = useState(v.favorito);
  const [fallo, setFallo] = useState<string | null>(null);
  const ultimo = useRef(v.segundos);

  const progreso = useCallback((segundos: number) => {
    if (segundos === ultimo.current) return;
    ultimo.current = segundos;
    void guardarProgreso(slug, v.id, { segundos });
  }, [slug, v.id]);

  // Esto sí se confirma con el servidor antes de cambiar el botón: si no se guarda, no se dice que sí.
  const cambiar = async (cambio: { visto?: boolean; favorito?: boolean }) => {
    setFallo(null);
    const ok = await guardarProgreso(slug, v.id, cambio);
    if (!ok) { setFallo('No se ha podido guardar. Prueba otra vez.'); return; }
    if (cambio.visto !== undefined) setVisto(cambio.visto);
    if (cambio.favorito !== undefined) setFavorito(cambio.favorito);
  };

  const siguientes = c.videos.filter((x) => x.id !== v.id);
  return (
    <>
      <Reproductor youtubeId={v.youtubeId} titulo={v.titulo} desde={v.visto ? 0 : v.segundos} onProgreso={progreso} onFin={() => void cambiar({ visto: true })} />
      <h2 className="od-video__titulo">{v.titulo}</h2>
      <p className="od-video__meta">{[minutosLegibles(v.duracionMinutos), v.nivel, v.material].filter(Boolean).join(' · ')}</p>
      <div className="od-acciones">
        <Button variant="secondary" size="sm" aria-pressed={favorito} onClick={() => void cambiar({ favorito: !favorito })}>
          <Icono nombre="favorito" tamano={18} />{favorito ? 'Guardado' : 'Guardar'}
        </Button>
        <Button variant="secondary" size="sm" aria-pressed={visto} onClick={() => void cambiar({ visto: !visto })}>
          <Icono nombre="hecho" tamano={18} />{visto ? 'Vista' : 'Marcar como vista'}
        </Button>
      </div>
      {fallo && <p role="alert" className="od-error">{fallo}</p>}
      {v.descripcion && <p className="od-descripcion">{v.descripcion}</p>}
      {siguientes.length > 0 && (
        <section className="od-fila">
          <div className="od-fila__cab"><h2>A continuación</h2></div>
          <ul className="od-lista">
            {siguientes.slice(0, 12).map((x) => (
              <li key={x.id}>
                <Link href={href(`/ondemand/video/${x.id}?c=${encodeURIComponent(c.id)}`)} className="od-leccion tap" replace>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={miniaturaDe(x.youtubeId)} alt="" loading="lazy" decoding="async" width={120} height={68} />
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span className="od-leccion__titulo">{x.titulo}</span>
                    <span className="od-leccion__meta">{minutosLegibles(x.duracionMinutos)}</span>
                  </span>
                  {x.visto && <Icono nombre="hecho" tamano={20} />}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
