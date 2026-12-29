'use client';

import { useEffect, useState } from 'react';
import { avisosNativos, avisosWeb } from '@/lib/gestion/avisos-dispositivo';
import { estadoPush, type EstadoPush } from '@/lib/student/push-estado';
import { useAppManager } from './RaizAppManager';

/** Si no se puede saber (sin red, por ejemplo), `null`: no se ofrece un interruptor que no dice la verdad. */
async function leer(studioId: string, enApp: boolean): Promise<EstadoPush | null> {
  try {
    if (!enApp) return estadoPush(await avisosWeb.contexto(studioId));
    const contexto = await (await avisosNativos()).contextoPushNativo(studioId);
    return contexto.sinRespuesta ? null : estadoPush(contexto);
  } catch {
    return null;
  }
}

/** Los avisos en ESTE dispositivo (app Manager o navegador): cómo están y cambiarlos; `null` = no se ofrece. */
export function useAvisosManager(studioId: string) {
  const enApp = useAppManager();
  const [estado, setEstado] = useState<EstadoPush | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    void leer(studioId, enApp).then((e) => { if (vivo) setEstado(e); });
    return () => { vivo = false; };
  }, [enApp, studioId]);

  if (!estado || estado === 'unsupported' || estado === 'sin-clave') return null;
  const activos = estado === 'granted-on';
  return {
    activos,
    /** iPhone en Safari sin instalar: no hay nada que activar hasta añadirlo a la pantalla de inicio. */
    sinInstalar: estado === 'ios-sin-instalar',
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
        if (!enApp) {
          // En el navegador se vuelve a leer al final: apagado o encendido es lo que digan él y el servidor.
          if (activos) await avisosWeb.desactivar();
          else {
            const r = await avisosWeb.activar(studioId);
            if (!r.ok) {
              setError(r.motivo === 'denied'
                ? 'Están bloqueados en el navegador: permite las notificaciones de este sitio en sus ajustes.'
                : 'No se han podido activar. Inténtalo otra vez.');
            }
          }
        } else {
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
        }
      } catch {
        setError('Sin conexión. Inténtalo otra vez.');
      }
      // Si no ha salido y tampoco se puede preguntar, el interruptor se queda como estaba, junto al error.
      ahora ??= await leer(studioId, enApp);
      if (ahora) setEstado(ahora);
      setOcupado(false);
    },
  };
}
