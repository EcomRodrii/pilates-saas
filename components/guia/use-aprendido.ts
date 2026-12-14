'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { useCore } from '@/lib/core-context';
import { apuntarActivacion, leerAprendido } from '@/lib/activacion/cliente';
import type { FilaAprendida } from '@/lib/activacion/ayudas';
import type { EstadoAprendizaje, TipoEvento } from '@/lib/activacion/eventos';

// Lo que ya sabe ESTA persona (ayudas vistas o cerradas, recomendaciones descartadas), guardado en el servidor: vale
// en cualquier dispositivo. `null` = aún no se sabe. Una lectura por estudio y persona por carga de la página.
const cache = new Map<string, FilaAprendida[]>();
const enCurso = new Map<string, Promise<FilaAprendida[] | null>>();

export function useAprendido(activo: boolean) {
  const { user } = useAuth();
  const { studio } = useCore();
  const clave = studio?.id && user?.id ? `${studio.id}:${user.id}` : null;
  const [filas, setFilas] = useState<FilaAprendida[] | null>(clave ? cache.get(clave) ?? null : null);

  useEffect(() => {
    if (!activo || !clave) return;
    const guardado = cache.get(clave);
    if (guardado) { setFilas(guardado); return; } // eslint-disable-line react-hooks/set-state-in-effect
    let vivo = true;
    const p = enCurso.get(clave) ?? leerAprendido();
    enCurso.set(clave, p);
    void p.then(r => { enCurso.delete(clave); if (r) cache.set(clave, r); if (vivo) setFilas(r); });
    return () => { vivo = false; };
  }, [activo, clave]);

  /** Apunta el evento y lo refleja ya en pantalla (solo lo que ve esta persona; el servidor es quien manda). */
  const registrar = useCallback((tipo: TipoEvento, id: string, estado: EstadoAprendizaje | null, hasta: string | null = null, dias?: number) => {
    apuntarActivacion(tipo, id, dias);
    if (!estado || !clave) return;
    setFilas(prev => {
      const sig = [...(prev ?? []).filter(f => f.clave !== id), { clave: id, estado, hasta, actualizadoEn: new Date().toISOString() }];
      cache.set(clave, sig);
      return sig;
    });
  }, [clave]);

  return { filas, registrar };
}
