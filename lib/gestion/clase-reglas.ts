// Textos de Tentare Manager al crear, mover o cancelar una clase y al decidir quién va a ella. Puro, sin I/O ni alias `@/`:
// lo prueba `node --test`.

import { textoTrasQuitar, type MarcaReserva } from '../plazas-fijas-cancelacion.ts';

/**
 * Qué ha chocado, según la restricción que devuelve Postgres (23P01): la de la instructora (0048) o la de la sala
 * (0074). Habla al EQUIPO («esa instructora»), no a la instructora que crea la suya.
 */
export function mensajeSolapeEquipo(detalle: string): string {
  if (detalle.includes('sesiones_instructor_sin_solape')) return 'Esa instructora ya tiene una clase a esa hora. Elige otro hueco u otra instructora.';
  if (detalle.includes('sesiones_sala_sin_solape')) return 'La sala está ocupada a esa hora. Elige otra sala u otra hora.';
  return 'Esa hora choca con otra clase. Elige otro hueco.';
}

export interface ResumenCancelacion {
  reservasCanceladas: number; porCorreo: number; sinCorreo: number; correoFallido: number; bonosSinDevolver: number;
  /** Asistencias ya registradas que se corrigieron al cancelar (ASISTIDA / «No vino»), y qué quedó por revisar a mano. */
  asistenciasCorregidas?: number; noVinoCorregidas?: number; penalizacionesAnuladas?: number;
  /** Con detalle SOLO para quien mueve dinero (propietaria, recepción): lo demás recibe `cobrosPorRevisar`. */
  penalizacionesARevisar?: number;
  /** Hay cobros de penalización que una persona con permiso de dinero debe revisar (sin cifras: la gerencia no ve el dinero). */
  cobrosPorRevisar?: boolean;
  /** Asistencias que no se pudieron corregir (siguen como estaban). */
  asistenciasSinCorregir?: number;
  /** Reservas de plataforma con la visita ya validada allí: la plataforma la conserva. */
  plataformaConVisita?: number;
}

/** Lo que se pide confirmar antes de cancelar una clase futura que ya tiene asistencias registradas. Dice lo que pasa de verdad. */
export function textoConfirmarCorreccion(c: { asistidas: number; noVino: number; penalizacionesConRecibo?: number; cobroEnCurso?: number }): string {
  const partes: string[] = [];
  if (c.asistidas > 0) partes.push(c.asistidas === 1 ? '1 asistencia registrada' : `${c.asistidas} asistencias registradas`);
  if (c.noVino > 0) partes.push(c.noVino === 1 ? '1 «No vino»' : `${c.noVino} «No vino»`);
  const base = `Esta clase tiene ${partes.join(' y ')}. Al cancelarla se corrigen: pasan a canceladas, la sesión vuelve al bono según la política del estudio, las penalizaciones sin cobrar se anulan y el historial se conserva. Las clientas reciben el aviso de cancelación.`;
  // Solo lo ve quien mueve dinero. Nunca se devuelve dinero solo ni se anula un recibo con rastro de cobro.
  if ((c.cobroEnCurso ?? 0) > 0) {
    return `${base} Hay ${c.cobroEnCurso === 1 ? 'una penalización con un cobro en curso' : `${c.cobroEnCurso} penalizaciones con un cobro en curso`} (enlace de pago, datáfono, tarjeta guardada o remesa): no se anula ni se reembolsa nada automáticamente y no se podrá iniciar otro cargo; si la clienta ya lo ha pagado o lo paga, queda en Cobros para que lo revises.`;
  }
  if ((c.penalizacionesConRecibo ?? 0) > 0) {
    return `${base} ${c.penalizacionesConRecibo === 1 ? 'Una penalización tiene' : `${c.penalizacionesConRecibo} penalizaciones tienen`} recibo: se conserva y no se vuelve a cobrar; si alguno ya estaba cobrado, queda en Cobros para que lo revises.`;
  }
  return base;
}

