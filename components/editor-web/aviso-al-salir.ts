'use client';

// Avisa antes de perder cambios: al cerrar o recargar (`beforeunload`) y con
// «atrás» del navegador, que en una navegación interna no lo dispara. Para
// «atrás» se añade una entrada igual a la actual: al volver a ella se pregunta.
// Con `alPreguntar` la pregunta la pinta quien llama: se queda donde estaba y,
// si confirma, cierra lo suyo y llama a `soltar()`, que quita la entrada de más.

import { useEffect, useRef } from 'react';

const MARCA = 'editorConCambios';
const PREGUNTA = 'Tienes cambios sin guardar. ¿Salir sin guardarlos?';

export function hayEntradaDeAviso(): boolean {
  return !!window.history.state?.[MARCA];
}

export function useAvisoAlSalir(pendiente: boolean, alPreguntar?: (soltar: () => void) => void) {
  const preguntar = useRef(alPreguntar);
  const hayPendiente = useRef(pendiente);
  const conEntrada = useRef(false);
  const salidaConfirmada = useRef(false);

  const anadirEntrada = () => {
    window.history.pushState({ ...window.history.state, [MARCA]: true }, '');
    conEntrada.current = true;
  };

  useEffect(() => { preguntar.current = alPreguntar; }, [alPreguntar]);

  useEffect(() => {
    hayPendiente.current = pendiente;
    if (!pendiente) return;
    if (!conEntrada.current && !window.history.state?.[MARCA]) anadirEntrada();
    conEntrada.current = true;
    const avisar = (e: BeforeUnloadEvent) => {
      // Atrás ya preguntó antes de abandonar este documento: no pedirlo dos veces.
      if (!salidaConfirmada.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [pendiente]);

  useEffect(() => {
    conEntrada.current ||= !!window.history.state?.[MARCA];
    function alVolver() {
      if (!conEntrada.current || window.history.state?.[MARCA]) return;
      if (hayPendiente.current && preguntar.current) {
        anadirEntrada();
        preguntar.current(() => {
          if (!window.history.state?.[MARCA]) return;
          conEntrada.current = false;
          window.history.back();
        });
        return;
      }
      conEntrada.current = false;
      // Sin cambios, la entrada de más no se nota: se sigue hacia atrás.
      if (!hayPendiente.current || window.confirm(PREGUNTA)) {
        salidaConfirmada.current = true;
        window.history.back();
      } else anadirEntrada();
    }
    function alRestaurar(e: PageTransitionEvent) {
      if (!e.persisted) return;
      salidaConfirmada.current = false;
      if (hayPendiente.current && !window.history.state?.[MARCA]) anadirEntrada();
    }
    window.addEventListener('popstate', alVolver);
    window.addEventListener('pageshow', alRestaurar);
    return () => {
      window.removeEventListener('popstate', alVolver);
      window.removeEventListener('pageshow', alRestaurar);
    };
  }, []);

  /** Para los enlaces y botones de la propia pantalla. */
  return () => !hayPendiente.current || window.confirm(PREGUNTA);
}
