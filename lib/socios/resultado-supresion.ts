// Qué hace la pantalla con la respuesta de /api/socios/eliminar.
// VERIFICADA: hecho. INDETERMINADA: borrada en el estudio y no queda nada que reintentar, pero Stripe no se puede
// comprobar: se sigue como borrada y se avisa. Lo demás queda por terminar y se puede repetir.
export const CLAVE_AVISO_SUPRESION = 'tentare-aviso-supresion';

export function resultadoSupresion(cuerpo: unknown): { error: string | null; aviso?: string } {
  const c = (cuerpo ?? {}) as { completa?: unknown; estado?: unknown; aviso?: unknown };
  if (c.completa === true) return { error: null };
  const texto = typeof c.aviso === 'string' ? c.aviso : 'La supresión no está completa. Vuelve a intentarlo.';
  return c.estado === 'INDETERMINADA' ? { error: null, aviso: texto } : { error: texto };
}