/**
 * Lo que se dice tras cancelar una clase: lo que el servidor contesta que salió, nunca lo que se pidió. Lo que quede por
 * arreglar (bono sin devolver, correo que no salió) va primero y como error; la confirmación, después.
 */
export function textoTrasCancelar(r: ResumenCancelacion): { texto: string; error: boolean } {
  const pendiente: string[] = [];
  if (r.bonosSinDevolver > 0) {
    pendiente.push(r.bonosSinDevolver === 1
      ? 'No hemos podido devolver la sesión al bono de una clienta: revísalo en su ficha.'
      : `No hemos podido devolver la sesión al bono de ${r.bonosSinDevolver} clientas: revísalo en sus fichas.`);
  }
  if (r.correoFallido > 0) {
    pendiente.push(r.correoFallido === 1
      ? 'A 1 clienta no le ha llegado el correo: avísala.'
      : `A ${r.correoFallido} clientas no les ha llegado el correo: avísalas.`);
  }
  if ((r.asistenciasSinCorregir ?? 0) > 0) {
    pendiente.push(r.asistenciasSinCorregir === 1
      ? 'No hemos podido corregir 1 asistencia registrada: sigue como estaba, revísala. Abre la clase y pulsa «Completar la cancelación» para reintentarlo.'
      : `No hemos podido corregir ${r.asistenciasSinCorregir} asistencias registradas: siguen como estaban, revísalas. Abre la clase y pulsa «Completar la cancelación» para reintentarlo.`);
  }
  if ((r.plataformaConVisita ?? 0) > 0) {
    pendiente.push(r.plataformaConVisita === 1
      ? 'Una reserva de Wellhub tenía la visita ya validada allí: la plataforma conserva el check-in, avísala.'
      : `${r.plataformaConVisita} reservas de Wellhub tenían la visita ya validada allí: la plataforma conserva el check-in, avísala.`);
  }
  // Una penalización con un cobro hecho, en marcha o devuelto por el banco no se anula ni se devuelve sola: se dice y se manda a Cobros.
  if ((r.penalizacionesARevisar ?? 0) > 0) {
    pendiente.push(r.penalizacionesARevisar === 1
      ? 'Una penalización de «No vino» tenía un cobro hecho, en marcha o devuelto por el banco: no se ha tocado, revísala en Cobros.'
      : `${r.penalizacionesARevisar} penalizaciones de «No vino» tenían un cobro hecho, en marcha o devuelto por el banco: no se han tocado, revísalas en Cobros.`);
  } else if (r.cobrosPorRevisar) {
    // La gerencia no mueve dinero: no ve cifras ni decide el recibo; se le dice a quién avisar.
    pendiente.push('Hay penalizaciones de «No vino» con un cobro por revisar: avisa a recepción o a la propietaria.');
  }
  if (pendiente.length > 0) return { texto: `${pendiente.join(' ')} La clase sí está cancelada.`, error: true };
  if (r.reservasCanceladas === 0) return { texto: 'Clase cancelada · nadie tenía reserva.', error: false };
  const reservas = r.reservasCanceladas === 1 ? '1 reserva cancelada' : `${r.reservasCanceladas} reservas canceladas`;
  const canales = [
    r.porCorreo > 0 ? `${r.porCorreo} por correo` : '',
    r.sinCorreo > 0 ? `${r.sinCorreo} sin correo` : '',
  ].filter(Boolean);
  const corregidas = (r.asistenciasCorregidas ?? 0) + (r.noVinoCorregidas ?? 0);
  const correccion = corregidas > 0 ? ` · ${corregidas === 1 ? '1 asistencia corregida' : `${corregidas} asistencias corregidas`}` : '';
  return { texto: `Clase cancelada · ${reservas}${correccion}${canales.length ? ` · avisos: ${canales.join(', ')}` : ''}`, error: false };
}

// ── Quitar a alguien de la clase y decir quién la da ───────────────────────────

