// La respuesta de `/api/portal/instructora/fichaje`, leída con desconfianza. Pura: la usan la app del
// estudio y Tentare Manager, cada una con su sesión.

import type { EstadoFichaje } from '@/lib/fichaje/fichaje-servidor';

export interface RespuestaFichaje {
  estado: EstadoFichaje;
  /** Entrar con una jornada ya abierta: no se creó otra. */
  yaAbierta: boolean;
  /** Salir sin jornada abierta: ya estaba cerrada. */
  yaCerrada: boolean;
  minutos: number | null;
}

/** Nunca dar por hecha la forma de la respuesta: un `{}` no puede tumbar la pantalla. */
export function leerRespuestaFichaje(cuerpo: unknown): RespuestaFichaje {
  const d = (cuerpo ?? {}) as Partial<RespuestaFichaje>;
  const e = d.estado;
  return {
    estado: {
      abierta: e?.abierta ?? null,
      proxima: e?.proxima ?? null,
      ventanaMinutos: typeof e?.ventanaMinutos === 'number' ? e.ventanaMinutos : 10,
      relacion: e?.relacion === 'CONTRATADA' || e?.relacion === 'AUTONOMA' ? e.relacion : null,
      hoy: {
        minutosCerrados: typeof e?.hoy?.minutosCerrados === 'number' ? e.hoy.minutosCerrados : 0,
        jornadasCerradas: typeof e?.hoy?.jornadasCerradas === 'number' ? e.hoy.jornadasCerradas : 0,
      },
    },
    yaAbierta: d.yaAbierta === true,
    yaCerrada: d.yaCerrada === true,
    minutos: typeof d.minutos === 'number' ? d.minutos : null,
  };
}
