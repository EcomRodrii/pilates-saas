'use client';

import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { authHeader } from '@/lib/api-client';
import { useStudio } from '@/lib/studio-context';
import type { EstadoDocumentoSocia } from '@/lib/firma-acuerdos';

// «Acuerdos» de la ficha de la clienta (fase 3, solo lectura): qué documentos del estudio tiene firmados y cuáles
// le faltan, para que recepción lo sepa de un vistazo. No se firma desde aquí: firmar es cosa de la clienta, en
// su app o al reservar. No muestra trazo ni texto (eso está en «Firmas recibidas», solo propietaria).

interface Acuerdo {
  plantillaId: string | null; nombre: string; obligatoria: boolean; modo: 'cada_vez' | 'una_vez';
  tiposClaseIds: string[] | null; estado: EstadoDocumentoSocia; firmadoEn: string | null;
}

const ESTADOS: Record<EstadoDocumentoSocia, { texto: string; color: string }> = {
  firmado: { texto: 'Firmado', color: 'var(--success)' },
  texto_nuevo: { texto: 'Texto nuevo por firmar', color: 'var(--warning, #b45309)' },
  pendiente: { texto: 'Pendiente', color: 'var(--destructive)' },
  opcional: { texto: 'Opcional, sin firmar', color: 'var(--muted-foreground)' },
};

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

export function FichaAcuerdos({ socioId }: { socioId: string }) {
  const { tiposClase } = useStudio();
  const [acuerdos, setAcuerdos] = useState<Acuerdo[] | 'error' | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await fetch(`/api/socios/${encodeURIComponent(socioId)}/acuerdos`, { headers: await authHeader() });
        const d = (await res.json().catch(() => null)) as { acuerdos?: Acuerdo[] } | null;
        if (vivo) setAcuerdos(res.ok && d?.acuerdos ? d.acuerdos : 'error');
      } catch { if (vivo) setAcuerdos('error'); }
    })();
    return () => { vivo = false; };
  }, [socioId]);

  // Sin documentos activos no hay nada que contar: la tarjeta no aparece.
  if (Array.isArray(acuerdos) && acuerdos.length === 0) return null;

  const ambito = (a: Acuerdo) => (a.tiposClaseIds?.length
    ? a.tiposClaseIds.map(t => tiposClase.find(x => x.id === t)?.nombre ?? 'Tipo eliminado').join(', ')
    : 'Todas las clases');

  return (
    <div className="rounded-2xl border border-border bg-card shadow-xs p-4 sm:p-5"><div className="border border-border rounded-xl p-5">
      <div className="mb-3 min-w-0">
        <p className="text-sm font-bold text-foreground">Acuerdos</p>
        <p className="text-xs text-muted-foreground">Documentos que firma este cliente. Los firma él mismo en su app o al reservar.</p>
      </div>
      {acuerdos === null && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {acuerdos === 'error' && <p role="alert" className="text-sm text-destructive">No hemos podido cargar los acuerdos.</p>}
      {Array.isArray(acuerdos) && (
        <ul className="space-y-2">
          {acuerdos.map(a => {
            const e = ESTADOS[a.estado];
            return (
              <li key={a.plantillaId ?? 'estudio'} className="flex items-start justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
                <div className="min-w-0 flex items-start gap-2.5">
                  <ShieldCheck size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground break-words">{a.nombre}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground break-words">
                      {ambito(a)} · {a.modo === 'cada_vez' ? 'En cada reserva' : 'Una sola vez'}
                      {a.firmadoEn ? ` · ${fecha(a.firmadoEn)}` : ''}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-semibold" style={{ color: e.color }}>{e.texto}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div></div>
  );
}
