'use client';

import { useState } from 'react';
import { useToast } from '@/components/student/ui/Toast';
import { Button } from '@/components/student/ui/Button';
import { Sheet } from '@/components/student/ui/Sheet';
import { Icono } from '@/components/student/ui/Icono';
import { portalAuthHeader } from '@/lib/student/api-publica';
import type { EstadoReto } from '@/lib/student/reto';
import type { Adorno } from '@/lib/student/amigas';

export type Ranking = { reto: EstadoReto; apuntada: boolean } & (
  | { activo: false }
  | { activo: true; participantes: number; minimo: number; filas: { puesto: number; nombre: string; semanas: number; yo: boolean; adorno: Adorno }[] }
);

export const rutaRanking = (studioId: string) => `/api/public/ranking?studioId=${encodeURIComponent(studioId)}`;

/** Participar o salir. Devuelve si se guardó. */
export function useApuntar(studioId: string, alGuardar: () => void) {
  const { toast } = useToast();
  const [guardando, setGuardando] = useState(false);
  const apuntar = async (apuntarse: boolean, mayor = false) => {
    setGuardando(true);
    const res = await fetch('/api/public/ranking', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await portalAuthHeader()) },
      body: JSON.stringify({ studioId, apuntarse, mayor }),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) { toast(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'No se ha podido guardar.', { variant: 'error' }); return false; }
    alGuardar();
    return true;
  };
  return { apuntar, guardando };
}

/** El menú ⋯: salir del ranking. */
export function MenuRanking({ studioId, alSalir }: { studioId: string; alSalir: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const { apuntar, guardando } = useApuntar(studioId, alSalir);
  return (
    <>
      <button type="button" className="tap tap--icono" aria-label="Opciones del ranking" onClick={() => setAbierto(true)}>
        <Icono nombre="opciones" tamano={24} />
      </button>
      <Sheet open={abierto} onClose={() => setAbierto(false)} label="Opciones del ranking">
        <Button full variant="secondary" loading={guardando} onClick={() => void apuntar(false).then((ok) => { if (ok) setAbierto(false); })}>Salir del ranking</Button>
      </Sheet>
    </>
  );
}

const punto = (grados: number) => ({ x: 120 + 96 * Math.cos((grados * Math.PI) / 180), y: 120 + 96 * Math.sin((grados * Math.PI) / 180) });

/** El marco del mes: un cordón trenzado con tres nudos y una cuenta. Dibujado, en el color del estudio. */
export function MarcoCordon({ tamano }: { tamano: number }) {
  const oscuro = 'color-mix(in srgb, var(--accent) 68%, #000)';
  const claro = 'color-mix(in srgb, var(--accent) 70%, #fff)';
  return (
    <svg aria-hidden width={tamano} height={tamano} viewBox="0 0 240 240" style={{ display: 'block', filter: 'drop-shadow(5px 9px 7px rgb(0 0 0 / .18))' }}>
      <g fill="none">
        <circle cx="120" cy="120" r="96" strokeWidth="12" style={{ stroke: 'var(--accent)' }} />
        <circle cx="120" cy="120" r="99" strokeWidth="3" strokeDasharray="4 5" style={{ stroke: oscuro }} />
        <circle cx="120" cy="120" r="93" strokeWidth="2" strokeDasharray="3 6" style={{ stroke: claro }} />
      </g>
      {[-55, 160, 58].map((g) => {
        const { x, y } = punto(g);
        return (
          <g key={g} transform={`translate(${x} ${y}) rotate(${g + 90})`}>
            {[-9, 0, 9].map((dx) => <ellipse key={dx} cx={dx} cy="0" rx="6.5" ry="15" transform={`rotate(18 ${dx} 0)`} strokeWidth="2" style={{ fill: 'var(--accent)', stroke: oscuro }} />)}
          </g>
        );
      })}
      <g transform={`translate(${punto(75).x} ${punto(75).y})`}>
        <circle r="15" fill="#B9B4AE" />
        <circle cx="-4" cy="-5" r="7" fill="#EEEBE7" />
      </g>
    </svg>
  );
}
