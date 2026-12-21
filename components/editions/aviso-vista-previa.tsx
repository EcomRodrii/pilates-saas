'use client';

import { useEffect, useState } from 'react';
import { COOKIE_AVISO_VISTA_PREVIA } from '@/lib/editions/vista-previa';

type Estado = { estado: 'publicada' | 'programada' | 'sin-aprobar'; lanzamiento: string | null };

const TEXTO: Record<Estado['estado'], string> = {
  'sin-aprobar': 'Pendiente de tu aprobación',
  programada: 'Aprobada · se publica sola',
  publicada: 'Ya es pública',
};

function fechaLanzamiento(iso: string | null) {
  if (!iso) return '';
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return '';
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(f);
}

// La franja que solo ve quien entra con la vista previa privada: recuerda que lo que está viendo aún no es público, en
// qué estado está la edición y cómo salir. Una visita normal no tiene la señal y no hace ninguna petición.
export function AvisoVistaPrevia({ edicion }: { edicion?: string }) {
  const [estado, setEstado] = useState<Estado | 'sin-edicion' | null>(null);

  useEffect(() => {
    if (!document.cookie.split('; ').some((c) => c.startsWith(`${COOKIE_AVISO_VISTA_PREVIA}=`))) return;
    if (!edicion) { setEstado('sin-edicion'); return; } // eslint-disable-line react-hooks/set-state-in-effect -- la cookie solo se lee en el cliente
    let vivo = true;
    fetch(`/api/editions/estado?edicion=${encodeURIComponent(edicion)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Estado | null) => { if (vivo && d) setEstado(d); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [edicion]);

  if (!estado) return null;
  if (estado !== 'sin-edicion' && estado.estado === 'publicada') return null;
  return (
    <div className="fe-vp" role="status">
      <i aria-hidden="true" />
      <span>
        <b>Vista previa privada</b>
        {estado !== 'sin-edicion' && <> · {TEXTO[estado.estado]} · {fechaLanzamiento(estado.lanzamiento)}</>}
      </span>
      <a href="/api/editions/vista-previa?salir=1">Salir</a>
    </div>
  );
}
