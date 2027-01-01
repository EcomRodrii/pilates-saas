'use client';

// «N personas piden entrar en su ficha»: quien dice que ya es cliente y su correo no está en ninguna. El estudio elige la
// ficha y confirma; no se ha creado ninguna otra. La propuesta (enlace, móvil o nombre) nunca confirma sola. No pinta nada
// si no hay ninguna.

import { useEffect, useState } from 'react';
import { UserRoundCheck } from 'lucide-react';
import { Aviso, Boton, Renglon, RenglonSelector, Tarjeta } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { accionAccesoFicha, fetchSolicitudesAcceso, type SolicitudAcceso, type SolicitudesAccesoDatos } from '@/lib/api-client';

const PISTA: Record<NonNullable<SolicitudAcceso['coincide']>, string> = {
  invitacion: 'Ha usado el enlace de esta ficha',
  telefono: 'Coincide el móvil que ha escrito',
  nombre: 'Coincide el nombre',
  nombre_de_pila: 'Coincide el nombre de pila',
};

export function SolicitudesAcceso({ puede }: { puede: boolean }) {
  const movil = usePanelMovil();
  const [datos, setDatos] = useState<SolicitudesAccesoDatos | null>(null);
  const [elegida, setElegida] = useState<Record<string, string>>({});
  const [confirmando, setConfirmando] = useState<{ id: string; que: 'aprobar' | 'rechazar' } | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!puede) return;
    let vivo = true;
    void fetchSolicitudesAcceso().then((d) => {
      if (!vivo) return;
      setDatos(d);
      setElegida(Object.fromEntries(d.solicitudes.filter((s) => s.sugerida).map((s) => [s.id, s.sugerida as string])));
    });
    return () => { vivo = false; };
  }, [puede]);

  if (!puede || !datos || datos.solicitudes.length === 0) return null;

  const n = datos.solicitudes.length;
  const titulo = n === 1 ? 'Una persona pide entrar en su ficha' : `${n} personas piden entrar en su ficha`;
  const explica = 'Dicen que ya son clientes. Confirma solo si sabes que es quien dice: verá el plan, los pagos y las clases de la ficha que elijas.';
  const opciones = datos.candidatas.map((c) => ({ valor: c.id, texto: c.detalle ? `${c.nombre} · ${c.detalle}` : c.nombre }));
  const pista = (s: SolicitudAcceso) => (s.coincide && elegida[s.id] === s.sugerida ? PISTA[s.coincide] : '');
  const contacto = (s: SolicitudAcceso) => [s.email, s.telefono].filter(Boolean).join(' · ');

  async function resolver(s: SolicitudAcceso, que: 'aprobar' | 'rechazar') {
    setOcupada(s.id); setError(null);
    const r = await accionAccesoFicha({ accion: que, id: s.id, socioId: elegida[s.id] });
    setOcupada(null); setConfirmando(null);
    if (!r.ok) { setError(r.error); return; }
    // Aprobar cambia el dueño de una ficha: se recarga el panel en vez de parchear listas.
    if (que === 'aprobar') window.location.reload();
    else setDatos((d) => d && { ...d, solicitudes: d.solicitudes.filter((x) => x.id !== s.id) });
  }

  const enConfirmacion = (s: SolicitudAcceso) => (confirmando?.id === s.id ? confirmando.que : null);

  if (movil) return (
    <Aviso tono="amarillo" aria-label={titulo} data-testid="solicitudes-acceso">
      <b>{titulo}.</b> {explica}
      {datos.solicitudes.map((s) => (
        <Tarjeta key={s.id}>
          <Renglon texto={s.nombre || s.email} nota={<>{contacto(s)}{pista(s) && ` · ${pista(s)}`}</>} />
          <RenglonSelector texto="Su ficha" vacio="Elige…" valor={elegida[s.id] ?? ''} opciones={opciones} alCambiar={(v) => { setElegida((x) => ({ ...x, [s.id]: v })); setConfirmando(null); }} />
          <div className="mv-botones mv-dentro">
            {enConfirmacion(s)
              ? <><Boton onClick={() => setConfirmando(null)}>No</Boton><Boton tono="negro" disabled={ocupada === s.id} onClick={() => void resolver(s, enConfirmacion(s)!)}>{enConfirmacion(s) === 'aprobar' ? 'Sí, es esa persona' : 'Sí, rechazar'}</Boton></>
              : <><Boton onClick={() => setConfirmando({ id: s.id, que: 'rechazar' })}>Rechazar</Boton><Boton tono="negro" disabled={!elegida[s.id]} onClick={() => setConfirmando({ id: s.id, que: 'aprobar' })}>Confirmar</Boton></>}
          </div>
        </Tarjeta>
      ))}
      {error && <p role="alert" className="mv-mal">{error}</p>}
    </Aviso>
  );

  return (
    <section data-testid="solicitudes-acceso" aria-label={titulo} className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3">
      <div className="flex items-start gap-3">
        <UserRoundCheck size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold leading-snug text-foreground">{titulo}</p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground text-pretty">{explica}</p>
          <ul className="mt-2 space-y-2">
            {datos.solicitudes.map((s) => (
              <li key={s.id} className="rounded-lg bg-card p-2.5">
                <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <div className="min-w-0 sm:w-56">
                    <p className="truncate text-[13px] font-semibold text-foreground">{s.nombre || s.email}</p>
                    <p className="truncate text-[12px] text-muted-foreground">{contacto(s)}</p>
                  </div>
                  <select
                    aria-label={`Ficha de ${s.nombre || s.email}`}
                    value={elegida[s.id] ?? ''}
                    onChange={(e) => { setElegida((x) => ({ ...x, [s.id]: e.target.value })); setConfirmando(null); }}
                    className="h-8 min-w-0 flex-1 rounded-[10px] bg-card px-2 text-[13px] shadow-[0_0_0_1px_var(--input)]"
                  >
                    <option value="">Elige su ficha…</option>
                    {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
                  </select>
                  {enConfirmacion(s) ? (
                    <span className="flex gap-1.5">
                      <button type="button" disabled={ocupada === s.id} onClick={() => void resolver(s, enConfirmacion(s)!)} className="h-8 rounded-[10px] bg-primary px-3 text-[13px] font-medium text-primary-foreground disabled:opacity-40">
                        {enConfirmacion(s) === 'aprobar' ? 'Sí, es esa persona' : 'Sí, rechazar'}
                      </button>
                      <button type="button" onClick={() => setConfirmando(null)} className="h-8 rounded-[10px] px-3 text-[13px] text-muted-foreground">No</button>
                    </span>
                  ) : (
                    <span className="flex gap-1.5">
                      <button type="button" disabled={!elegida[s.id]} onClick={() => setConfirmando({ id: s.id, que: 'aprobar' })} className="h-8 rounded-[10px] bg-card px-3 text-[13px] font-medium shadow-[0_0_0_1px_var(--input)] disabled:opacity-40">
                        Confirmar
                      </button>
                      <button type="button" onClick={() => setConfirmando({ id: s.id, que: 'rechazar' })} className="h-8 rounded-[10px] px-3 text-[13px] text-muted-foreground">Rechazar</button>
                    </span>
                  )}
                </div>
                {(pista(s) || enConfirmacion(s) === 'aprobar') && (
                  <p className="mt-1 text-[12px] text-muted-foreground">
                    {enConfirmacion(s) === 'aprobar' ? `La ficha pasará a tener el correo ${s.email}.` : pista(s)}
                  </p>
                )}
              </li>
            ))}
          </ul>
          {error && <p role="alert" className="mt-2 text-[12.5px] text-destructive">{error}</p>}
        </div>
      </div>
    </section>
  );
}
