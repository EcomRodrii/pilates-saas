'use client';

// Por qué pantalla va la bienvenida del alta, cómo se reanuda y cómo se sale. Igual en las dos pieles:
// solo cambia el orden de las pantallas (`PANTALLAS_ALTA` o `PANTALLAS_FOCO`, lib/alta/bienvenida-nueva.ts).

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useStudio } from '@/lib/studio-context';
import type { Studio } from '@/lib/types';
import { capturarEvento } from '@/lib/posthog-cliente';
import { capturarExcepcion } from '@/lib/sentry-cliente';
import { limpiarAltaEnCurso } from '@/lib/alta/alta-en-curso';
import { LINEA_DE_PASOS, PASO_DE_PANTALLA, type PantallaAlta } from '@/lib/alta/bienvenida-nueva';
import { sedesDeOnbCentros, type Sedes } from '@/lib/alta/tu-estudio';
import { guardarPantalla, leerPantalla, olvidarPantalla } from './pantalla-guardada';

/** `terminada`: hasta la última pantalla. `omitida`: sin empezar por la clase. `panel`: «Ir a mi panel» antes de acabar. */
export type SalidaDelAlta = 'terminada' | 'omitida' | 'panel';

export function useRecorrido(studio: Studio, orden: readonly PantallaAlta[]) {
  const { updateStudio } = useStudio();
  const router = useRouter();
  // La bienvenida ya está en pantalla: la espera de después del alta ha cumplido.
  useEffect(() => { limpiarAltaEnCurso(); }, []);
  // Donde se quedó. También con `?primera=1` (el botón del correo «Tu cuenta está activa», que llega antes de
  // terminar el alta): la clase va DESPUÉS del alta, y saltar a ella se comería «Tu estudio».
  const [pantalla, setPantalla] = useState<PantallaAlta>(() => leerPantalla(studio.id, orden));
  const [sedes, setSedes] = useState<Sedes>(() => sedesDeOnbCentros(studio.onbCentros) ?? { tipo: 'una' });
  const [saliendo, setSaliendo] = useState(false);
  const [errorSalir, setErrorSalir] = useState<string | null>(null);
  const sellando = useRef(false);
  const vistas = useRef(new Set<PantallaAlta>());

  // Embudo de PostHog con los eventos de la bienvenida de siempre (la lista es
  // cerrada, lib/analytics-navegador.ts): una vez al empezar y una por pantalla,
  // la primera vez que se llega. Lo de la nueva lleva `nueva_` delante, para no
  // mezclarse con los pasos del asistente de siempre. El embudo de verdad es el
  // de la base de datos (`embudo_alta`, /interno).
  useEffect(() => {
    if (vistas.current.size === 0) capturarEvento('bienvenida_iniciada');
    if (vistas.current.has(pantalla)) return;
    vistas.current.add(pantalla);
    capturarEvento('bienvenida_paso', { paso: `nueva_${pantalla}`, n: PASO_DE_PANTALLA[pantalla], total: LINEA_DE_PASOS.length, retomado: vistas.current.size === 1 && pantalla !== 'estudio' });
  }, [pantalla]);

  const irA = useCallback((p: PantallaAlta) => {
    setPantalla(p);
    guardarPantalla(studio.id, p);
    window.scrollTo({ top: 0 });
  }, [studio.id]);

  // Sellar y salir. Si el UPDATE falla, se libera el cerrojo y se dice: nadie se
  // queda encerrado ni se sella lo que no ha terminado.
  const sellarYSalir = useCallback(async (destino: string, salida: SalidaDelAlta) => {
    if (sellando.current) return;
    sellando.current = true;
    setSaliendo(true);
    setErrorSalir(null);
    const res = await updateStudio({ bienvenidaVistaEn: new Date().toISOString() });
    if (!res.ok) {
      sellando.current = false;
      setSaliendo(false);
      capturarExcepcion(new Error(res.error ?? 'No se pudo sellar bienvenida_vista_en'), { tags: { area: 'onboarding' } });
      setErrorSalir(`No hemos podido guardar que sales de la configuración. ${res.error ?? ''} Vuelve a intentarlo.`.replace(/\s+/g, ' ').trim());
      return;
    }
    olvidarPantalla(studio.id);
    capturarEvento(salida === 'terminada' ? 'bienvenida_completada' : 'bienvenida_saltada', { destino: `nueva_${salida}` });
    router.push(destino);
  }, [updateStudio, router, studio.id]);

  return { pantalla, irA, sedes, setSedes, saliendo, errorSalir, sellarYSalir };
}
