'use client';

// Un estudio con el panel cerrado por no pagar tampoco abre Manager. Lo decide lo mismo que en el panel
// (`/api/billing/status`, `lib/billing/estado-panel.ts`) y lleva al mismo sitio (`destinoSiBloqueado`).
//
// Como en el panel, no hace esperar a nadie para abrir y, si no se puede leer, no cierra (ni abre lo ya cerrado).

import { useEffect, useState } from 'react';
import { AVISO_CERRADO, llamar, type SesionGestion } from '@/lib/gestion/cliente';
import { destinoSiBloqueado, type EstadoParaReactivar } from '@/lib/billing/reactivar';

/** Abierto: Manager se queda días en el móvil; al volver se mira otra vez, como mucho cada hora. */
const ABIERTO_MS = 3_600_000;
/** Cerrado, o sin saberlo: se repite solo, cada vez más espaciado. El pago puede confirmarse un poco después de volver. */
const PRIMERA_MS = 5_000;
const TOPE_MS = 300_000;
/** Una pregunta colgada no puede impedir las siguientes. */
const COLGADA_MS = 15_000;

/** A dónde va quien abre un estudio cerrado; `null` si está abierto. */
export function useBloqueo(sesion: SesionGestion | null): string | null {
  const [cierre, setCierre] = useState<{ studioId: string; destino: string } | null>(null);

  useEffect(() => {
    if (!sesion) return;
    let vivo = true;
    let preguntando = false;
    let alDiaHasta = 0;
    let espera = PRIMERA_MS;
    let reloj: ReturnType<typeof setTimeout> | undefined;

    const mirar = async () => {
      if (preguntando || document.visibilityState !== 'visible' || Date.now() < alDiaHasta) return;
      clearTimeout(reloj);
      preguntando = true;
      let abierto = false;
      const abortar = new AbortController();
      const corte = setTimeout(() => abortar.abort(), COLGADA_MS);
      try {
        const res = await llamar('/api/billing/status', { signal: abortar.signal });
        if (!res.ok) throw new Error(`billing/status ${res.status}`);
        const estado = await res.json() as EstadoParaReactivar;
        // El servidor contesta por la sede guardada. Si cambió en otra pestaña, no habla de la que se ve aquí.
        if (estado.estudioId && estado.estudioId !== sesion.studioId) throw new Error('es de otra sede');
        if (estado.sinDecidir) throw new Error('no se sabe');
        const destino = destinoSiBloqueado(estado);
        abierto = !destino;
        if (vivo) setCierre(destino ? { studioId: sesion.studioId, destino } : null);
      } catch { /* No se sabe: se queda como estaba y se vuelve a preguntar. */ }
      clearTimeout(corte);
      preguntando = false;
      if (!vivo) return;
      if (abierto) { alDiaHasta = Date.now() + ABIERTO_MS; return; }
      reloj = setTimeout(mirar, espera);
      espera = Math.min(espera * 2, TOPE_MS);
    };
    const alVolver = () => { espera = PRIMERA_MS; void mirar(); };
    const alCerrar = () => { alDiaHasta = 0; alVolver(); };

    void mirar();
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('online', alVolver);
    window.addEventListener(AVISO_CERRADO, alCerrar);
    return () => {
      vivo = false;
      clearTimeout(reloj);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('online', alVolver);
      window.removeEventListener(AVISO_CERRADO, alCerrar);
    };
  }, [sesion]);

  // El cierre es de un estudio: al cambiar de sede no se arrastra el de antes.
  return cierre && cierre.studioId === sesion?.studioId ? cierre.destino : null;
}