/** Lo que contesta el servidor al quitar: la política de cancelación y las recuperaciones las decide él. */
export type RespuestaAlQuitar = Parameters<typeof textoTrasQuitar>[0] & { yaCancelada?: boolean; bonoDevuelto?: boolean; tardia?: boolean };

export function textoAlQuitar(r: RespuestaAlQuitar, estaba: 'CONFIRMADA' | 'LISTA_ESPERA', marca: MarcaReserva): string {
  if (r.yaCancelada) return 'Ya no estaba en la clase.';
  if (estaba === 'LISTA_ESPERA') return 'Fuera de la lista de espera.';
  const principal = textoTrasQuitar(r, marca) ?? 'Quitada de la clase';
  const sesion = r.bonoDevuelto ? 'la sesión vuelve a su bono' : r.tardia ? 'fuera de plazo: se aplica tu política de cancelación' : null;
  return `${[principal, sesion].filter(Boolean).join(' · ')}.`;
}

/** `alumnas`: el recuento de avisos a quien estaba apuntado, si el estudio los tiene encendidos. */
export function textoAlAsignar(nombre: string, alumnas: unknown): string {
  const a = (alumnas && typeof alumnas === 'object' ? alumnas : {}) as { total?: number; avisadas?: number; skipped?: boolean; desactivado?: boolean };
  const avisos = a.skipped ? null
    : a.desactivado ? 'a los clientes no se les ha avisado: lo tienes apagado'
      : (a.total ?? 0) > 0 ? `avisados ${a.avisadas ?? 0} de ${a.total} clientes` : null;
  return `${[`La clase la da ${nombre}`, avisos].filter(Boolean).join(' · ')}.`;
}

/** Plazas de UNA clase desde Manager. El mínimo es el del panel (una clase sin plazas no se puede reservar). */
export const AFORO_MAXIMO_MANAGER = 500;
export function aforoValido(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= AFORO_MAXIMO_MANAGER;
}

export interface AvisoAforo { ocupadas: number; aforo: number; capacidadSala: number | null }

/** Lo que pide confirmación antes de guardar: menos plazas que reservas, o más de las que caben en la sala. */
export function aforoPideConfirmacion(c: AvisoAforo): boolean {
  return c.aforo < c.ocupadas || (c.capacidadSala != null && c.aforo > c.capacidadSala);
}

/**
 * ¿Falta confirmar? `aceptadas` son las reservas que se le enseñaron a quien confirmó (`null`: no ha confirmado nada).
 * Si ha entrado alguna más, la confirmación ya no vale.
 */
export function faltaConfirmarAforo(c: AvisoAforo, aceptadas: number | null): boolean {
  if (aceptadas == null) return aforoPideConfirmacion(c);
  return c.ocupadas > Math.max(c.aforo, aceptadas);
}

export function textoConfirmarAforo(c: AvisoAforo): string {
  const partes: string[] = [];
  if (c.aforo < c.ocupadas) {
    const sobran = c.ocupadas - c.aforo;
    partes.push(`Ya hay ${c.ocupadas} plazas reservadas: ${sobran === 1 ? '1 quedará' : `${sobran} quedarán`} por encima del aforo. No se cancela ni se mueve a nadie.`);
  }
  if (c.capacidadSala != null && c.aforo > c.capacidadSala) partes.push(`La sala tiene ${c.capacidadSala} plazas.`);
  return partes.join(' ');
}

/** Subir el aforo NO apunta a nadie de la lista de espera: se dice, para que se ofrezca la plaza a mano. */
export function textoTrasAforo(r: { aforo: number; anterior: number; ocupadas: number; enEspera: number; sinCambios: boolean }): string {
  if (r.sinCambios) return 'No había nada que cambiar.';
  const base = `Aforo guardado: ${r.aforo}. Solo para esta clase.`;
  if (r.enEspera > 0 && r.aforo > r.anterior && r.aforo > r.ocupadas) {
    return `${base} Nadie pasa solo de la lista de espera: ofrece la plaza desde esta pantalla.`;
  }
  return base;
}
