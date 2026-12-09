'use client';

import { useCallback, useEffect, useState } from 'react';
import { cambiarMinutosAntes, cargarDirectos, guardarDirecto, quitarDirecto, type ClaseConDirecto } from '@/lib/ondemand/panel';
import { leerEnlaceDirecto } from '@/lib/ondemand/enlaces';

// Clases en directo: a una clase del calendario se le pega el enlace de YouTube Live, Google Meet o Zoom. Solo lo ven las
// alumnas con plaza confirmada, desde unos minutos antes de empezar y hasta que acaba (lo decide el servidor).
const NOMBRE = { youtube: 'YouTube', meet: 'Google Meet', zoom: 'Zoom' } as const;

const cuando = (iso: string) => new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(new Date(iso));

export function DirectosPanel({ studioId, mostrarError, mostrarOk }: { studioId: string; mostrarError: (m: string) => void; mostrarOk: (m: string) => void }) {
  const [clases, setClases] = useState<ClaseConDirecto[] | null>(null);
  const [minutos, setMinutos] = useState('10');
  const [fallo, setFallo] = useState<string | null>(null);
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [ocupada, setOcupada] = useState<string | null>(null);

  const recargar = useCallback(async () => {
    const r = await cargarDirectos(studioId);
    if (!r.ok) { setFallo(r.error); return; }
    setFallo(null); setClases(r.datos.clases); setMinutos(String(r.datos.minutosAntes));
  }, [studioId]);
  useEffect(() => {
    let vivo = true;
    void cargarDirectos(studioId).then((r) => {
      if (!vivo) return;
      if (!r.ok) { setFallo(r.error); return; }
      setFallo(null); setClases(r.datos.clases); setMinutos(String(r.datos.minutosAntes));
    });
    return () => { vivo = false; };
  }, [studioId]);

  async function guardar(c: ClaseConDirecto) {
    setOcupada(c.id);
    const r = await guardarDirecto(studioId, c.id, textos[c.id] ?? '');
    setOcupada(null);
    if (!r.ok) { mostrarError(r.error); return; }
    mostrarOk('Enlace guardado'); setTextos((t) => ({ ...t, [c.id]: '' })); await recargar();
  }
  async function quitar(c: ClaseConDirecto) {
    setOcupada(c.id);
    const r = await quitarDirecto(studioId, c.id);
    setOcupada(null);
    if (!r.ok) { mostrarError(r.error); return; }
    mostrarOk('Enlace quitado'); await recargar();
  }
  async function guardarMinutos() {
    const r = await cambiarMinutosAntes(studioId, Number(minutos));
    if (!r.ok) { mostrarError(r.error); return; }
    mostrarOk('Guardado');
  }

  return (
    <section aria-labelledby="od-directos" className="space-y-3">
      <div>
        <h2 id="od-directos" className="text-base font-semibold">Clases en directo</h2>
        <p className="mt-1 text-sm text-muted-foreground">Pega el enlace de YouTube, Google Meet o Zoom en una clase del calendario. Solo entran tus clientes con plaza, a partir de unos minutos antes de empezar.</p>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <label htmlFor="od-minutos">Abrir la entrada</label>
        <input id="od-minutos" type="number" min={0} max={120} value={minutos} onChange={(e) => setMinutos(e.target.value)} onBlur={() => void guardarMinutos()} className="w-16 rounded-lg border border-border bg-background px-2 py-1" />
        <span>minutos antes</span>
      </div>
      {fallo && <p role="alert" className="text-sm text-destructive">{fallo}</p>}
      {clases && clases.length === 0 && <p className="text-sm text-muted-foreground">No hay clases en los próximos 21 días.</p>}
      <ul className="divide-y divide-border rounded-xl border border-border">
        {(clases ?? []).map((c) => {
          const actual = c.url ? leerEnlaceDirecto(c.url) : null;
          const escrito = textos[c.id] ?? '';
          return (
            <li key={c.id} className="space-y-2 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 truncate font-medium">{c.titulo} <span className="font-normal text-muted-foreground">· {cuando(c.inicio)}</span></p>
                {actual && <span className="shrink-0 text-sm text-muted-foreground">Con enlace de {NOMBRE[actual.proveedor]}</span>}
              </div>
              <div className="flex gap-2">
                <input aria-label={`Enlace de ${c.titulo}, ${cuando(c.inicio)}`} value={escrito} onChange={(e) => setTextos((t) => ({ ...t, [c.id]: e.target.value }))} placeholder={c.url ? 'Cambiar el enlace' : 'Pega el enlace de la clase'} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-sm" />
                <button type="button" disabled={!escrito.trim() || ocupada === c.id} onClick={() => void guardar(c)} className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">Guardar</button>
                {c.url && <button type="button" disabled={ocupada === c.id} onClick={() => void quitar(c)} className="rounded-lg border border-border px-3 py-1.5 text-sm">Quitar</button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
