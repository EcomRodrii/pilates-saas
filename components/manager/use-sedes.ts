'use client';

import { useEffect, useState } from 'react';
import { useManager } from './contexto';
import { direccion } from './enlace';
import { guardarSedeActiva, leerSedes, type SedeGestion } from '@/lib/gestion/cliente';
import { vaciarCache } from '@/lib/gestion/cache-lectura';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';
import { cambiarDeSede } from '@/lib/cambio-de-sede';

function almacen(tipo: 'local' | 'session'): Storage | null {
  try { return tipo === 'local' ? window.localStorage : window.sessionStorage; } catch { return null; }
}

// En memoria y de quien ha entrado: la portada y el menú enseñan lo mismo sin preguntarlo dos veces.
let copia: { userId: string; sedes: SedeGestion[] } | null = null;

/** Las sedes de quien ha entrado y cómo cambiar de una a otra (recarga Manager entero en la nueva). */
export function useSedes() {
  const { sesion } = useManager();
  const [sedes, setSedes] = useState<SedeGestion[]>(() => (copia?.userId === sesion.userId ? copia.sedes : []));
  /** `fallo`: no se han podido leer. Nunca vienen vacías: la sede abierta está siempre. */
  const [lectura, setLectura] = useState<'leyendo' | 'ok' | 'fallo'>('leyendo');
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void leerSedes().then((s) => {
      if (!vivo) return;
      setLectura(s.length > 0 ? 'ok' : 'fallo');
      if (s.length === 0) return;
      copia = { userId: sesion.userId, sedes: s };
      setSedes(s);
    });
    return () => { vivo = false; };
  }, [sesion.userId]);

  const elegir = async (s: SedeGestion) => {
    if (s.id === sesion.studioId || cambiando) return;
    setCambiando(s.id);
    setError(null);
    vaciarCache(almacen('local'));
    const ok = await cambiarDeSede(
      { guardar: guardarSedeActiva, sesion: almacen('session'), local: almacen('local'), ir: (u) => window.location.assign(u) },
      sesion.userId, s.id, s.nombre, direccion(INICIO_MANAGER),
    );
    if (!ok) { setCambiando(null); setError('No se ha podido cambiar de sede. Vuelve a intentarlo.'); }
  };

  return { sedes, lectura, cambiando, error, elegir };
}
