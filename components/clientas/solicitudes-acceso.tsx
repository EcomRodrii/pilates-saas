'use client';

// «N personas piden entrar en su ficha»: quien dice que ya es cliente y su correo no está en ninguna. El estudio elige la
// ficha y confirma; no se ha creado ninguna otra. Solo el enlace personal deja la ficha elegida: el móvil y el nombre los
// ha tecleado quien pide, así que se enseñan como pista y la ficha la elige el estudio. Para confirmar hay que marcar que
// se ha comprobado por fuera. No pinta nada si no hay ninguna.

import { useCallback, useEffect, useState } from 'react';
import { UserRoundCheck } from 'lucide-react';
import { Aviso, Boton, Renglon, RenglonSelector, Tarjeta } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { accionAccesoFicha, fetchSolicitudesAcceso, type SolicitudAcceso, type SolicitudesAccesoDatos } from '@/lib/api-client';

const PISTA: Record<NonNullable<SolicitudAcceso['coincide']>, string> = {
  invitacion: 'Ha usado el enlace de esta ficha (un enlace se puede reenviar)',
  telefono: 'coincide el móvil que ha escrito',
  nombre: 'coincide el nombre que ha escrito',
  nombre_de_pila: 'coincide el nombre de pila',
};
const COMPROBADO = 'He comprobado que es esa persona (en el estudio o en el teléfono que ya teníamos).';

