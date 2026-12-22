'use client';

import { useCallback } from 'react';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { Insignia } from '@/components/student/ui/Insignia';
import { ErrorState, ListSkeleton } from '@/components/student/ui/States';
import Link from 'next/link';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useMiCara } from '@/lib/student/perfil-global';
import { MiNivel } from '@/components/student/domain/MiNivel';
import { useAsync } from '@/lib/student/useAsync';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { insigniaOPorDefecto, type ClaveInsignia } from '@/lib/gamificacion/insignias';
import type { Trayectoria } from '@/lib/student/trayectoria';

const ICONO: Record<string, ClaveInsignia> = {
  'first-step': 'hecho', 'finding-balance': 'medalla', 'pilates-era': 'premio', 'glow-up': 'destellos',
  dedicated: 'corona', 'one-year': 'calendario', 'goal-getter': 'objetivo',
};

export default function TrayectoriaPage() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const cara = useMiCara(estudio.slug, estudio.id);
  const cargar = useCallback(async () => {
    const res = await fetch(`/api/public/trayectoria?studioId=${encodeURIComponent(estudio.id)}`, { headers: await portalAuthHeader() });
    if (!res.ok) throw Object.assign(new Error('No se ha podido cargar tu trayectoria.'), { status: res.status });
    return (await res.json()) as Trayectoria;
  }, [estudio.id]);
  const { estado, data, reintentar } = useAsync(cargar, () => false, `cliente:${estudio.slug}:trayectoria`);

  return (
    <StudentShell>
      <PageHeader titulo="Mi trayectoria" sub="Cuenta tu constancia: solo clases a las que has ido." />
      <div className="px" style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 14 }}>
        {estado === 'loading' && <ListSkeleton />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {data && estado !== 'loading' && estado !== 'error' && (
          <>
            <MiNivel studioId={estudio.id} nombre={cara.nombre} fotoUrl={cara.fotoUrl} />
            <Link href={href('/reservar')} transitionTypes={TRANSICION_ADELANTE} className="btn btn--primary btn--full">{data.total === 0 ? 'Elegir mi primera clase' : 'Reservar la siguiente'}</Link>
            <div style={{ display: 'flex', gap: 8 }}>
              <Link href={href('/perfil/resumen')} transitionTypes={TRANSICION_ADELANTE} className="btn btn--secondary btn--full">Tu mes</Link>
              <Link href={href('/perfil/ranking')} transitionTypes={TRANSICION_ADELANTE} className="btn btn--secondary btn--full">Reto del mes</Link>
            </div>
            <div className="card" data-testid="trayectoria-total" style={{ padding: '18px 16px', textAlign: 'center' }}>
              <p className="t-h1 t-num" style={{ margin: 0 }}>{data.total}</p>
              <p className="t-meta" style={{ margin: 0 }}>{data.total === 1 ? 'clase completada' : 'clases completadas'}</p>
            </div>
            <ul className="card" style={{ listStyle: 'none', margin: 0, padding: '4px 16px' }}>
              {data.hitos.map((h) => (
                <li key={h.id} data-conseguido={h.conseguido} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0' }}>
                  <span style={{ display: 'flex', opacity: h.conseguido ? 1 : 0.35, filter: h.conseguido ? undefined : 'grayscale(1)' }}>
                    <Insignia insignia={insigniaOPorDefecto(ICONO[h.id], 'medalla')} tamano={40} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="t-card-title" style={{ display: 'block' }}>{h.nombre}</span>
                    <span className="t-meta">{h.detalle}</span>
                  </span>
                  {h.conseguido && <span className="t-meta">Conseguido</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </StudentShell>
  );
}
