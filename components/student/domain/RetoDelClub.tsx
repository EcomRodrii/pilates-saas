'use client';

import Link from 'next/link';
import { usePortalHref } from '@/components/student/contexto';
import { Icono } from '@/components/student/ui/Icono';
import { MarcoCordon, rutaRanking } from '@/components/student/domain/Reto';
import { useRutaPropia } from '@/lib/student/datos-propios';
import { nombreMes, type EstadoReto } from '@/lib/student/reto';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';

/** Lo que pasa en el club sin que nadie publique: el reto del mes y cuántas completaron el anterior. */
export function RetoDelClub({ studioId }: { studioId: string }) {
  const href = usePortalHref();
  const { datos } = useRutaPropia<{ reto: EstadoReto; completaron: { mes: string; n: number } | null }>(`${rutaRanking(studioId)}&club=1`);
  if (!datos?.reto) return null;
  const { reto, completaron } = datos;
  return (
    <Link href={href('/perfil/ranking')} transitionTypes={TRANSICION_ADELANTE} className="card tap" data-testid="reto-del-club" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 16, color: 'var(--foreground)' }}>
      <MarcoCordon tamano={56} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="t-card-title" style={{ display: 'block' }}>Reto de {nombreMes(reto.mes).toLowerCase()}</span>
        <span className="t-meta" style={{ display: 'block' }}>Llevas {Math.min(reto.semanas, reto.meta)} de {reto.meta} semanas activas.</span>
        {completaron && <span className="t-meta" style={{ display: 'block' }}>{completaron.n} personas completaron el de {nombreMes(completaron.mes).toLowerCase()}.</span>}
      </span>
      <Icono nombre="chevron-derecha" tamano={18} />
    </Link>
  );
}
