'use client';

// ROOM 58 · «Remesas y banco»: en qué paso REAL está cada remesa y de quién es la evidencia.
//   · «Descargada»: el navegador del estudio inició la descarga.
//   · «Subida registrada»: lo DECLARA el estudio (registro manual); no es confirmación del banco.
//   · «Aceptada / Procesada / Rechazada»: solo aparecen al importar un fichero del banco.
// Importar un fichero (pain.002 o camt.054, XML) concilia: rechazos y devoluciones vuelven a deber el recibo.

import { useCallback, useEffect, useState } from 'react';
import { Landmark, Loader2 } from 'lucide-react';
import { dbImportarFicheroBanco, dbLeerRemesas, dbRegistrarEnvioRemesa, type EventoRemesaPanel, type RemesaPanel, type ResumenBancoPanel } from '@/lib/supabase-data';
import { textoEstadoRemesa, type EstadoRemesa } from '@/lib/billing/remesa-ciclo';
import { formatEuro, hoyEnEstudio } from '@/lib/utils';
import { Toast, type MostrarToast, type ToastVariante } from '@/components/ui/toast';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const ETIQUETA_ORIGEN: Record<string, string> = { sistema: 'Tentare', registro_manual: 'Declarado por el estudio', fichero_banco: 'Fichero del banco' };

export function DialogoRemesasBanco({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const [datos, setDatos] = useState<{ remesas: RemesaPanel[]; eventos: EventoRemesaPanel[] } | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ mensaje: string; variant: ToastVariante } | null>(null);
  const showToast: MostrarToast = (mensaje, o) => setToast({ mensaje, variant: o?.variant ?? 'exito' });
  const [resumen, setResumen] = useState<ResumenBancoPanel | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try { setDatos(await dbLeerRemesas()); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'No se han podido leer las remesas.'); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial de datos remotos al abrir
  useEffect(() => { if (abierto) void cargar(); }, [abierto, cargar]);

  async function registrarEnvio(id: string) {
    setOcupado(true); setToast(null);
    const r = await dbRegistrarEnvioRemesa(id, hoyEnEstudio());
    if (r.ok) showToast('Anotado: lo has subido tú al banco. El banco todavía no lo ha confirmado.');
    else showToast(r.error ?? 'No se ha podido registrar.', { variant: 'error' });
    setOcupado(false);
    await cargar();
  }

  async function importar(file: File | undefined) {
    if (!file) return;
    setOcupado(true); setToast(null); setResumen(null);
    const r = await dbImportarFicheroBanco(await file.text());
    if (!r.ok) showToast(r.error ?? 'No se ha podido importar.', { variant: 'error' });
    else if (r.yaImportado) showToast('Este fichero ya estaba importado: no se ha cambiado nada.');
    else { setResumen(r.resumen ?? null); showToast('Fichero importado.'); }
    setOcupado(false);
    await cargar();
  }

  return (
    <Dialog open={abierto} onOpenChange={o => { if (!o && !ocupado) onCerrar(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle className="text-lg font-semibold text-foreground">Remesas y banco</DialogTitle></DialogHeader>
        <p className="text-[12.5px] text-muted-foreground">
          Tentare no está conectado a tu banco: no sabe si una remesa se ha subido ni si el banco la ha aceptado hasta que tú lo registras o importas el fichero que el banco te devuelve (informe de estado pain.002 o notificación de devoluciones camt.054, XML).
        </p>
        <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3 text-[13px] font-medium text-foreground hover:bg-muted">
          <Landmark size={15} aria-hidden /> Importar fichero del banco
          <input type="file" accept=".xml,text/xml,application/xml" className="sr-only" disabled={ocupado} onChange={e => { void importar(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {ocupado && <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Loader2 size={14} className="animate-spin" aria-hidden /> Trabajando…</p>}
        {toast && <Toast message={toast.mensaje} variant={toast.variant} onDismiss={() => setToast(null)} />}
        {resumen && (
          <div className="rounded-xl border border-border p-3 text-[12.5px]" aria-label="Resultado de la importación">
            <p className="font-semibold text-foreground">{resumen.tipo}: {resumen.lineas} línea(s) · {resumen.aplicadas} aplicada(s) · {resumen.yaAplicadas} ya aplicada(s) · {resumen.sinRecibo} sin recibo · {resumen.noAplicables} no aplicable(s){resumen.noReconocidas > 0 ? ` · ${resumen.noReconocidas} no reconocida(s)` : ''}</p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">{resumen.detalle.map((d, i) => <li key={i}>{d.endToEndId ?? '—'} · {d.resultado}: {d.efecto}</li>)}</ul>
          </div>
        )}
        {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
        {datos && datos.remesas.length === 0 && <p className="text-sm text-foreground">Todavía no hay ninguna remesa registrada.</p>}
        <ul className="space-y-3">
          {datos?.remesas.map(r => {
            const ev = datos.eventos.filter(e => e.remesa_id === r.id);
            return (
              <li key={r.id} data-remesa={r.id} className="rounded-xl border border-border p-3">
                <p className="text-[13.5px] font-medium text-foreground">{r.n_recibos} recibo(s) · {formatEuro(r.total_centimos / 100)} <span className="text-muted-foreground">· {r.mensaje_id}</span></p>
                <p className="text-[12.5px] text-foreground" data-estado={r.estado}>{textoEstadoRemesa(r.estado as EstadoRemesa)}</p>
                <ul className="mt-1 text-[12px] text-muted-foreground">
                  {ev.map((e, i) => <li key={i}>{e.estado} · {ETIQUETA_ORIGEN[e.origen] ?? e.origen} · {new Date(e.creado_en).toLocaleString('es-ES')}</li>)}
                </ul>
                {(r.estado === 'GENERADA' || r.estado === 'DESCARGADA') && (
                  <button type="button" disabled={ocupado} onClick={() => void registrarEnvio(r.id)}
                    className="mt-2 inline-flex min-h-9 items-center rounded-lg border border-border bg-card px-3 text-[12.5px] font-medium text-foreground hover:bg-muted disabled:opacity-60">
                    Ya la he subido al banco (registrar)
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
