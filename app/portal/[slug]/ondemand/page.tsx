'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { getOnDemand, type CatalogoApp, type ColeccionApp, type DirectoApp } from '@/lib/student/ondemand';
import { guardadosDe, siguienteDePrograma } from '@/lib/ondemand/atajos';
import { TarjetaVideo } from '@/components/student/ondemand/Tarjetas';
import { Icono } from '@/components/student/ui/Icono';
import { EmptyState, ErrorState, ListSkeleton, OfflineState } from '@/components/student/ui/States';

// «On Demand»: los vídeos y las clases en directo del estudio, dentro de la app. El servidor ya reparte solo lo que le
// toca a esta alumna según su plan; aquí no se filtra nada y no hay tienda ni botones para desbloquear (decisión del
// fundador, 9-dic-2026: la app de iPhone solo enseña lo que ya tiene derecho a ver).
type Pestana = 'videos' | 'programas' | 'directos';

const PESTANAS: Array<{ id: Pestana; label: string }> = [{ id: 'videos', label: 'Vídeos' }, { id: 'programas', label: 'Programas' }, { id: 'directos', label: 'Directos' }];

function hora(iso: string): string {
  return new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date(iso));
}

function FilaDirecto({ d }: { d: DirectoApp }) {
  const href = usePortalHref();
  const e = d.entrada;
  return (
    <li className="od-directo">
      <div style={{ minWidth: 0 }}>
        <p className="od-directo__titulo">{d.titulo}</p>
        <p className="od-directo__meta">{hora(d.inicio)}{d.estado === 'abierto' ? ' · Ya puedes entrar' : ''}</p>
        {!d.reservada && <p className="od-directo__meta">Reserva tu plaza en Clases para entrar.</p>}
      </div>
      {e && e.proveedor === 'youtube' && <Link href={href(`/ondemand/directo/${d.sesionId}`)} className="btn btn--primary btn--sm">Entrar a la clase</Link>}
      {e && e.proveedor !== 'youtube' && <a href={e.url} target="_blank" rel="noopener noreferrer" className="btn btn--primary btn--sm">Entrar a la clase</a>}
    </li>
  );
}

function FilaColeccion({ c }: { c: ColeccionApp }) {
  const href = usePortalHref();
  return (
    <section className="od-fila">
      <div className="od-fila__cab">
        <h2>{c.titulo}</h2>
        <Link href={href(`/ondemand/coleccion/${c.id}`)} className="tap">Ver todo</Link>
      </div>
      <div className="od-fila__scroll">
        {c.videos.map((v) => <TarjetaVideo key={v.id} v={v} coleccionId={c.id} ancho={176} />)}
      </div>
    </section>
  );
}

export default function OnDemandPage() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const [pestana, setPestana] = useState<Pestana>('videos');
  const cargar = useCallback(() => getOnDemand(estudio.slug), [estudio.slug]);
  const { data, estado, reintentar, refrescar } = useAsync(cargar, (d) => !d.activo);

  // Los directos se abren con el reloj: al estar en esa pestaña se vuelve a leer cada minuto.
  useEffect(() => {
    if (pestana !== 'directos') return;
    const t = setInterval(() => void refrescar(), 60_000);
    return () => clearInterval(t);
  }, [pestana, refrescar]);

  const cat: CatalogoApp | null = data && data.activo ? data : null;
  const colecciones = (cat?.colecciones ?? []).filter((c) => c.tipo === 'COLECCION');
  const programas = (cat?.colecciones ?? []).filter((c) => c.tipo === 'PROGRAMA');
  const guardados = guardadosDe(cat?.colecciones ?? []);

  return (
    <StudentShell>
      <PageHeader titulo="On Demand" sub="Move Anywhere" back />
      <div className="px od-pagina">
        {estado === 'loading' && <ListSkeleton n={3} h={140} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && <OfflineState cuerpo="Necesitas conexión para ver las clases." />}
        {estado === 'empty' && <EmptyState ilustracion="postura" titulo="Un espacio para tu ritual" cuerpo="Aquí encontrarás los vídeos y clases en directo que tu estudio publique para ti." />}
        {estado === 'ready' && cat && (
          <>
            <div role="tablist" aria-label="On Demand" className="od-segmentos">
              {PESTANAS.map((p) => (
                <button key={p.id} type="button" role="tab" aria-selected={pestana === p.id} onClick={() => setPestana(p.id)} className="tap">{p.label}</button>
              ))}
            </div>

            {pestana === 'videos' && (
              <>
                {cat.seguirViendo.length > 0 && (
                  <section className="od-fila">
                    <div className="od-fila__cab"><h2>Seguir viendo</h2></div>
                    <div className="od-fila__scroll">
                      {cat.seguirViendo.map(({ coleccionId, video }) => <TarjetaVideo key={video.id} v={video} coleccionId={coleccionId} ancho={176} />)}
                    </div>
                  </section>
                )}
                {guardados.length > 0 && (
                  <section className="od-fila" data-testid="od-guardados">
                    <div className="od-fila__cab"><h2>Guardados</h2></div>
                    <div className="od-fila__scroll">
                      {guardados.map(({ coleccionId, video }) => <TarjetaVideo key={video.id} v={video} coleccionId={coleccionId} ancho={176} />)}
                    </div>
                  </section>
                )}
                {colecciones.map((c) => <FilaColeccion key={c.id} c={c} />)}
                {colecciones.length === 0 && cat.seguirViendo.length === 0 && guardados.length === 0 && <p className="od-vacio">Tu estudio aún no ha publicado vídeos para ti.</p>}
              </>
            )}

            {pestana === 'programas' && (
              programas.length === 0
                ? <p className="od-vacio">Tu estudio aún no ha publicado programas para ti.</p>
                : (
                  <ul className="od-programas">
                    {programas.map((p) => {
                      const vistos = p.videos.filter((v) => v.visto).length;
                      const siguiente = siguienteDePrograma(p);
                      return (
                        <li key={p.id}>
                          <Link href={href(`/ondemand/coleccion/${p.id}`)} className="od-programa tap">
                            <span>
                              <span className="od-programa__titulo">{p.titulo}</span>
                              <span className="od-programa__meta">{siguiente ? `${vistos} de ${p.videos.length} clases` : 'Programa completado'}</span>
                            </span>
                            <Icono nombre="chevron-derecha" tamano={20} />
                          </Link>
                          {siguiente && (
                            <Link href={href(`/ondemand/video/${siguiente.id}?c=${p.id}`)} className="btn btn--secondary btn--sm" style={{ marginTop: 8 }}>
                              {vistos > 0 ? 'Seguir' : 'Empezar'}: {siguiente.titulo}
                            </Link>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )
            )}

            {pestana === 'directos' && (
              cat.directos.length === 0
                ? <p className="od-vacio">No hay clases en directo programadas. Cuando haya una, aparecerá aquí.</p>
                : <ul className="od-directos">{cat.directos.map((d) => <FilaDirecto key={d.sesionId} d={d} />)}</ul>
            )}
          </>
        )}
      </div>
    </StudentShell>
  );
}
