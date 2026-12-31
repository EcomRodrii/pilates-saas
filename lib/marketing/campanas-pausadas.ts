/**
 * Estudios con el envío de campañas en pausa: `CAMPANAS_PAUSADAS_ESTUDIOS`, ids
 * separados por comas (o `*` para todos). Sin la variable, nadie está en pausa.
 */
export function envioDeCampanasEnPausa(studioId: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const lista = (env.CAMPANAS_PAUSADAS_ESTUDIOS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  return lista.includes('*') || lista.includes(studioId);
}

export const MENSAJE_CAMPANAS_EN_PAUSA =
  'El envío de campañas está en pausa temporalmente en tu estudio. La campaña se queda guardada.';
