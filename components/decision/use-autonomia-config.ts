'use client';

import { useCallback, useEffect, useState } from 'react';
import { authHeader } from '@/lib/api-client';
import { cambiosDeConfig, type AutonomiaConfig, type TipoAccion } from '@/lib/decision/autonomia';

export interface AutonomiaEstado {
  config: AutonomiaConfig | null;
  /** Autopilot (Crecimiento) distingue un plan sin Centro de Control (403) de un fallo. */
  carga: 'cargando' | 'lista' | 'no-incluido' | 'error';
  tiposDisponibles: TipoAccion[];
  maxTope: number;
  guardando: boolean;
  error: string | null;
  /** `false`: no se ha guardado y la config vuelve a la de antes. */
  guardar: (prev: AutonomiaConfig, next: AutonomiaConfig) => Promise<boolean>;
}

// Única fuente de la config del piloto automático — auditoría de arquitectura
// (22-sep-2026): antes `page.tsx` (para "Requiere tu aprobación") y
// PilotoAutomatico hacían cada uno su propio fetch con su propio estado, sin
// invalidarse entre sí. Cambiar algo dentro del piloto dejaba "Requiere tu
// aprobación" con el valor de antes hasta recargar la página entera. El único
// dueño es ahora `components/rendimiento/usar-situaciones.ts`: lo llama una vez y
// las pestañas de Rendimiento lo reciben hecho.
export function useAutonomiaConfig(): AutonomiaEstado {
  const [config, setConfig] = useState<AutonomiaConfig | null>(null);
  const [carga, setCarga] = useState<AutonomiaEstado['carga']>('cargando');
  const [tiposDisponibles, setTiposDisponibles] = useState<TipoAccion[]>([]);
  const [maxTope, setMaxTope] = useState(50);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await fetch('/api/decisiones/autonomia', { headers: { ...(await authHeader()) } });
        if (!res.ok) { if (vivo) setCarga(res.status === 403 ? 'no-incluido' : 'error'); return; }
        const d = await res.json();
        if (!vivo) return;
        setCarga('lista');
        setConfig(d.config ?? null);
        setTiposDisponibles(d.tiposDisponibles ?? []);
        setMaxTope(d.maxDiarioTope ?? 50);
      } catch { if (vivo) setCarga('error'); /* Autopilot dice que no se ha podido cargar */ }
    })();
    return () => { vivo = false; };
  }, []);

  // El piloto automático AUTO-ENVÍA mensajes a clientas mientras esté ON: si el
  // servidor rechaza el cambio (o la petición falla de red), dejar puesto el
  // valor optimista podría mostrar OFF en pantalla mientras el servidor lo
  // sigue teniendo activo — o al revés. `prev` se recibe explícito de quien
  // llama (que ya tiene el `config` actual a mano) y se restaura en las dos
  // ramas de fallo, en vez de fiarse de un closure de `config` potencialmente
  // obsoleto dentro de este `useCallback` con deps vacías.
  const guardar = useCallback(async (prev: AutonomiaConfig, next: AutonomiaConfig) => {
    setConfig(next); // optimista
    setGuardando(true);
    setError(null);
    try {
      const res = await fetch('/api/decisiones/autonomia', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        // Solo lo que esta pantalla cambió: una pestaña desfasada no devuelve a su
        // valor viejo lo que otra acaba de cambiar (cambiosDeConfig).
        body: JSON.stringify(cambiosDeConfig(prev, next)),
      });
      if (!res.ok) { setConfig(prev); setError('No se pudo guardar'); return false; }
      const d = await res.json();
      setConfig(d.config); // el servidor devuelve la config saneada (autoritativa)
      return true;
    } catch {
      setConfig(prev);
      setError('Error de conexión');
      return false;
    } finally {
      setGuardando(false);
    }
  }, []);

  return { config, carga, tiposDisponibles, maxTope, guardando, error, guardar };
}
