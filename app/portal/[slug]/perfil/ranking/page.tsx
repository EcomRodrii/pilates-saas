'use client';

import Link from 'next/link';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { Icono } from '@/components/student/ui/Icono';
import { ErrorState, ListSkeleton } from '@/components/student/ui/States';
import { MarcoCordon, MenuRanking, rutaRanking, type Ranking } from '@/components/student/domain/Reto';
import { useRutaPropia } from '@/lib/student/datos-propios';
import { nombreMes } from '@/lib/student/reto';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';

const dia = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' });

export default function ConstanciaPage() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const { datos: r, error, recargar } = useRutaPropia<Ranking>(rutaRanking(estudio.id));
  const reto = r?.reto;
  const mes = reto ? nombreMes(reto.mes) : '';
  const hecho = !!reto && reto.semanas >= reto.meta;
  const cuando = !reto ? '' : hecho ? 'Reto completado.'
    : reto.siguiente === 'ahora' ? 'Una clase esta semana suma la siguiente.'
    : reto.siguiente ? `${reto.meta - reto.semanas === 1 ? 'La última' : 'La siguiente'} abre el ${dia(reto.siguiente)}.`
    : 'Este mes ya no quedan semanas. El que viene, reto nuevo.';

  return (
    <StudentShell>
      <PageHeader titulo="Constancia" back accion={r?.apuntada ? <MenuRanking studioId={estudio.id} alSalir={recargar} /> : undefined} />
      {!r || !reto ? <div className="px" style={{ marginTop: 14 }}>{error ? <ErrorState onRetry={recargar} /> : <ListSkeleton />}</div> : (
        <div data-testid="mi-reto" className="px stack" style={{ marginTop: 14 }}>
          <section className="card" style={{ padding: 18 }}>
            <p className="t-label">Reto de {mes.toLowerCase()}</p>
            <h2 className="t-h1" style={{ marginTop: 8 }}>{mes} en movimiento</h2>
            <div style={{ display: 'flex', justifyContent: 'center', margin: '18px 0' }}><MarcoCordon tamano={230} /></div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <div>
                <p className="t-meta">Marco del mes</p>
                <p className="t-title">Cordón de {mes.toLowerCase()}</p>
              </div>
              <Icono nombre={hecho ? 'hecho' : 'candado'} tamano={22} />
            </div>
          </section>

          <section className="card" style={{ padding: 18 }}>
            <p className="t-title">{Math.min(reto.semanas, reto.meta)} de {reto.meta} semanas activas</p>
            <p className="t-meta" style={{ marginTop: 4 }}>{cuando}{hecho && <> <Link href={href('/perfil/identidad')}>Ponerme el marco</Link></>}</p>
            <div role="img" aria-label={`${Math.min(reto.semanas, reto.meta)} de ${reto.meta} semanas completadas`} style={{ display: 'flex', alignItems: 'center', margin: '18px 4px 2px' }}>
              {Array.from({ length: reto.meta }, (_, i) => (
                <span key={i} style={{ display: 'contents' }}>
                  {i > 0 && <span style={{ flex: 1, height: 1, background: i < reto.semanas ? 'var(--accent)' : 'var(--border-strong)' }} />}
                  <span data-hito={i < reto.semanas ? 'hecho' : 'pendiente'} style={{ width: 16, height: 16, borderRadius: 99, flex: 'none', border: `1.5px solid ${i < reto.semanas ? 'var(--accent)' : 'var(--border-strong)'}`, background: i < reto.semanas ? 'var(--accent)' : 'transparent' }} />
                </span>
              ))}
            </div>
          </section>

          <Link href={href('/perfil/ranking/clasificacion')} transitionTypes={TRANSICION_ADELANTE} className="btn btn--secondary btn--full">
            Ver clasificación <Icono nombre="flecha-derecha" tamano={18} />
          </Link>
        </div>
      )}
    </StudentShell>
  );
}
