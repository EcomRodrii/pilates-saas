'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { authHeader } from '@/lib/api-client';
import { useStudio } from '@/lib/studio-context';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { Apartado, Aviso, RenglonMas, Sello, Tarjeta } from '@/components/movil/piezas';
import { validarTrazo, type EstadoDocumentoSocia, type Trazo } from '@/lib/firma-acuerdos';

// «Acuerdos» de la ficha de la clienta (fase 3, solo lectura): qué documentos del estudio tiene firmados y cuáles
// le faltan, para que recepción lo sepa de un vistazo. No se firma desde aquí: firmar es cosa de la clienta, en
// su app o al reservar, o aquí mismo, en recepción, con el dedo en el dispositivo del estudio (queda registrada
// como firma de recepción y quién la anotó). El trazo guardado solo se ve en «Firmas recibidas» (propietaria).

interface Acuerdo {
  plantillaId: string | null; nombre: string; obligatoria: boolean; modo: 'cada_vez' | 'una_vez';
  tiposClaseIds: string[] | null; estado: EstadoDocumentoSocia; firmadoEn: string | null; texto: string; hash: string;
}

const ESTADOS: Record<EstadoDocumentoSocia, { texto: string; color: string }> = {
  firmado: { texto: 'Firmado', color: 'var(--success)' },
  texto_nuevo: { texto: 'Texto nuevo por firmar', color: 'var(--warning, #b45309)' },
  pendiente: { texto: 'Pendiente', color: 'var(--destructive)' },
  opcional: { texto: 'Opcional, sin firmar', color: 'var(--muted-foreground)' },
};

const TONO: Record<EstadoDocumentoSocia, 'verde' | 'amarillo' | 'rosa' | undefined> = { firmado: 'verde', texto_nuevo: 'amarillo', pendiente: 'rosa', opcional: undefined };

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

export function FichaAcuerdos({ socioId }: { socioId: string }) {
  const movil = usePanelMovil();
  const { tiposClase } = useStudio();
  const [acuerdos, setAcuerdos] = useState<Acuerdo[] | 'error' | null>(null);
  const [firmando, setFirmando] = useState<Acuerdo | null>(null);

  const leer = useCallback(async (): Promise<Acuerdo[] | 'error'> => {
    try {
      const res = await fetch(`/api/socios/${encodeURIComponent(socioId)}/acuerdos`, { headers: await authHeader() });
      const d = (await res.json().catch(() => null)) as { acuerdos?: Acuerdo[] } | null;
      return res.ok && d?.acuerdos ? d.acuerdos : 'error';
    } catch { return 'error'; }
  }, [socioId]);

  useEffect(() => {
    let vivo = true;
    void leer().then(r => { if (vivo) setAcuerdos(r); });
    return () => { vivo = false; };
  }, [leer]);

  // Sin documentos activos no hay nada que contar: la tarjeta no aparece.
  if (Array.isArray(acuerdos) && acuerdos.length === 0) return null;

  const ambito = (a: Acuerdo) => (a.tiposClaseIds?.length
    ? a.tiposClaseIds.map(t => tiposClase.find(x => x.id === t)?.nombre ?? 'Tipo eliminado').join(', ')
    : 'Todas las clases');

  const cuadroFirma = firmando && (
    <FirmaEnRecepcion socioId={socioId} acuerdo={firmando} onCerrar={() => setFirmando(null)}
      onFirmado={async () => { setFirmando(null); setAcuerdos(await leer()); }} />
  );

  if (movil) return (
    <Apartado titulo="Acuerdos" nota="Los firma en su app, al reservar o aquí, en recepción.">
      {acuerdos === null && <p role="status" className="mv-texto-largo">Cargando…</p>}
      {acuerdos === 'error' && <Aviso tono="amarillo"><b>No hemos podido cargar los acuerdos.</b></Aviso>}
      {Array.isArray(acuerdos) && (
        <Tarjeta rayas>
          {acuerdos.map(a => (
            <RenglonMas
              key={a.plantillaId ?? 'estudio'} de={a.nombre} texto={a.nombre} sello={<Sello tono={TONO[a.estado]}>{ESTADOS[a.estado].texto}</Sello>}
              nota={`${ambito(a)} · ${a.modo === 'cada_vez' ? 'En cada reserva' : 'Una sola vez'}${a.firmadoEn ? ` · ${fecha(a.firmadoEn)}` : ''}`}
            >
              {a.modo === 'una_vez' && a.estado !== 'firmado' && <button type="button" className="mv-pastilla mv-hueco" onClick={() => setFirmando(a)}>Firmar en recepción</button>}
            </RenglonMas>
          ))}
        </Tarjeta>
      )}
      {cuadroFirma}
    </Apartado>
  );

  return (
    <div className="rounded-2xl border border-border bg-card shadow-xs p-4 sm:p-5"><div className="border border-border rounded-xl p-5">
      <div className="mb-3 min-w-0">
        <p className="text-sm font-bold text-foreground">Acuerdos</p>
        <p className="text-xs text-muted-foreground">Documentos que firma este cliente: en su app, al reservar o aquí, en recepción.</p>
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
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: e.color }}>{e.texto}</span>
                  {a.modo === 'una_vez' && a.estado !== 'firmado' && (
                    <button type="button" onClick={() => setFirmando(a)}
                      className="min-h-9 rounded-lg border border-border px-3 text-xs font-bold text-foreground transition-colors hover:bg-muted">
                      Firmar en recepción
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {cuadroFirma}
    </div></div>
  );
}

