'use client';

import Link from 'next/link';
import { usePortalHref } from '@/components/student/contexto';
import { TarjetaIdentidad } from '@/components/student/domain/TarjetaIdentidad';
import { usePerfilGlobal } from '@/lib/student/perfil-global';
import { marcoDe } from '@/lib/student/reto';
import { COLORES, TITULOS, XP_POR_CLASE } from '@/lib/student/nivel';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';

const lista = (partes: string[]) => (partes.length < 2 ? partes.join('') : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`);

/** Arriba su perfil como lo ven; debajo, qué le falta para lo siguiente. Editar va aparte. */
export function MiNivel({ studioId, nombre, fotoUrl }: { studioId: string; nombre: string; fotoUrl?: string | null }) {
  const href = usePortalHref();
  const { datos: d } = usePerfilGlobal(studioId);
  if (!d) return null;
  return (
    <>
      <div className="card" data-testid="mi-nivel" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <TarjetaIdentidad
          nombre={nombre || 'Tú'} fotoUrl={fotoUrl} nivel={d.nivel}
          color={COLORES.find((c) => c.id === d.color)?.valor} marco={marcoDe(d.marco)?.valor}
          titulo={TITULOS.find((c) => c.id === d.titulo)?.valor}
        />
        <p className="t-meta" style={{ margin: 0, textAlign: 'center' }}>{d.visible ? 'Así te ven en tus estudios.' : 'Ahora solo lo ves tú.'}</p>
        <Link href={href('/perfil/identidad')} transitionTypes={TRANSICION_ADELANTE} className="btn btn--secondary btn--full">Editar perfil</Link>
      </div>
      {d.premio && (
        <div className="card" data-testid="siguiente-premio" style={{ padding: 16 }}>
          <p className="t-card-title" style={{ margin: 0 }}>
            {d.premio.faltan === 1 ? 'Te falta 1 clase' : `Te faltan ${d.premio.faltan} clases`}
          </p>
          <p className="t-meta" style={{ margin: '2px 0 10px' }}>para desbloquear {lista(d.premio.premios)} (nivel {d.premio.nivel}).</p>
          <span aria-hidden style={{ display: 'block', height: 8, borderRadius: 99, background: 'var(--muted)' }}>
            <span style={{ display: 'block', height: 8, borderRadius: 99, width: `${Math.round((100 * d.xp) / (d.xp + d.premio.faltan * XP_POR_CLASE))}%`, background: 'var(--accent)' }} />
          </span>
          <p className="t-meta t-num" style={{ margin: '6px 0 0' }}>{d.xp} XP · +{XP_POR_CLASE} por clase</p>
        </div>
      )}
    </>
  );
}
