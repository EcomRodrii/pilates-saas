'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { bundleIdDeLaApp, esAppNativa, pedirPermisoPushNativo, permisoPushNativo } from '@/lib/nativo/puente';

// La ficha de «Tentare» en el App Store, abierta directamente en escribir reseña.
const RESENA = 'https://apps.apple.com/es/app/id6822309087?action=write-review';

/** Solo en la app: el estado real de los avisos en este iPhone y «Valorar Tentare». */
export function AjustesDelIPhone() {
  const [estado, setEstado] = useState<{ avisos: 'granted' | 'denied' | 'default'; tentare: boolean } | null>(null);
  const leer = useCallback(async () => {
    if (!esAppNativa()) return;
    const [avisos, id] = await Promise.all([permisoPushNativo(), bundleIdDeLaApp()]);
    setEstado({ avisos, tentare: id === 'app.tentare' });
  }, []);
  useEffect(() => {
    void Promise.resolve().then(leer);
    // Al volver de Ajustes de iOS el permiso puede haber cambiado.
    const alVolver = () => { if (document.visibilityState === 'visible') void leer(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [leer]);

  if (!estado) return null;
  const flecha = <ChevronRight size={18} aria-hidden />;
  return (
    <section aria-labelledby="aj-iphone" className="gl-ajustes">
      <h2 id="aj-iphone">Este iPhone</h2>
      <p>
        {estado.avisos === 'granted' ? 'Las notificaciones están permitidas.'
          : estado.avisos === 'denied' ? 'Las notificaciones están desactivadas en los Ajustes de iOS.'
          : 'Aún no has decidido si quieres notificaciones.'}
      </p>
      {estado.avisos === 'default' ? (
        <button type="button" className="gl-ajuste" onClick={() => void pedirPermisoPushNativo().then(leer)}><span>Permitir notificaciones</span>{flecha}</button>
      ) : (
        <a href="app-settings:" className="gl-ajuste"><span>Abrir Ajustes de iOS</span>{flecha}</a>
      )}
      {estado.tentare && <a href={RESENA} className="gl-ajuste"><span>Valorar Tentare</span>{flecha}</a>}
    </section>
  );
}
