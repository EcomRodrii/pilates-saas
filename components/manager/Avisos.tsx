'use client';

// La campana de Manager: los avisos del equipo, los mismos que en el panel. Punto si hay alguno sin leer.
// En memoria unos minutos para no pedirlos cada vez que se pasa por la portada; nunca en el dispositivo.

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, ChevronRight } from 'lucide-react';
import { useManager } from './contexto';
import { HojaCompleta } from './hojas';
import { Esqueleto, Vacio } from './piezas';
import { useAvisosManager } from '@/components/app-manager/use-avisos-manager';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { llevaAComprar } from '@/lib/app-manager/reglas';
import { ErrorGestion } from '@/lib/gestion/cliente';
import { leerAvisos, marcarLeido } from '@/lib/gestion/avisos';
import { pantallaDelAviso } from '@/lib/gestion/destino-aviso';
import { EMPUJE } from './recorrido';
import type { NotifItem } from '@/lib/notifications/client';
import { relativo } from '@/lib/student/formato';

const FRESCOS_MS = 5 * 60_000;
let copia: { userId: string; items: NotifItem[]; en: number } | null = null;

export function Avisos({ otraSede }: { otraSede: (studioId: string) => string | null }) {
  const { sesion, alCaducar } = useManager();
  const [items, setItems] = useState<NotifItem[] | null>(() => (copia?.userId === sesion.userId ? copia.items : null));
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState(false);
  const enElMovil = useAvisosManager(sesion.studioId);
  const enApp = useAppManager();
  const visibles = items && (enApp ? items.filter((a) => !llevaAComprar(a.deepLink)) : items);
  const sinLeer = (visibles ?? []).filter((a) => !a.readAt).length;

  const poner = useCallback((nuevos: NotifItem[]) => {
    copia = { userId: sesion.userId, items: nuevos, en: Date.now() };
    setItems(nuevos);
  }, [sesion.userId]);

  const cargar = useCallback(async () => {
    try {
      poner(await leerAvisos());
      setError(null);
    } catch (e) {
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      setError(e instanceof ErrorGestion && e.tipo === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargar tus avisos');
    }
  }, [poner, alCaducar]);

  useEffect(() => {
    if (copia?.userId === sesion.userId && Date.now() - copia.en < FRESCOS_MS) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- El estado llega después de preguntar al servidor.
    void cargar();
  }, [cargar, sesion.userId]);

  // Nada se da por leído hasta que el servidor lo guarda.
  const leer = async (id?: string) => {
    if (!(await marcarLeido(id))) { setError('No hemos podido guardarlo. Vuelve a intentarlo.'); return; }
    setError(null);
    const ahora = new Date().toISOString();
    poner((copia?.items ?? []).map((a) => (a.readAt || (id && a.id !== id) ? a : { ...a, readAt: ahora })));
  };

  return (
    <>
      <button
        type="button"
        className="gm-portada-boton"
        aria-label={sinLeer ? `Avisos, ${sinLeer} sin leer` : 'Avisos'}
        aria-haspopup="dialog"
        onClick={() => { setAbierta(true); void cargar(); }}
      >
        <Bell aria-hidden size={22} />
        {sinLeer > 0 && <span className="gm-punto-aviso" />}
      </button>
      <HojaCompleta
        abierta={abierta}
        titulo="Avisos"
        textoCerrar="Cerrar"
        alCerrar={() => setAbierta(false)}
        accion={sinLeer > 0 ? (
          <button type="button" className="gm-circulo" aria-label="Marcar todo como leído" onClick={() => void leer()}>
            <CheckCheck aria-hidden size={20} />
          </button>
        ) : null}
      >
        <div className="gm-hoja-cuerpo">
          {enElMovil?.sinPreguntar && (
            <p className="gm-aviso">
              Recíbelos también con la app cerrada
              <button type="button" className="gm-enlace" onClick={() => void enElMovil.cambiar()}>Activar</button>
            </p>
          )}
          {enElMovil?.error && <p className="gm-aviso" role="alert" data-error>{enElMovil.error}</p>}
          {error && (
            <p className="gm-aviso" role="alert" data-error>
              {error}
              <button type="button" className="gm-enlace" onClick={() => void cargar()}>Reintentar</button>
            </p>
          )}
          {!visibles ? !error && <Esqueleto />
            : visibles.length === 0 ? <Vacio icono={<Bell size={28} />} titulo="Estás al día" texto="Aquí verás lo que pase en el estudio y te toque saber." />
              : (
                <ul className="gm-avisos">
                  {visibles.map((a) => {
                    const sede = a.studioId ? otraSede(a.studioId) : null;
                    // De otra sede no se abre: aquí dentro esa clase o esa persona no existe hasta cambiar de sede.
                    const pantalla = sede ? null : pantallaDelAviso(a.deepLink, sesion.capacidades);
                    const texto = (
                      <>
                        <p className="gm-avisos-titulo">{a.title}{pantalla && <ChevronRight aria-hidden className="gm-chevron" size={18} />}</p>
                        {a.body && <p className="gm-avisos-texto">{a.body}</p>}
                      </>
                    );
                    return (
                      <li key={a.id} data-leido={a.readAt ? '' : undefined} data-testid="aviso-manager">
                        <p className="gm-avisos-meta">{[relativo(a.createdAt), sede].filter(Boolean).join(' · ')}{!a.readAt && <span className="sr-only"> · sin leer</span>}</p>
                        {pantalla ? (
                          <Link
                            href={pantalla}
                            transitionTypes={EMPUJE}
                            className="gm-avisos-ir"
                            onClick={() => { setAbierta(false); if (!a.readAt) void leer(a.id); }}
                          >
                            {texto}
                          </Link>
                        ) : texto}
                        {!a.readAt && (
                          <div className="gm-avisos-acciones">
                            <button type="button" className="gm-enlace" onClick={() => void leer(a.id)}>Marcar como leído</button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
        </div>
      </HojaCompleta>
    </>
  );
}
