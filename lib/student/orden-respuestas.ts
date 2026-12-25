/**
 * En qué orden se hacen caso las respuestas de una misma carga.
 *
 * `/api/public/studio-data` se pide varias veces (al montar, al saber quién es,
 * al volver a la pestaña) y la red no respeta el orden. Escribir toda la que
 * llega dejaba la ficha y los bonos de una cuenta debajo de la sesión de otra.
 *
 * Una anterior solo se descarta si ya se aplicó una más nueva: si la nueva
 * falla, la que llegó bien sigue sirviendo. Tras `olvidar()` (otra cuenta, otro
 * estudio) no vale ninguna de las que ya habían salido.
 */
export function crearOrdenDeRespuestas() {
  let ultimo = 0;
  let aplicado = 0;
  return {
    empezar: () => ++ultimo,
    vale: (turno: number) => turno > aplicado,
    aplicar: (turno: number) => { aplicado = Math.max(aplicado, turno); },
    olvidar: () => { aplicado = ultimo; },
  };
}
