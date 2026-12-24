// Qué dice la hoja de reserva sobre cómo se paga ESTA clase, según el servidor (`/api/public/cobertura-reserva`).
//
// La hoja decidía «0 € · Incluida en tu cuota» con lo que sabe el navegador, que no cuenta topes, reparto, pausa ni baja:
// ofrecía la clase y fallaba al confirmar, o gastaba un bono que no se había nombrado. La consulta es indicativa (quien
// decide es `reservar_plaza` al confirmar); si no contesta, no se promete que salga gratis.

export type OrigenPago = 'bono' | 'cuota' | 'recuperacion' | 'ninguno';

export type CoberturaReserva =
  /** `avisoEspera`: clase llena y la plaza liberada no saldrá como la app cree (bono, recuperación o sin plaza). */
  | { puede: true; estado: string; paga: { origen: OrigenPago; nombre?: string; quedan?: number | null }; avisoEspera?: string }
  | { puede: false; codigo: string; error: string };

export type EstadoCobertura =
  /** Nada que la cubra según la app, o sin ficha: la hoja de siempre. */
  | { fase: 'no-procede' }
  | { fase: 'comprobando' }
  | { fase: 'sin-comprobar' }
  | { fase: 'lista'; cobertura: CoberturaReserva };

export type VistaCobertura =
  /** `codigo`: decide si, además de cerrar, se ofrece comprar. */
  | { tipo: 'rechazo'; mensaje: string; codigo: string }
  /** `gratis`: se puede decir «0 €». `boton: null` = el texto de siempre. */
  | { tipo: 'como'; nombre: string; detalle: string; gratis: boolean; boton: string | null };

const clases = (n: number) => (n === 1 ? '1 clase' : `${n} clases`);

/**
 * ¿Sigue valiendo lo que la hoja enseñaba? Se compara quién paga y con qué saldo (o por qué no puede). Si la respuesta
 * no nombra pagador (clase ya llena) no hay nada nuevo que enseñar: el aforo lo dice en vivo y lo decide el servidor.
 */
export function mismoPago(a: EstadoCobertura, b: EstadoCobertura): boolean {
  if (b.fase === 'lista' && b.cobertura.puede && b.cobertura.paga.origen === 'ninguno' && !b.cobertura.avisoEspera) return true;
  const clave = (e: EstadoCobertura) => e.fase !== 'lista' ? e.fase
    : e.cobertura.puede ? `si|${e.cobertura.paga.origen}|${e.cobertura.paga.nombre ?? ''}|${e.cobertura.paga.quedan ?? ''}|${e.cobertura.avisoEspera ?? ''}`
      : `no|${e.cobertura.codigo}`;
  return clave(a) === clave(b);
}

/** `null` = la hoja enseña lo suyo (no hay nada del servidor que la corrija). */
export function vistaCobertura(e: EstadoCobertura, p: { hora: string; nombre: string; visto: Exclude<OrigenPago, 'ninguno'>; quedan?: number | null }): VistaCobertura | null {
  if (e.fase === 'no-procede') return null;
  if (e.fase === 'comprobando') return { tipo: 'como', nombre: p.nombre, detalle: 'Comprobando con el estudio…', gratis: false, boton: null };
  if (e.fase === 'sin-comprobar') return { tipo: 'como', nombre: p.nombre, detalle: 'Se comprobará al confirmar.', gratis: false, boton: `Confirmar ${p.hora}` };
  const c = e.cobertura;
  if (!c.puede) return { tipo: 'rechazo', mensaje: c.error, codigo: c.codigo };
  if (c.avisoEspera) return { tipo: 'como', nombre: p.nombre, detalle: c.avisoEspera, gratis: false, boton: null };
  const { origen, nombre = p.nombre, quedan } = c.paga;
  // Coincide con lo que ya enseña la hoja (o no hay nadie que pague, como en la espera): no se toca.
  const otroSaldo = quedan != null && p.quedan != null && quedan !== p.quedan;
  if (origen === 'ninguno' || (origen === p.visto && (origen === 'recuperacion' || (nombre === p.nombre && !otroSaldo)))) return null;
  if (origen === 'bono') {
    const despues = quedan == null ? null : Math.max(0, quedan - 1);
    return {
      tipo: 'como', nombre, gratis: true,
      detalle: `${p.visto === 'cuota' ? 'Tu cuota no paga esta clase. ' : ''}Gastas 1 clase de este bono${despues == null ? '.' : `: ${despues === 1 ? 'te quedará 1 clase' : `te quedarán ${clases(despues)}`}.`}`,
      boton: `Confirmar y gastar 1 de tu ${nombre}`,
    };
  }
  if (origen === 'cuota') return { tipo: 'como', nombre, detalle: 'Incluida en tu cuota', gratis: true, boton: `Confirmar ${p.hora} con tu cuota` };
  return { tipo: 'como', nombre: 'Una recuperación', detalle: 'Usas una de tus recuperaciones: no pagas nada', gratis: true, boton: `Confirmar ${p.hora}` };
}

/** El aviso de la lista de espera, para no prometer después de apuntarse lo que no se va a cumplir. */
export function avisoDeEspera(e: EstadoCobertura): string | null {
  return e.fase === 'lista' && e.cobertura.puede ? e.cobertura.avisoEspera ?? null : null;
}

/** Tras confirmar: lo que se ha gastado de verdad, leído por el servidor de la reserva ya creada. */
export function textoGastado(g: { nombre: string; quedan: number | null } | null | undefined): string | null {
  if (!g) return null;
  return `Has gastado 1 clase de ${g.nombre}.${g.quedan == null ? '' : ` Te ${g.quedan === 1 ? 'queda 1 clase' : `quedan ${g.quedan} clases`}.`}`;
}
