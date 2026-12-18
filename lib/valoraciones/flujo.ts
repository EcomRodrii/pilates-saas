// Dos decisiones de los canales, sin imports ni `@/` para que las ejecute `node --test`.

/** Lo que la app recibe de `?pendiente=1`. `descartable: false` = no se puede guardar un «Ahora no»: no se ofrece. */
export function datosPendiente(p: { sesionId: string; fin: string; clase: string; instructora: string | null; conEsquema: boolean }) {
  return { descartable: p.conEsquema, sesionId: p.sesionId, fin: p.fin, clase: p.clase, instructora: p.instructora };
}

/** Una petición que el propio barrido creó para ESTA clase y aún no ha enviado: al reintentar se retoma (el envío se reclama una vez). */
export function retomable(
  previa: { estado: string; canal: string; sesionId: string | null } | null, sesionId: string,
): boolean {
  return !!previa && previa.canal === 'CORREO' && previa.sesionId === sesionId && previa.estado === 'PENDIENTE';
}

/**
 * Marca la clase como pedida sin poder perder el aviso: lo que hay que LEER se lee antes de marcar, y si algo falla
 * después se libera la marca y se propaga el error, para que el reintento vuelva a encontrarla. `null` = otra
 * ejecución la marcó antes.
 */
export async function marcarYPreparar<E, R>(p: {
  leer: () => Promise<E>; marcar: () => Promise<boolean>; liberar: () => Promise<unknown>; preparar: (leido: E) => Promise<R>;
}): Promise<R | null> {
  const leido = await p.leer();
  if (!(await p.marcar())) return null;
  try {
    return await p.preparar(leido);
  } catch (error) {
    await p.liberar();
    throw error;
  }
}
