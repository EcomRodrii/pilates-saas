'use client';

// Lista de solicitudes RGPD PENDIENTES en Clientas, ordenadas por plazo.
//
// La solicitud se atiende en la ficha de la clienta (DerechosRgpdFicha), que es
// adonde lleva el aviso. Esta lista existe para que ninguna se pierda si nadie
// abrió el aviso, y cubre el único hueco que la ficha no puede: una clienta ya
// suprimida no tiene ficha, así que su solicitud se cierra desde aquí.
//
// Sin solicitudes no pinta nada; si no carga, lo dice.

import { Aviso, Renglon, Tarjeta } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { cerrarSolicitudDerechos, ejecutarSupresionSocia, listarSolicitudesDerechos, type SolicitudConSocia } from '@/lib/socios/derechos-cliente';
import { useRol, puedeBorrarDatosClienta } from '@/lib/permisos';
import { etiquetaTipoSolicitud, textoPlazo } from '@/lib/socios/solicitudes-derechos';

export function SolicitudesDerechosPendientes() {
  const borraDatos = puedeBorrarDatosClienta(useRol());
  const [solicitudes, setSolicitudes] = useState<SolicitudConSocia[] | null>(null);
  const movil = usePanelMovil();
  const [error, setError] = useState(false);
  const [ahoraMs, setAhoraMs] = useState(0);
  const [cerrando, setCerrando] = useState<string | null>(null);
  const [errorCierre, setErrorCierre] = useState<string | null>(null);

  // La solicitud de una clienta ya borrada que no se puede cerrar sin más: qué falta y, si procede, constancia.
  const [revision, setRevision] = useState<{ id: string; porRevisar: string[] | null; admite: boolean; nota: string } | null>(null);

  const cargar = useCallback(async () => {
    const r = await listarSolicitudesDerechos();
    setAhoraMs(Date.now());
    if (!r) { setError(true); return; }
    setError(false);
    setSolicitudes(r.solicitudes);
  }, []);

  // setState tras await, no en cascada — falso positivo del lint (mismo patrón que app/interno/layout.tsx).
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void cargar(); }, [cargar]);

  async function marcarResuelta(s: SolicitudConSocia) {
    if (cerrando) return;
    setCerrando(s.id);
    setErrorCierre(null);
    const r = await cerrarSolicitudDerechos(s.id, 'resolver');
    setCerrando(null);
    if (!r.ok) {
      setErrorCierre(r.error);
      setRevision({ id: s.id, porRevisar: null, admite: !!r.admiteConstancia, nota: '' });
      return;
    }
    await cargar();
  }

  async function volverAComprobar(s: SolicitudConSocia) {
    if (cerrando || !revision) return;
    setCerrando(s.id);
    setErrorCierre(null);
    const r = await ejecutarSupresionSocia(s.socioId);
    setCerrando(null);
    if (!r.ok) { setErrorCierre(r.error); return; }
    if (!r.aviso) { setRevision(null); await marcarResuelta(s); return; }
    // Tras la pasada nueva puede que ya admita constancia: lo dice el servidor al intentar cerrarla.
    const c = await cerrarSolicitudDerechos(s.id, 'resolver');
    if (c.ok) { setRevision(null); await cargar(); return; }
    setErrorCierre(r.aviso);
    setRevision({ ...revision, porRevisar: r.porRevisar ?? [], admite: !!c.admiteConstancia });
  }

  async function cerrarConConstancia() {
    if (cerrando || !revision) return;
    setCerrando(revision.id);
    setErrorCierre(null);
    const r = await cerrarSolicitudDerechos(revision.id, 'resolver', revision.nota, true);
    setCerrando(null);
    if (!r.ok) { setErrorCierre(r.error); return; }
    setRevision(null);
    await cargar();
  }

  if (error) {
    return <p className="text-[12px] text-destructive">No se han podido cargar las solicitudes sobre datos personales.</p>;
  }
  if (!solicitudes || solicitudes.length === 0) return null;

  const ahora = new Date(ahoraMs);
  if (movil) return (
    <Aviso tono="amarillo" aria-label="Solicitudes sobre datos personales">
      <b>{solicitudes.length === 1 ? '1 solicitud sobre datos personales.' : `${solicitudes.length} solicitudes sobre datos personales.`}</b> Las piden los clientes desde su app. Hay que responder dentro del plazo.
      {errorCierre && <p role="alert" className="mv-mal">{errorCierre}</p>}
      <Tarjeta rayas>
        {solicitudes.map(s => {
          const texto = `${s.socia?.nombre || 'Cliente'} · ${etiquetaTipoSolicitud(s.tipo)}`;
          return s.socia?.suprimida
            ? <Renglon key={s.id} texto={texto} nota={<>{textoPlazo(s.plazoHasta, ahora)}<br />{cerrando === s.id ? 'Cerrando…' : 'Sus datos ya se eliminaron: marcar como atendida'}</>} alPulsar={() => void marcarResuelta(s)} />
            : <Renglon key={s.id} texto={texto} nota={<>{textoPlazo(s.plazoHasta, ahora)}<br />Atender en su ficha</>} href={`/clientas/${s.socioId}`} />;
        })}
      </Tarjeta>
    </Aviso>
  );
  return (
    <section
      className="rounded-xl p-4"
      style={{ backgroundColor: 'color-mix(in srgb, var(--warning) 10%, var(--card))', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)' }}
    >
      <div className="flex items-center gap-2 mb-2">
        <ShieldAlert size={15} style={{ color: 'var(--warning)' }} />
        <h2 className="text-[13px] font-bold text-foreground">
          {solicitudes.length === 1 ? '1 solicitud sobre datos personales' : `${solicitudes.length} solicitudes sobre datos personales`}
        </h2>
      </div>
      <p className="text-[12px] text-muted-foreground mb-3">Las piden los clientes desde su app. Hay que responder dentro del plazo.</p>
      {errorCierre && <p className="text-[12px] text-destructive mb-2">{errorCierre}</p>}
      <ul className="space-y-2">
        {solicitudes.map(s => (
          <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border rounded-lg px-3 py-2">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-foreground truncate">
                {s.socia?.nombre || 'Cliente'} · {etiquetaTipoSolicitud(s.tipo)}
              </p>
              <p className="text-[11px] text-muted-foreground">{textoPlazo(s.plazoHasta, ahora)}</p>
            </div>
            {s.socia?.suprimida ? (
              <button
                onClick={() => void marcarResuelta(s)}
                disabled={cerrando !== null}
                className="px-3 py-1.5 rounded-lg text-[12px] font-semibold border border-border hover:bg-muted disabled:opacity-50"
              >
                {cerrando === s.id ? 'Cerrando…' : 'Sus datos ya se eliminaron: marcar como atendida'}
              </button>
            ) : (
              <Link href={`/clientas/${s.socioId}`} className="px-3 py-1.5 rounded-lg text-[12px] font-semibold border border-border hover:bg-muted">
                Atender en su ficha
              </Link>
            )}
            {revision?.id === s.id && (
              <div className="w-full space-y-2 border-t border-border pt-2 text-[12px] text-muted-foreground">
                <p>{borraDatos
                  ? 'Revisa en Stripe lo que quede (Clientes y Pagos), borra allí lo que sea suyo y vuelve a comprobar.'
                  : 'Esto lo tiene que terminar la propietaria del estudio.'}</p>
                {revision.porRevisar && <ul className="list-disc pl-4">{revision.porRevisar.map((t) => <li key={t}>{t}</li>)}</ul>}
                {borraDatos && (
                  <button onClick={() => void volverAComprobar(s)} disabled={cerrando !== null}
                    className="px-3 py-1.5 rounded-lg font-semibold border border-border hover:bg-muted disabled:opacity-50">
                    Volver a comprobar
                  </button>
                )}
                {revision.admite && (
                  <>
                    <textarea value={revision.nota} onChange={(e) => setRevision({ ...revision, nota: e.target.value })}
                      aria-label="Qué has comprobado y qué no" placeholder="Qué has comprobado y qué no se ha podido comprobar"
                      rows={3} maxLength={400} className="w-full rounded-lg border border-border bg-card p-2 text-foreground" />
                    <button onClick={() => void cerrarConConstancia()} disabled={cerrando !== null || revision.nota.trim().length < 30}
                      className="px-3 py-1.5 rounded-lg font-semibold border border-border hover:bg-muted disabled:opacity-50">
                      Cerrar dejando constancia
                    </button>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
