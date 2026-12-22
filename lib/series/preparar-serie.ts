// La fila de una serie que se va a crear, con su patrón y las fechas que el alta
// NO crea. Se escribe ANTES que las clases: sin patrón la serie se alargaría como
// semanal, y sin las omitidas la renovación recrearía la del final. El trigger
// `registrar_series_nuevas` respeta las filas que ya están.

export interface SerieNueva {
  serieId: string;
  cadaSemanas: number;
  semanaDelMes: number | null;
  sinFin: boolean;
  /** Fechas (YYYY-MM-DD, hora del estudio) que se van a crear. */
  fechas: string[];
  /** Fechas del patrón que se han saltado al crearla. */
  omitidas: string[];
}

const DIA = 86_400_000;

export function filasDeSerieNueva(s: SerieNueva, studioId: string, creadoPor: string | null) {
  const fechas = [...s.fechas].sort();
  const omitidas = [...new Set(s.omitidas)].sort();
  const desde = fechas[0];
  const hasta = fechas[fechas.length - 1];
  const fin = omitidas.length && omitidas[omitidas.length - 1] > hasta ? omitidas[omitidas.length - 1] : hasta;
  const semanas = Math.min(104, Math.max(1, Math.floor((Date.parse(fin) - Date.parse(desde)) / DIA / 7) + 1));
  return {
    serie: {
      id: s.serieId, studio_id: studioId, semanas_periodo: semanas,
      cada_semanas: s.cadaSemanas, semana_del_mes: s.semanaDelMes, renovacion_automatica: s.sinFin,
    },
    periodo: {
      serie_id: s.serieId, periodo: 1, studio_id: studioId, desde, hasta, origen: 'creacion',
      creado_por: creadoPor, sesiones_creadas: fechas.length,
      omitidas: omitidas.map(fecha => ({ fecha, motivo: 'excluida' })),
    },
  };
}

/** Las omitidas que tocan a una serie: las de sus días de la semana (con horas
 *  distintas por día hay una serie por horario). */
export function omitidasDeLaSerie(fechas: string[], omitidas: string[]): string[] {
  const dias = new Set(fechas.map(f => new Date(`${f}T12:00:00Z`).getUTCDay()));
  return omitidas.filter(f => dias.has(new Date(`${f}T12:00:00Z`).getUTCDay()));
}
