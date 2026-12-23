'use client';

// Reseñas de Tentare: a cuántos titulares se ha invitado, qué han hecho y qué se ve publicado de verdad.

import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Loader2 } from 'lucide-react';
import { apuntarRecuentoResenas, fetchReviewBoost, SinAcceso } from '@/lib/interno/client';
import type { ResumenPlataforma, ResumenResenas } from '@/lib/interno/review-boost';

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const campo = 'min-h-10 rounded-xl border border-border bg-background px-3 text-[13px] text-foreground';

function Cifra({ titulo, valor, pie }: { titulo: string; valor: number; pie?: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card px-3.5 py-3">
      <p className="text-[12px] font-semibold text-muted-foreground">{titulo}</p>
      <p className="mt-1 text-[22px] font-bold leading-none tabular-nums text-foreground">{valor}</p>
      {pie && <p className="mt-1.5 text-[11.5px] leading-snug text-muted-foreground">{pie}</p>}
    </div>
  );
}

function Recuento({ p, onGuardado }: { p: ResumenPlataforma; onGuardado: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [total, setTotal] = useState('');
  const [nota, setNota] = useState('');
  const [url, setUrl] = useState(p.publicadas?.evidenciaUrl ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!abierto) {
    return (
      <button type="button" onClick={() => setAbierto(true)} className="min-h-9 text-[12.5px] font-semibold text-foreground underline-offset-2 hover:underline">
        Apuntar las publicadas
      </button>
    );
  }
  async function guardar() {
    setGuardando(true); setError(null);
    try {
      await apuntarRecuentoResenas({
        plataforma: p.id, total: total.trim() === '' ? null : Number(total),
        nota: nota.trim() === '' ? null : Number(nota.replace(',', '.')), evidenciaUrl: url,
      });
      setAbierto(false); setTotal(''); setNota(''); onGuardado();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido guardar.');
    } finally { setGuardando(false); }
  }
  return (
    <form className="mt-1 flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); void guardar(); }}>
      <input className={`${campo} w-28`} inputMode="numeric" value={total} onChange={e => setTotal(e.target.value)} placeholder="Reseñas" aria-label={`Reseñas publicadas en ${p.nombre}`} />
      <input className={`${campo} w-24`} inputMode="decimal" value={nota} onChange={e => setNota(e.target.value)} placeholder="Nota" aria-label={`Nota media en ${p.nombre}`} />
      <input className={`${campo} min-w-0 flex-1 basis-56`} type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="Enlace donde se ven" aria-label={`Enlace de ${p.nombre} donde se ven`} />
      <button type="submit" disabled={guardando} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand px-3.5 text-[13px] font-bold text-brand-foreground disabled:opacity-50">
        {guardando && <Loader2 className="size-3.5 animate-spin" aria-hidden />} Guardar
      </button>
      {error && <p role="alert" className="basis-full text-[12.5px] text-destructive">{error}</p>}
    </form>
  );
}

export function ResenasTentareSeccion() {
  const [r, setR] = useState<ResumenResenas | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try { setR(await fetchReviewBoost()); setError(null); }
    catch (e) {
      // Sin `growth.read` esta sección simplemente no está (el resto de la pantalla es de otro permiso).
      if (e instanceof SinAcceso) return;
      setError(e instanceof Error ? e.message : 'No se han podido leer las cifras de reseñas.');
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void cargar(); }, [cargar]);

  if (!r && !error) return null;
  const e = r?.estados;
  return (
    <section aria-labelledby="resenas-tentare" data-testid="resenas-tentare">
      <h2 id="resenas-tentare" className="text-[13px] font-bold text-foreground">Reseñas de Tentare</h2>
      <p className="mb-2 mt-0.5 text-[12px] text-muted-foreground">
        Titulares, una sola vez cada uno. Sin demos ni equipo de Tentare. Se les invita por uso, nunca por su nota.
      </p>
      {error && <p role="alert" className="text-[12.5px] text-destructive">{error}</p>}
      {r && e && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            <Cifra titulo="Elegibles" valor={r.elegibles} pie={`${e.POR_MOSTRAR} aún no la ${e.POR_MOSTRAR === 1 ? 'ha' : 'han'} visto`} />
            <Cifra titulo="Invitaciones vistas" valor={r.mostradas} pie={`${r.recordatorios} con recordatorio · ${e.ESPERA_RECORDATORIO} a la espera`} />
            <Cifra titulo="Han abierto un sitio" valor={r.clicsInvitacion} pie="Desde la invitación. No son reseñas publicadas." />
            <Cifra titulo="A la vista ahora" valor={e.A_LA_VISTA} />
            <Cifra titulo="Ignoradas" valor={e.IGNORADA} pie="Vieron el recordatorio y no respondieron" />
            <Cifra titulo="«Ahora no» al recordatorio" valor={e.RECHAZADA} pie="No se les vuelve a pedir" />
            <Cifra titulo="«No volver a preguntar»" valor={e.BAJA} />
          </div>

          <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
            {r.plataformas.map(p => (
              <li key={p.id} data-testid={`resenas-${p.id}`} className="flex flex-col gap-1 px-4 py-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="text-[13.5px] font-semibold text-foreground">{p.nombre}</span>
                  <span className={p.activa ? 'text-[12px] text-success' : 'text-[12px] text-muted-foreground'}>{p.activa ? 'Se ofrece' : 'Oculta'}</span>
                  <span className="ml-auto text-[12.5px] tabular-nums text-muted-foreground">
                    Clics: {p.clicsInvitacion} invitación · {p.clicsAyuda} Ayuda
                  </span>
                </div>
                <p className="text-[12.5px] text-foreground">
                  {p.publicadas ? (
                    <>
                      <strong>{p.publicadas.total} {p.publicadas.total === 1 ? 'publicada' : 'publicadas'}</strong>
                      {p.publicadas.nota !== null && ` · ${p.publicadas.nota.toLocaleString('es-ES')}/5`}
                      {p.publicadas.desdeElPrimero !== null && ` · ${p.publicadas.desdeElPrimero >= 0 ? '+' : ''}${p.publicadas.desdeElPrimero} desde el primer recuento`}
                      {' · '}visto el {fecha(p.publicadas.comprobadoEn)}{' '}
                      <a href={p.publicadas.evidenciaUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-semibold underline-offset-2 hover:underline">
                        Ver <ArrowUpRight size={12} aria-hidden />
                      </a>
                    </>
                  ) : p.admiteRecuento ? 'Publicadas: sin comprobar' : null}
                </p>
                <p className="text-[12px] leading-snug text-muted-foreground">{p.diagnostico}</p>
                {p.admiteRecuento && <Recuento p={p} onGuardado={() => void cargar()} />}
              </li>
            ))}
          </ul>

          <p className="text-[12px] text-muted-foreground">
            Aparte: {r.opinionPrivada.total} opiniones privadas ({r.opinionPrivada.bajas} de 1-3★ y {r.opinionPrivada.altas} de 4-5★)
            {' '}y {r.descuentosAntiguos.concedidos} descuentos antiguos, {r.descuentosAntiguos.canjeados} canjeados. Ya no se conceden.
          </p>
        </div>
      )}
    </section>
  );
}