export function SolicitudesAcceso({ puede }: { puede: boolean }) {
  const movil = usePanelMovil();
  const [datos, setDatos] = useState<SolicitudesAccesoDatos | null>(null);
  const [elegida, setElegida] = useState<Record<string, string>>({});
  const [confirmando, setConfirmando] = useState<{ id: string; que: 'aprobar' | 'rechazar' } | null>(null);
  const [comprobado, setComprobado] = useState(false);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const poner = useCallback((d: SolicitudesAccesoDatos) => {
    setDatos(d);
    setElegida(Object.fromEntries(d.solicitudes.filter((s) => s.sugerida && s.coincide === 'invitacion').map((s) => [s.id, s.sugerida as string])));
  }, []);

  useEffect(() => {
    if (!puede) return;
    let vivo = true;
    void fetchSolicitudesAcceso().then((d) => { if (vivo) poner(d); });
    return () => { vivo = false; };
  }, [puede, poner]);

  if (!puede || !datos || datos.solicitudes.length === 0) return null;

  const n = datos.solicitudes.length;
  const titulo = n === 1 ? 'Una persona pide entrar en su ficha' : `${n} personas piden entrar en su ficha`;
  const explica = 'Dicen que ya son clientes. Quien confirmes entrará en la ficha que elijas: sus clases, sus pagos y sus datos.';
  const opciones = datos.candidatas.map((c) => ({ valor: c.id, texto: c.detalle ? `${c.nombre} · ${c.detalle}` : c.nombre }));
  const ficha = (id: string | undefined) => datos.candidatas.find((c) => c.id === id);
  const contacto = (s: SolicitudAcceso) => [s.email, s.telefono].filter(Boolean).join(' · ');
  /** El correo que tiene la ficha elegida, si es otro: confirmar lo sustituye. */
  const correoAnterior = (s: SolicitudAcceso) => {
    const e = ficha(elegida[s.id])?.email;
    return e && e.toLowerCase() !== s.email.toLowerCase() ? e : null;
  };
  function pista(s: SolicitudAcceso) {
    const anterior = correoAnterior(s);
    if (anterior) return `La ficha tiene ${anterior}. Al confirmar se sustituye por ${s.email}.`;
    if (!s.coincide || !s.sugerida) return '';
    if (s.coincide === 'invitacion') return elegida[s.id] === s.sugerida ? PISTA.invitacion : '';
    if (elegida[s.id]) return '';
    const posible = ficha(s.sugerida)?.nombre;
    return posible ? `Puede ser ${posible}: ${PISTA[s.coincide]}. Sin comprobar.` : '';
  }

  const empezar = (id: string, que: 'aprobar' | 'rechazar' | null) => {
    setComprobado(false);
    setConfirmando(que ? { id, que } : null);
  };
  const elegir = (id: string, socioId: string) => { setElegida((x) => ({ ...x, [id]: socioId })); empezar(id, null); };

  async function resolver(s: SolicitudAcceso, que: 'aprobar' | 'rechazar') {
    setOcupada(s.id); setError(null);
    const r = await accionAccesoFicha({ accion: que, id: s.id, socioId: elegida[s.id], confirmaCorreo: !!correoAnterior(s) });
    setOcupada(null); empezar(s.id, null);
    // Lo que ha cambiado entretanto (correo, ficha, otra persona del equipo) se ve al recargar la lista.
    if (!r.ok) { setError(r.error); if (r.codigo) void fetchSolicitudesAcceso().then(poner); return; }
    // Aprobar cambia el dueño de una ficha: se recarga el panel en vez de parchear listas.
    if (que === 'aprobar') window.location.reload();
    else setDatos((d) => d && { ...d, solicitudes: d.solicitudes.filter((x) => x.id !== s.id) });
  }

  const enConfirmacion = (s: SolicitudAcceso) => (confirmando?.id === s.id ? confirmando.que : null);
  const bloqueada = (s: SolicitudAcceso) => ocupada === s.id || (enConfirmacion(s) === 'aprobar' && !comprobado);
  const textoSi = (s: SolicitudAcceso) => (
    enConfirmacion(s) === 'rechazar' ? 'Sí, rechazar' : correoAnterior(s) ? 'Sustituir y confirmar' : 'Sí, es esa persona'
  );
  const casilla = (s: SolicitudAcceso) => enConfirmacion(s) === 'aprobar' && (
    <label className="mt-1.5 flex cursor-pointer items-start gap-2 text-[12.5px] leading-snug text-foreground">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={comprobado} onChange={(e) => setComprobado(e.target.checked)} />
      <span>{COMPROBADO}</span>
    </label>
  );

  if (movil) return (
    <Aviso tono="amarillo" aria-label={titulo} data-testid="solicitudes-acceso">
      <b>{titulo}.</b> {explica}
      {datos.solicitudes.map((s) => (
        <Tarjeta key={s.id}>
          {/* Un correo es una sola palabra: sin partirlo, en el teléfono se sale de la tarjeta y no se puede comprobar. */}
          <Renglon
            texto={<span className="[overflow-wrap:anywhere]">{s.nombre || s.email}</span>}
            nota={<span className="[overflow-wrap:anywhere]">{contacto(s)}{pista(s) && ` · ${pista(s)}`}</span>}
          />
          <RenglonSelector texto="Su ficha" vacio="Elige…" valor={elegida[s.id] ?? ''} opciones={opciones} alCambiar={(v) => elegir(s.id, v)} />
          {enConfirmacion(s) === 'aprobar' && (
            <div className="px-4 pt-1">
              {/* El selector corta el nombre y el contacto: antes de confirmar se leen enteros, que puede haber dos iguales. */}
              <p className="text-[13px] leading-snug text-foreground [overflow-wrap:anywhere]">
                Entrará en la ficha de {opciones.find((o) => o.valor === elegida[s.id])?.texto}.
              </p>
              {casilla(s)}
            </div>
          )}
          <div className="mv-botones mv-dentro">
            {enConfirmacion(s)
              ? <><Boton onClick={() => empezar(s.id, null)}>No</Boton><Boton tono="negro" disabled={bloqueada(s)} onClick={() => void resolver(s, enConfirmacion(s)!)}>{textoSi(s)}</Boton></>
              : <><Boton onClick={() => empezar(s.id, 'rechazar')}>Rechazar</Boton><Boton tono="negro" disabled={!elegida[s.id]} onClick={() => empezar(s.id, 'aprobar')}>Confirmar</Boton></>}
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
                    <p className="text-[13px] font-semibold text-foreground [overflow-wrap:anywhere]">{s.nombre || s.email}</p>
                    <p className="text-[12px] text-muted-foreground [overflow-wrap:anywhere]">{contacto(s)}</p>
                  </div>
                  <select
                    aria-label={`Ficha de ${s.nombre || s.email}`}
                    value={elegida[s.id] ?? ''}
                    onChange={(e) => elegir(s.id, e.target.value)}
                    className="h-8 min-w-0 flex-1 rounded-[10px] bg-card px-2 text-[13px] shadow-[0_0_0_1px_var(--input)]"
                  >
                    <option value="">Elige su ficha…</option>
                    {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
                  </select>
                  {enConfirmacion(s) ? (
                    <span className="flex gap-1.5">
                      <button type="button" disabled={bloqueada(s)} onClick={() => void resolver(s, enConfirmacion(s)!)} className="h-8 rounded-[10px] bg-primary px-3 text-[13px] font-medium text-primary-foreground disabled:opacity-40">
                        {textoSi(s)}
                      </button>
                      <button type="button" onClick={() => empezar(s.id, null)} className="h-8 rounded-[10px] px-3 text-[13px] text-muted-foreground">No</button>
                    </span>
                  ) : (
                    <span className="flex gap-1.5">
                      <button type="button" disabled={!elegida[s.id]} onClick={() => empezar(s.id, 'aprobar')} className="h-8 rounded-[10px] bg-card px-3 text-[13px] font-medium shadow-[0_0_0_1px_var(--input)] disabled:opacity-40">
                        Confirmar
                      </button>
                      <button type="button" onClick={() => empezar(s.id, 'rechazar')} className="h-8 rounded-[10px] px-3 text-[13px] text-muted-foreground">Rechazar</button>
                    </span>
                  )}
                </div>
                {pista(s) && <p className="mt-1 text-[12px] text-muted-foreground">{pista(s)}</p>}
                {casilla(s)}
              </li>
            ))}
          </ul>
          {error && <p role="alert" className="mt-2 text-[12.5px] text-destructive">{error}</p>}
        </div>
      </div>
    </section>
  );
}
