'use client';

import { useState } from 'react';
import Link from 'next/link';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { Button } from '@/components/student/ui/Button';
import { Icono } from '@/components/student/ui/Icono';
import { ErrorState, ListSkeleton } from '@/components/student/ui/States';
import { AvatarSocia } from '@/components/student/domain/AvatarSocia';
import { MarcoCordon, MenuRanking, rutaRanking, useApuntar, type Ranking } from '@/components/student/domain/Reto';
import { useRutaPropia } from '@/lib/student/datos-propios';
import { MARCO_CORDON, nombreMes } from '@/lib/student/reto';
import type { Adorno } from '@/lib/student/amigas';

const semanas = (n: number) => `${n} ${n === 1 ? 'semana' : 'semanas'}`;

/** Avatar con el marco que lleve puesto, si lo comparte. */
function Cara({ nombre, adorno }: { nombre: string; adorno: Adorno }) {
  const [primero, ...resto] = nombre.split(' ');
  const cordon = adorno?.marco === MARCO_CORDON;
  return (
    <span style={{ position: 'relative', width: 60, height: 60, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {cordon && <span style={{ position: 'absolute', inset: 0 }}><MarcoCordon tamano={60} /></span>}
      <span style={{ display: 'flex', borderRadius: 99, border: !cordon && adorno?.marco ? `3px solid ${adorno.marco}` : undefined, padding: !cordon && adorno?.marco ? 2 : 0 }}>
        <AvatarSocia nombre={primero} apellidos={resto.join(' ')} fotoUrl={null} size={46} />
      </span>
    </span>
  );
}

export default function ClasificacionPage() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  const { datos: r, error, recargar } = useRutaPropia<Ranking>(rutaRanking(estudio.id));
  const { apuntar, guardando } = useApuntar(estudio.id, recargar);
  const [mayor, setMayor] = useState(false);
  const mes = r ? nombreMes(r.reto.mes) : '';
  const filas = r && r.activo ? r.filas : [];
  const grupos = [...new Set(filas.map((f) => f.puesto))].map((p) => filas.filter((f) => f.puesto === p));

  return (
    <StudentShell>
      <PageHeader titulo="Clasificación" back accion={r?.apuntada ? <MenuRanking studioId={estudio.id} alSalir={recargar} /> : undefined} />
      {!r ? <div className="px" style={{ marginTop: 14 }}>{error ? <ErrorState onRetry={recargar} /> : <ListSkeleton />}</div> : (
        <div className="px stack" style={{ marginTop: 14 }}>
          <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 18 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p className="t-label">Reto de constancia</p>
              <h2 className="t-h1" style={{ marginTop: 8 }}>{mes} en movimiento</h2>
              <p className="t-meta" style={{ marginTop: 8 }}>Cuenta una asistencia por semana.</p>
            </div>
            <MarcoCordon tamano={96} />
          </div>

          {!r.activo ? (
            <p className="t-meta">La clasificación no está disponible en {estudio.nombre}.</p>
          ) : !r.apuntada ? (
            <div className="stack">
              <p className="t-meta">Es voluntaria. Las demás apuntadas verán tu nombre, la inicial de tu apellido y tus semanas. Puedes salir cuando quieras.</p>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44 }}>
                <input type="checkbox" checked={mayor} onChange={(e) => setMayor(e.target.checked)} />
                <span>Tengo 18 años o más</span>
              </label>
              <Button full disabled={!mayor} loading={guardando} onClick={() => void apuntar(true, mayor)}>Unirme</Button>
            </div>
          ) : r.participantes < r.minimo ? (
            <p className="t-meta">Ya estás dentro. Se abre cuando seáis {r.minimo}; ahora sois {r.participantes}.</p>
          ) : grupos.map((g) => (
            <section key={g[0].puesto}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h3 className="t-label">{g[0].puesto}.º{g.length > 1 ? ' compartido' : ''}</h3>
                <span className="t-meta t-num">{semanas(g[0].semanas)}</span>
              </div>
              <ul className="card" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, overflow: 'hidden' }}>
                {g.map((f, i) => (
                  <li key={i} data-yo={f.yo || undefined} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 14px', borderTop: i ? '1px solid var(--border)' : undefined, background: f.yo ? 'var(--accent-soft)' : undefined }}>
                    <Cara nombre={f.nombre} adorno={f.adorno} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: 600 }}>{f.nombre}{f.yo && <em style={{ marginLeft: 8, fontSize: 'var(--t-meta)', color: 'var(--accent-soft-foreground)' }}>Tú</em>}</span>
                      {f.adorno?.titulo && <span className="t-meta">{f.adorno.titulo}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <Link href={href('/perfil/ranking')} className="btn btn--secondary btn--full">
            Volver al reto <Icono nombre="flecha-derecha" tamano={18} />
          </Link>
        </div>
      )}
    </StudentShell>
  );
}
