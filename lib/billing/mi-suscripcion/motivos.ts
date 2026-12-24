// Motivos de baja. Opcionales: no elegir nada y «Prefiero no responder» valen igual.
// El código es lo único que sale a analítica. El detalle (texto libre, opcional) solo va a la nota de
// la baja en Stripe: ni analítica, ni logs, ni correo.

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

export const LARGO_DETALLE_BAJA = 400;

/** Lo que se guarda como nota de la baja en Stripe: el motivo elegido y, si lo escribieron, el detalle. */
export function notaDeBaja(motivo: unknown, detalle: unknown): string | undefined {
  const m = motivoDeBaja(motivo);
  const texto = typeof detalle === 'string' ? detalle.trim().slice(0, LARGO_DETALLE_BAJA) : '';
  const partes = [m.codigo === 'sin_respuesta' ? '' : m.texto, texto].filter(Boolean);
  return partes.length ? partes.join(': ') : undefined;
}

/** Ayuda bajo el motivo elegido. Solo lo que ya se puede hacer hoy: ni ofertas ni descuentos. */
export function ayudaDeBaja(codigo: string, o: { cambiarAAnual: boolean; esCadena?: boolean }): string | null {
  switch (codigo) {
    case 'precio':
      if (o.esCadena) return 'El plan de una cadena se cambia desde la sede principal.';
      return o.cambiarAAnual
        ? 'Con el pago anual te ahorras dos meses, y puedes bajar de plan desde «Facturas, tarjeta y cambio de plan».'
        : 'Puedes bajar de plan desde «Facturas, tarjeta y cambio de plan».';
    case 'falta_funcion': return 'Cuéntanos abajo qué te falta: nos sirve para saber qué hacer primero.';
    case 'dificil': return 'Te ayudamos a dejarlo configurado: escríbenos a soporte@tentare.app.';
    case 'otra_herramienta': return 'Descarga tus datos antes de irte para llevártelos.';
    case 'cierro': return 'Descarga tus datos y tus facturas antes de cerrar.';
    default: return null;
  }
}
