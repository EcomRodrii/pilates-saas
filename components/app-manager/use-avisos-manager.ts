'use client';

import { useEffect, useState } from 'react';
import { avisosNativos } from '@/lib/gestion/avisos-dispositivo';
import { estadoPush, type EstadoPush } from '@/lib/student/push-estado';
import { useAppManager } from './RaizAppManager';

/** Si no se puede saber (sin red, por ejemplo), `null`: no se ofrece un interruptor que no dice la verdad. */
async function leer(studioId: string): Promise<EstadoPush | null> {
  try {
    const contexto = await (await avisosNativos()).contextoPushNativo(studioId);
    return contexto.sinRespuesta ? null : estadoPush(contexto);
  } catch {
    return null;
  }
}

/** Los avisos en ESTE iPhone o iPad: cómo están y cambiarlos. Solo dentro de la app Manager; `null` = no se ofrece. */
export function useAvisosManager(studioId: string) {
  const enApp = useAppManager();
  const [estado, setEstado] = useState<EstadoPush | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enApp) return;
    let vivo = true;
    void leer(studioId).then((e) => { if (vivo) setEstado(e); });
    return () => { vivo = false; };
  }, [enApp, studioId]);

  if (!enApp || !estado || estado === 'unsupported') return null;
  const activos = estado === 'granted-on';
  return {
    activos,
    /** Aún no se le ha preguntado: es cuando tiene sentido ofrecerlos fuera de Ajustes. */
    sinPreguntar: estado === 'default',
    ocupado,
    error,
    cambiar: async () => {
      if (ocupado) return;
      setOcupado(true);
      setError(null);
      let ahora: EstadoPush | null = null;
      try {
        const nativo = await avisosNativos();
        if (activos) {
          if (await nativo.desactivarPushNativo()) ahora = 'granted-off';
          else setError('No se han podido apagar. Inténtalo otra vez.');
        } else {
          const r = await nativo.activarPushNativo(studioId);
          if (r.ok) ahora = 'granted-on';
          else {
            setError(r.motivo === 'denied'
              ? 'Están apagados en los Ajustes del dispositivo: entra en Notificaciones, Manager, y permítelos.'
              : 'No se han podido activar. Inténtalo otra vez.');
          }
        }
      } catch {
        setError('Sin conexión. Inténtalo otra vez.');
      }
      // Si no ha salido y tampoco se puede preguntar, el interruptor se queda como estaba, junto al error.
      ahora ??= await leer(studioId);
      if (ahora) setEstado(ahora);
      setOcupado(false);
    },
  };
}
