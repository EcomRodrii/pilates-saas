'use client';

// Supresiones ya atendidas a las que les falta cerrar la conservación. APAGADO: no pinta ni pide nada.
import { useCallback, useEffect, useState } from 'react';
import { CONSERVACION_ACTIVA } from '@/lib/socios/conservacion-acceso';
import { authHeader } from '@/lib/api-client';

interface Pendiente { id: string; solicitada_en: string; retenciones_segregadas_en: string | null; terceros_pendientes: number; excepcion: 'propuesta' | 'aprobada' | null }

const MOTIVO_EXCEPCION = [['no_verificable', 'No se puede comprobar'], ['sin_acceso_a_cuenta', 'Sin acceso a la cuenta'], ['sin_respuesta', 'El tercero no responde']] as const;

export function ConservacionSupresiones() {
  const [filas, setFilas] = useState<Pendiente[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [respuesta, setRespuesta] = useState<Record<string, { ref: string; el: string; nota?: string }>>({});
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [excepcion, setExcepcion] = useState<Record<string, { motivo: string; detalle: string; revisarEl: string }>>({});

  const cargar = useCallback(async () => {
    if (!CONSERVACION_ACTIVA) return;
    const r = await fetch('/api/socios/conservacion', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify({ accion: 'pendientes' }),
    });
    if (r.status === 403 || r.status === 404) return;
    if (!r.ok) { setError('No se han podido cargar los cierres pendientes.'); return; }
    setFilas((await r.json()).resultado ?? []);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void cargar(); }, [cargar]);

  async function enviar(id: string, cuerpo: Record<string, unknown>) {
    setOcupada(id);
    setError(null);
    const r = await fetch('/api/socios/conservacion', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) }, body: JSON.stringify({ solicitudId: id, ...cuerpo }),
    });
    setOcupada(null);
    if (!r.ok) { setError((await r.json().catch(() => ({}))).error ?? 'No se pudo registrar.'); return; }
    await cargar();
  }

  if (!CONSERVACION_ACTIVA || (!filas.length && !error)) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-4 text-[12px]">
      <h2 className="text-[13px] font-bold text-foreground mb-2">Supresiones por cerrar</h2>
      {error && <p className="text-destructive mb-2">{error}</p>}
      <ul className="space-y-2">
        {filas.map((f) => {
          const v = respuesta[f.id] ?? { ref: '', el: '' };
          const x = excepcion[f.id] ?? { motivo: '', detalle: '', revisarEl: '' };
          const ponerExcepcion = (k: keyof typeof x, valor: string) => setExcepcion({ ...excepcion, [f.id]: { ...x, [k]: valor } });
          return (
            <li key={f.id} className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Pedida el {new Date(f.solicitada_en).toLocaleDateString('es-ES')}</span>
              {!f.retenciones_segregadas_en ? (
                <button onClick={() => void enviar(f.id, { accion: 'segregar' })} disabled={ocupada !== null}
                  className="px-3 py-1.5 rounded-lg font-semibold border border-border hover:bg-muted disabled:opacity-50">
                  Separar lo que se conserva
                </button>
              ) : (
                <>
                  <input type="date" aria-label="Fecha de la respuesta enviada" value={v.el}
                    onChange={(e) => setRespuesta({ ...respuesta, [f.id]: { ...v, el: e.target.value } })}
                    className="rounded-lg border border-border bg-card p-1.5 text-foreground" />
                  <input aria-label="Referencia de la respuesta" placeholder="Referencia del envío" value={v.ref}
                    onChange={(e) => setRespuesta({ ...respuesta, [f.id]: { ...v, ref: e.target.value } })}
                    className="rounded-lg border border-border bg-card p-1.5 text-foreground" />
                  <textarea aria-label="Por qué se puede cerrar" placeholder="Qué has comprobado para cerrarla (30 caracteres o más)"
                    value={v.nota ?? ''} rows={2} maxLength={400} onChange={(e) => setRespuesta({ ...respuesta, [f.id]: { ...v, nota: e.target.value } })}
                    className="w-full rounded-lg border border-border bg-card p-2 text-foreground" />
                  <button onClick={() => void enviar(f.id, { accion: 'cerrar', respuestaRef: v.ref, respuestaEl: `${v.el}T12:00:00Z`, nota: v.nota })}
                    disabled={ocupada !== null || !v.ref.trim() || !v.el || (v.nota ?? '').trim().length < 30}
                    className="px-3 py-1.5 rounded-lg font-semibold border border-border hover:bg-muted disabled:opacity-50">
                    Comprobar y cerrar
                  </button>
                </>
              )}
              {f.terceros_pendientes > 0 && f.excepcion && (
                <p className="w-full text-muted-foreground">Excepción {f.excepcion === 'aprobada' ? 'aprobada' : 'pendiente de que Tentare la apruebe'}.</p>
              )}
              {f.terceros_pendientes > 0 && !f.excepcion && (
                <div className="flex w-full flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">Terceros sin verificar: {f.terceros_pendientes}. Si no se pueden comprobar, pide una excepción.</span>
                  <select aria-label="Motivo de la excepción" value={x.motivo} onChange={(e) => ponerExcepcion('motivo', e.target.value)}
                    className="rounded-lg border border-border bg-card p-1.5 text-foreground">
                    <option value="">Motivo</option>
                    {MOTIVO_EXCEPCION.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
                  </select>
                  <input type="date" aria-label="Revisar la excepción el" value={x.revisarEl} onChange={(e) => ponerExcepcion('revisarEl', e.target.value)}
                    className="rounded-lg border border-border bg-card p-1.5 text-foreground" />
                  <textarea aria-label="Qué se intentó y por qué no se puede comprobar" placeholder="Qué se intentó y por qué no se puede comprobar (30 caracteres o más)"
                    value={x.detalle} rows={2} maxLength={600} onChange={(e) => ponerExcepcion('detalle', e.target.value)}
                    className="w-full rounded-lg border border-border bg-card p-2 text-foreground" />
                  <button onClick={() => void enviar(f.id, { accion: 'excepcion-terceros', ...x })}
                    disabled={ocupada !== null || !x.motivo || !x.revisarEl || x.detalle.trim().length < 30}
                    className="px-3 py-1.5 rounded-lg font-semibold border border-border hover:bg-muted disabled:opacity-50">
                    Pedir excepción
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
