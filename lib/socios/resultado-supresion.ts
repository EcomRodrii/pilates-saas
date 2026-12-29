// Qué hace la pantalla con la respuesta 200 de /api/socios/eliminar: la ficha YA está borrada en el estudio.
// Lo que falte fuera (Stripe, cuenta de acceso) queda registrado y repetir no siempre lo resuelve: se sigue como
// borrada y se avisa. Solo es error si no se pudo registrar lo que falta, para poder repetir.
export const CLAVE_AVISO_SUPRESION = 'tentare-aviso-supresion';

export function resultadoSupresion(cuerpo: unknown): { error: string | null; aviso?: string } {
  const c = (cuerpo ?? {}) as { completa?: unknown; anotado?: unknown; aviso?: unknown };
  if (c.completa === true) return { error: null };
  const texto = typeof c.aviso === 'string' ? c.aviso : 'La supresión no está completa. Vuelve a intentarlo.';
  return c.anotado === true ? { error: null, aviso: texto } : { error: texto };
}
