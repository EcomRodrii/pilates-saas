'use client';

// Las clases y la tarifa propias, para quien da clases.

import { useEffect, useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { useAuth } from '@/lib/auth-context';
import { fetchTarifasEquipo } from '@/lib/api-client';
import { Bloque, Fila, Tarjeta } from './piezas';

export function TuTrabajo() {
  const { instructores, sesiones } = useStudio();
  const { user } = useAuth();
  const yo = instructores.find(i => i.authUserId === user?.id) ?? null;
  const esInstructora = yo?.rol === 'INSTRUCTOR';

  // Dato salarial: solo la propia, y el servidor ya filtra por rol.
  const [tarifaHora, setTarifaHora] = useState<number | null>(null);
  useEffect(() => {
    if (!esInstructora) return;
    let vivo = true;
    void fetchTarifasEquipo().then(r => { if (vivo) setTarifaHora(r[0]?.tarifaHora ?? null); });
    return () => { vivo = false; };
  }, [esInstructora, yo?.id]);

  if (!yo || !esInstructora) return null;
  const now = new Date();
  const mias = sesiones.filter(s => s.instructorId === yo.id);
  const dadas = mias.filter(s => new Date(s.inicio) < now);
  const esteMes = dadas.filter(s => {
    const d = new Date(s.inicio);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  const proxima = mias.filter(s => new Date(s.inicio) > now).sort((a, b) => a.inicio.localeCompare(b.inicio))[0];

  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        {[
          { v: esteMes, l: 'Este mes' },
          { v: dadas.length, l: 'Impartidas' },
          { v: proxima ? new Date(proxima.inicio).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '—', l: 'Próxima clase' },
        ].map(({ v, l }) => (
          <Tarjeta key={l} className="py-3 text-center">
            <p className="text-[20px] font-semibold leading-6 text-foreground">{v}</p>
            <p className="text-[12px] text-muted-foreground">{l}</p>
          </Tarjeta>
        ))}
      </div>
      <Bloque>
        <Fila titulo="Tu tarifa por hora" detalle={tarifaHora != null
          ? `${tarifaHora.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/h`
          : 'Tu estudio todavía no te ha asignado una tarifa.'} />
      </Bloque>
    </>
  );
}
