// Motivos de baja. Opcionales: no elegir nada y «Prefiero no responder» valen igual.
// El código es lo único que sale a analítica; no hay texto libre (guardarlo pide un registro propio
// de acceso restringido y con plazo de borrado, que todavía no existe).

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

/** Ayuda bajo el motivo elegido. Solo lo que ya se puede hacer hoy: ni ofertas ni descuentos. */
export function ayudaDeBaja(
  codigo: string, o: { cambiarAAnual: boolean; plan?: string | null; impago?: boolean; esCadena?: boolean },
): string | null {
  switch (codigo) {
    case 'precio': {
      // BASE ya es el plan de pago más barato; con impago no se cambia de plan; una cadena no baja desde aquí.
      const puedeBajar = !o.esCadena && !o.impago && !!o.plan && o.plan !== 'BASE';
      const bajar = 'bajar de plan desde «Facturas, tarjeta y cambio de plan»';
      if (o.cambiarAAnual) return `Con el pago anual te ahorras dos meses${puedeBajar ? `, y puedes ${bajar}` : ''}.`;
      return puedeBajar ? `Puedes ${bajar}.` : null;
    }
    case 'falta_funcion': return 'Escríbenos a soporte@tentare.app qué te falta: nos sirve para saber qué hacer primero.';
    case 'dificil': return 'Te ayudamos a dejarlo configurado: escríbenos a soporte@tentare.app.';
    case 'otra_herramienta': return 'Descarga tus datos antes de irte para llevártelos.';
    case 'cierro': return 'Descarga tus datos y tus facturas antes de cerrar.';
    default: return null;
  }
}