// La clienta lee y firma con el dedo en el dispositivo del estudio. Mismo trazo (cuadrícula 0..1000) y misma
// validación que en su app; el servidor vuelve a validar y deja constancia de que se hizo en recepción.
function FirmaEnRecepcion({ socioId, acuerdo, onCerrar, onFirmado }: {
  socioId: string; acuerdo: Acuerdo; onCerrar: () => void; onFirmado: () => Promise<void>;
}) {
  const [trazo, setTrazo] = useState<Trazo>([]);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);

  useEffect(() => {
    const c = lienzo.current; const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    c.width = c.clientWidth * (window.devicePixelRatio || 1);
    c.height = c.clientHeight * (window.devicePixelRatio || 1);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineWidth = 2.5 * (c.width / c.clientWidth || 1);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1b1b1f';
    for (const linea of trazo) {
      ctx.beginPath();
      linea.forEach(([x, y], i) => {
        const px = (x / 1000) * c.width, py = (y / 1000) * c.height;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      if (linea.length === 1) ctx.lineTo((linea[0][0] / 1000) * c.width + 0.1, (linea[0][1] / 1000) * c.height);
      ctx.stroke();
    }
  });

  const punto = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    const cl = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));
    return [cl(((e.clientX - r.left) / r.width) * 1000), cl(((e.clientY - r.top) / r.height) * 1000)];
  };
  const firmable = validarTrazo(trazo).ok;

  async function firmar() {
    const v = validarTrazo(trazo);
    if (!v.ok) { setError(v.error); return; }
    setEnviando(true); setError('');
    try {
      const res = await fetch(`/api/socios/${encodeURIComponent(socioId)}/acuerdos/firmar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ plantillaId: acuerdo.plantillaId, hashVisto: acuerdo.hash, trazo: v.trazo }),
      });
      const d = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.ok) { await onFirmado(); return; }
      setError(d?.error ?? 'No se ha podido guardar la firma. Inténtalo de nuevo.');
    } catch {
      setError('No se ha podido guardar la firma. Revisa la conexión e inténtalo de nuevo.');
    } finally { setEnviando(false); }
  }

  return (
    <Dialog open onOpenChange={o => { if (!o && !enviando) onCerrar(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{acuerdo.nombre}</DialogTitle></DialogHeader>
        <p className="text-xs text-muted-foreground text-pretty">
          Que el cliente lea el texto y firme con el dedo aquí. Quedará registrado como firma hecha en recepción, con tu cuenta.
        </p>
        <section tabIndex={0} aria-label="Texto del documento"
          className="max-h-[38vh] overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm text-foreground">
          {acuerdo.texto}
        </section>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-muted-foreground">Firma del cliente</p>
          <canvas ref={lienzo} role="img" aria-label="Zona para firmar con el dedo" data-testid="firma-recepcion-lienzo"
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); dibujando.current = true; setError(''); const p = punto(e); setTrazo(t => [...t, [p]]); }}
            onPointerMove={e => {
              if (!dibujando.current) return;
              const p = punto(e);
              setTrazo(t => { if (t.length === 0) return t; const u = t[t.length - 1]; return u.length >= 800 ? t : [...t.slice(0, -1), [...u, p]]; });
            }}
            onPointerUp={() => { dibujando.current = false; }} onPointerCancel={() => { dibujando.current = false; }}
            style={{ width: '100%', height: 160, touchAction: 'none', borderRadius: 14, border: '1.5px dashed var(--border)', background: '#fff' }} />
          <button type="button" className="mt-1.5 text-xs font-semibold text-muted-foreground underline disabled:opacity-50"
            disabled={trazo.length === 0} onClick={() => { setTrazo([]); setError(''); }}>Borrar firma</button>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={!firmable || enviando} onClick={() => void firmar()}
            className="min-h-11 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground transition-colors hover:brightness-95 disabled:opacity-50">
            {enviando ? 'Guardando…' : 'Guardar firma'}
          </button>
          <button type="button" disabled={enviando} onClick={onCerrar}
            className="min-h-11 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50">Cancelar</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
