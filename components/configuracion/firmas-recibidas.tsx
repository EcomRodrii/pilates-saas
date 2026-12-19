'use client';

import { useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { supabase } from '@/lib/db/supabase';
import { authHeader } from '@/lib/api-client';
import { labelCls } from '@/components/configuracion/estilos';
import {
  cuando, leerDetalleFirma, listarFirmas, trazoASvg, type DetalleFirma, type FirmaPanel,
} from '@/lib/firma-acuerdos-panel';

// Quién ha firmado los acuerdos, dentro del cajón «Firma de acuerdos». Solo la propietaria (la RLS no deja
// leer a nadie más). No pide nada hasta que se toca «Ver firmas»: el cajón cerrado sigue montado.

const botonCls = 'min-h-11 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50';
const avisoCls = 'text-sm text-muted-foreground text-pretty';

type Fase = 'cerrada' | 'cargando' | 'ok' | 'sin-migracion' | 'error';

export function FirmasRecibidas() {
  const rol = useRol();
  const { studio, tiposClase } = useStudio();
  const [fase, setFase] = useState<Fase>('cerrada');
  const [firmas, setFirmas] = useState<FirmaPanel[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [detalles, setDetalles] = useState<Record<string, DetalleFirma | 'error'>>({});
  const [descargando, setDescargando] = useState<string | null>(null);
  const [errorCopia, setErrorCopia] = useState<string | null>(null);

  if (rol !== 'PROPIETARIO' || !studio) return null;
  const studioId = studio.id;

  async function cargar(desde: number) {
    setFase('cargando');
    const r = await listarFirmas(supabase, studioId, desde).catch(() => ({ estado: 'error' as const }));
    if (r.estado !== 'ok') { setFase(r.estado); return; }
    setFirmas(prev => (desde === 0 ? r.firmas : [...prev, ...r.firmas]));
    setHayMas(r.hayMas);
    setFase('ok');
  }

  async function alternar(f: FirmaPanel) {
    if (abierta === f.id) { setAbierta(null); return; }
    setAbierta(f.id);
    if (detalles[f.id] && detalles[f.id] !== 'error') return;
    setDetalles(prev => { const s = { ...prev }; delete s[f.id]; return s; });
    const d = await leerDetalleFirma(supabase, studioId, f).catch(() => null);
    setDetalles(prev => ({ ...prev, [f.id]: d ?? 'error' }));
  }

  // La copia se pide con el token de la sesión (no es un enlace público) y se abre en otra pestaña para imprimirla.
  async function copia(f: FirmaPanel) {
    setDescargando(f.id); setErrorCopia(null);
    // La pestaña se abre YA (dentro del gesto del clic) y se rellena después: abrirla tras el `await` la bloquean.
    const pestana = window.open('', '_blank');
    try {
      const res = await fetch(`/api/configuracion/firmas-acuerdos/${encodeURIComponent(f.id)}/imprimir`, { headers: await authHeader() });
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(new Blob([await res.text()], { type: 'text/html;charset=utf-8' }));
      if (pestana) pestana.location.href = url; else window.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      pestana?.close();
      setErrorCopia('No hemos podido preparar la copia. Inténtalo de nuevo.');
    } finally { setDescargando(null); }
  }

  function clase(f: FirmaPanel): string | null {
    if (!f.clase) return null;
    if (!f.clase.inicio) return 'Clase eliminada';
    const nombre = tiposClase.find(t => t.id === f.clase?.tipoClaseId)?.nombre ?? 'Clase';
    return `${nombre} · ${cuando(f.clase.inicio)}`;
  }

  return (
    <section className="space-y-3 border-t border-border pt-5 pb-6">
      <h3 className={labelCls}>Firmas recibidas</h3>

      {fase === 'cerrada' && (
        <button type="button" className={botonCls} onClick={() => cargar(0)}>Ver firmas</button>
      )}
      {fase === 'sin-migracion' && <p className={avisoCls}>Las firmas todavía no están disponibles en tu estudio.</p>}
      {fase === 'error' && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">No hemos podido cargar las firmas.</p>
          <button type="button" className={botonCls} onClick={() => cargar(0)}>Reintentar</button>
        </div>
      )}
      {fase === 'ok' && firmas.length === 0 && <p className={avisoCls}>Todavía no ha firmado nadie.</p>}

      {firmas.length > 0 && fase !== 'error' && fase !== 'sin-migracion' && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {firmas.map(f => {
            const d = detalles[f.id];
            const deClase = clase(f);
            return (
              <li key={f.id}>
                <button
                  type="button"
                  aria-expanded={abierta === f.id}
                  onClick={() => alternar(f)}
                  className="flex min-h-11 w-full items-start justify-between gap-3 p-3 text-left transition-colors hover:bg-muted"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground break-words">{f.nombre}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{cuando(f.firmadoEn)}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{f.plantilla?.nombre ?? 'Acuerdos del estudio'}</span>
                    {deClase && <span className="mt-0.5 block text-xs text-muted-foreground">{deClase}</span>}
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {f.vigente ? 'Firmó el texto vigente' : 'Firmó un texto anterior'}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-medium text-foreground">{abierta === f.id ? 'Cerrar' : 'Ver firma'}</span>
                </button>
                {abierta === f.id && (
                  <div className="space-y-3 px-3 pb-3">
                    {!d && <p className={avisoCls}>Cargando…</p>}
                    {d === 'error' && <p role="alert" className="text-sm text-destructive">No hemos podido abrir esta firma. Ciérrala y vuelve a intentarlo.</p>}
                    {d && d !== 'error' && (
                      <>
                        {d.trazo ? (
                          <svg
                            role="img"
                            aria-label={`Firma de ${f.nombre}`}
                            viewBox="0 0 1000 1000"
                            preserveAspectRatio="none"
                            className="h-40 w-full rounded-lg border border-border bg-white"
                          >
                            <path d={trazoASvg(d.trazo)} fill="none" stroke="#111" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                          </svg>
                        ) : (
                          <p className={avisoCls}>El trazo guardado no se puede mostrar.</p>
                        )}
                        <div className="flex flex-wrap items-center gap-3">
                          <button type="button" className={botonCls} disabled={descargando === f.id} onClick={() => void copia(f)}>
                            {descargando === f.id ? 'Preparando…' : 'Copia para imprimir o guardar en PDF'}
                          </button>
                          {errorCopia && <p role="alert" className="text-sm text-destructive">{errorCopia}</p>}
                        </div>
                        <div>
                          <p className="text-xs font-medium text-foreground">Texto que firmó</p>
                          <div tabIndex={0} className="mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm text-foreground">{d.texto}</div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {fase === 'cargando' && <p className={avisoCls}>Cargando…</p>}
      {fase === 'ok' && (
        <div className="flex flex-wrap gap-2">
          {hayMas && <button type="button" className={botonCls} onClick={() => cargar(firmas.length)}>Ver más</button>}
          <button type="button" className={botonCls} onClick={() => { setAbierta(null); cargar(0); }}>Actualizar</button>
        </div>
      )}
    </section>
  );
}
