'use client';

import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio } from '@/components/student/contexto';
import { ErrorState, ListSkeleton } from '@/components/student/ui/States';
import { useRutaPropia } from '@/lib/student/datos-propios';
import type { Resumen } from '@/lib/student/resumen-mensual';

export default function ResumenPage() {
  const { estudio } = useEstudio();
  const { datos: r, error, recargar } = useRutaPropia<Resumen>(`/api/public/resumen-mensual?studioId=${encodeURIComponent(estudio.id)}`);
  const mes = r ? new Date(`${r.mes}-15T12:00:00Z`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }) : '';

  return (
    <StudentShell>
      <PageHeader titulo="Tu mes" />
      <div className="px" style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
        {!r ? (error ? <ErrorState onRetry={recargar} /> : <ListSkeleton />) : r.total === 0 ? (
          <p className="t-meta">En {mes} no hay clases completadas. El mes que viene, aquí verás tu resumen.</p>
        ) : (
          <>
            <div className="card" data-testid="resumen-total" style={{ padding: 22, textAlign: 'center' }}>
              <p className="t-label" style={{ margin: 0 }}>{mes}</p>
              <p className="t-h1 t-num" style={{ margin: '6px 0 0' }}>{r.total}</p>
              <p className="t-meta">{r.total === 1 ? 'clase' : 'clases'} en {r.semanas} {r.semanas === 1 ? 'semana' : 'semanas'} · +{r.xp} XP</p>
            </div>
            <div className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div><p className="t-meta" style={{ margin: 0 }}>Tu clase del mes</p><p className="t-card-title" style={{ margin: 0 }}>{r.claseFavorita}</p></div>
              <div><p className="t-meta" style={{ margin: 0 }}>Tu día</p><p className="t-card-title" style={{ margin: 0 }}>Los {r.diaFavorito?.replace(/(sábado|domingo)$/, '$1s')}</p></div>
            </div>
          </>
        )}
      </div>
    </StudentShell>
  );
}
