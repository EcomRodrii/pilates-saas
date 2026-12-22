'use client';

// Las campañas del estudio con lo que ha conseguido cada una: la misma lectura para la
// tabla corta del Resumen y para la pestaña de Campañas.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { dbCampanasEnlace, dbClientasNuevasPorOrigen, dbEmbudoWidgetPorOrigen } from '@/lib/supabase-data';
import {
  desdeDeCampanas, estadoDeCampana, ordenarCampanas, resultadosDeCampanas,
  type CampanaEnlace, type EstadoCampana, type FilaClientasNuevas, type ResultadoCampana,
} from '@/lib/crecimiento/campanas';
import type { FilaEmbudoOrigen } from '@/lib/widgets/embudo';
import { hoyEnEstudio } from '@/lib/utils';

export interface CampanaConResultado { campana: CampanaEnlace; estado: EstadoCampana; resultado: ResultadoCampana | undefined }

export function useCampanas(): {
  /** `undefined`: cargando. `null`: no se han podido leer. */
  campanas: CampanaConResultado[] | null | undefined;
  /** Falta alguno de los resultados: donde falta se enseña «—», nunca un cero. */
  incompletas: boolean;
  recargar: () => void;
} {
  const [filas, setFilas] = useState<CampanaEnlace[] | null | undefined>(undefined);
  const [embudo, setEmbudo] = useState<FilaEmbudoOrigen[] | null>([]);
  const [nuevas, setNuevas] = useState<FilaClientasNuevas[] | null>([]);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    let vigente = true;
    void (async () => {
      const cs = await dbCampanasEnlace();
      const desde = cs ? desdeDeCampanas(cs) : null;
      const [e, n] = desde ? await Promise.all([dbEmbudoWidgetPorOrigen(desde), dbClientasNuevasPorOrigen(desde)]) : [[], []];
      if (!vigente) return;
      setEmbudo(e); setNuevas(n); setFilas(cs);
    })();
    return () => { vigente = false; };
  }, [vuelta]);

  const hoy = hoyEnEstudio();
  const campanas = useMemo(() => {
    if (!filas) return filas;
    const ordenadas = ordenarCampanas(filas, hoy);
    const resultados = resultadosDeCampanas(ordenadas, embudo, nuevas);
    return ordenadas.map(campana => ({ campana, estado: estadoDeCampana(campana, hoy), resultado: resultados.get(campana.etiqueta) }));
  }, [filas, embudo, nuevas, hoy]);
  const recargar = useCallback(() => setVuelta(v => v + 1), []);
  return { campanas, incompletas: embudo === null || nuevas === null, recargar };
}
