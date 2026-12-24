// Motivos de baja. Opcionales: no elegir nada y «Prefiero no responder» valen igual.
// El código es lo único que sale a analítica; no hay texto libre.

export const MOTIVOS_BAJA = [
  { codigo: 'precio', texto: 'El precio' },
  { codigo: 'falta_funcion', texto: 'Me falta algo que necesito' },
  { codigo: 'dificil', texto: 'Me cuesta usarlo' },
  { codigo: 'otra_herramienta', texto: 'Me voy a otra herramienta' },
  { codigo: 'cierro', texto: 'Cierro o paro el estudio' },
  { codigo: 'sin_respuesta', texto: 'Prefiero no responder' },
] as const;

export type CodigoMotivoBaja = (typeof MOTIVOS_BAJA)[number]['codigo'];

export function motivoDeBaja(v: unknown): { codigo: CodigoMotivoBaja; texto: string } {
  return MOTIVOS_BAJA.find((m) => m.codigo === v) ?? MOTIVOS_BAJA[MOTIVOS_BAJA.length - 1];
}
