'use client';

// ─────────────────────────────────────────────────────────────────────────────
// «N clientes han entrado con una ficha nueva». Pasa cuando el estudio importó a sus clientes sin correo: al entrar en la
// app con el suyo no hay ficha que casar y nace una vacía, sin su plan ni su plaza. Aquí se unen con la del estudio.
// La sugerencia sale del nombre (lib/clientas/sugerir-union.ts) pero SIEMPRE la confirma una persona: unir mal le da el plan
// de una clienta a otra. No pinta nada si no hay ninguna.
// ─────────────────────────────────────────────────────────────────────────────

import { Aviso, Boton, Renglon, RenglonSelector, Tarjeta } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import { fetchFichasPorUnir, unirFichasClienta, type FichaPorUnir } from '@/lib/api-client';
import { SolicitudesAcceso } from '@/components/clientas/solicitudes-acceso';

/** Lo que el estudio tiene que resolver sobre quién entra en qué ficha: primero las solicitudes, luego las ya duplicadas. */
export function FichasPorUnir({ puede }: { puede: boolean }) {
  return <><SolicitudesAcceso puede={puede} /><FichasDuplicadas puede={puede} /></>;
}

function FichasDuplicadas({ puede }: { puede: boolean }) {
  const movil = usePanelMovil();
  const [datos, setDatos] = useState<{ nuevas: FichaPorUnir[]; candidatas: { id: string; nombre: string }[] } | null>(null);
  const [elegida, setElegida] = useState<Record<string, string>>({});
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!puede) return;
    let vivo = true;
    void fetchFichasPorUnir().then(d => {
      if (!vivo) return;
      setDatos(d);
      setElegida(Object.fromEntries(d.nuevas.filter(n => n.sugerido).map(n => [n.id, n.sugerido as string])));
    });
    return () => { vivo = false; };
  }, [puede]);

  if (!puede || !datos || datos.nuevas.length === 0) return null;

  async function unir(nuevaId: string) {
    const destino = elegida[nuevaId];
    if (!destino) return;
    setOcupada(nuevaId); setError(null);
    const r = await unirFichasClienta(nuevaId, destino);
    setOcupada(null); setConfirmando(null);
    if (!r.ok) { setError(r.error); return; }
    // Las dos fichas cambian de sitio y de dueña: se recarga el panel entero en vez de parchear listas.
    window.location.reload();
  }

  if (movil) return (
    <Aviso tono="amarillo" aria-label="Clientes con una ficha nueva" data-testid="fichas-por-unir">
      <b>{datos.nuevas.length === 1 ? 'Un cliente ha entrado con una ficha nueva.' : `${datos.nuevas.length} clientes han entrado con una ficha nueva.`}</b> Tu ficha no tenía su correo, así que se ha creado otra vacía y no ven su plan ni su plaza. Únelas: la tuya se queda con su correo y todo lo que ya tenía.
      {datos.nuevas.map(n => (
        <Tarjeta key={n.id}>
          <Renglon texto={n.nombre} nota={<>{n.email}{n.seguridad === 'media' && elegida[n.id] === n.sugerido && ' · coincide el nombre de pila'}</>} />
          <RenglonSelector texto="Su ficha" vacio="Elige…" valor={elegida[n.id] ?? ''} opciones={datos.candidatas.map(c => ({ valor: c.id, texto: c.nombre }))} alCambiar={v => { setElegida(x => ({ ...x, [n.id]: v })); setConfirmando(null); }} />
          <div className="mv-botones mv-dentro">
            {confirmando === n.id
              ? <><Boton onClick={() => setConfirmando(null)}>No</Boton><Boton tono="negro" disabled={ocupada === n.id} onClick={() => void unir(n.id)}>{ocupada === n.id ? 'Uniendo…' : 'Sí, unir'}</Boton></>
              : <Boton disabled={!elegida[n.id]} onClick={() => setConfirmando(n.id)}>Unir</Boton>}
          </div>
        </Tarjeta>
      ))}
      {error && <p role="alert" className="mv-mal">{error}</p>}
    </Aviso>
  );

  return (
    <section data-testid="fichas-por-unir" aria-label="Clientes con una ficha nueva" className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-3">
      <div className="flex items-start gap-3">
        <Link2 size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold leading-snug text-foreground">
            {datos.nuevas.length === 1 ? 'Un cliente ha entrado con una ficha nueva' : `${datos.nuevas.length} clientes han entrado con una ficha nueva`}
          </p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground text-pretty">
            Tu ficha no tenía su correo, así que se ha creado otra vacía y no ven su plan ni su plaza. Únelas: la ficha tuya se queda con su correo y todo lo que ya tenía.
          </p>
          <ul className="mt-2 space-y-2">
            {datos.nuevas.map(n => (
              <li key={n.id} className="flex flex-col gap-1.5 rounded-lg bg-card p-2.5 sm:flex-row sm:items-center">
                <div className="min-w-0 sm:w-56">
                  <p className="truncate text-[13px] font-semibold text-foreground">{n.nombre}</p>
                  <p className="truncate text-[12px] text-muted-foreground">{n.email}</p>
                </div>
                <select
                  aria-label={`Ficha de tu estudio para ${n.nombre}`}
                  value={elegida[n.id] ?? ''}
                  onChange={e => { setElegida(x => ({ ...x, [n.id]: e.target.value })); setConfirmando(null); }}
                  className="h-8 min-w-0 flex-1 rounded-[10px] bg-card px-2 text-[13px] shadow-[0_0_0_1px_var(--input)]"
                >
                  <option value="">Elige su ficha…</option>
                  {datos.candidatas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
                {n.seguridad === 'media' && elegida[n.id] === n.sugerido && (
                  <span className="text-[12px] text-muted-foreground">Coincide el nombre de pila</span>
                )}
                {confirmando === n.id ? (
                  <span className="flex gap-1.5">
                    <button type="button" disabled={ocupada === n.id} onClick={() => void unir(n.id)} className="h-8 rounded-[10px] bg-primary px-3 text-[13px] font-medium text-primary-foreground disabled:opacity-50">
                      {ocupada === n.id ? 'Uniendo…' : 'Sí, unir'}
                    </button>
                    <button type="button" onClick={() => setConfirmando(null)} className="h-8 rounded-[10px] px-3 text-[13px] text-muted-foreground">No</button>
                  </span>
                ) : (
                  <button type="button" disabled={!elegida[n.id]} onClick={() => setConfirmando(n.id)} className="h-8 rounded-[10px] bg-card px-3 text-[13px] font-medium shadow-[0_0_0_1px_var(--input)] disabled:opacity-50">
                    Unir
                  </button>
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
