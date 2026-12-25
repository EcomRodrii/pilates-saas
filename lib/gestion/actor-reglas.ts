// Qué puede hacer cada rol en Tentare Manager (Fase 2, 21-dic-2026).
//
// Manager no tiene permisos propios: dice lo mismo que el panel (`permisos-reglas.ts`) y que la app de la
// instructora (`lista-clase.ts`), y lo junta en un solo sitio para las pantallas y los endpoints de
// `/api/gestion/*`. La cerradura es siempre el servidor; esto evita enseñar un botón que va a rebotar.
//
//   instructora  Sus clases. En la lista, solo «Asistió» y deshacerlo, dentro de la ventana de la lista
//                (decisión 14-sep-2026: «no vino» abre una falta y eso lo decide el estudio).
//   equipo       Propietaria, gerencia y recepción: toda su sede. Además marca «no vino», lo quita y corrige
//                después del cierre, igual que en el panel, que no pone límite. Solo con la clase ya abierta
//                (no se pasa lista de una clase de la semana que viene) y nunca en una cancelada.
//
// Dinero: lo ve quien lo ve en el panel (`puedeVerFinanzas`). La gerencia no, así que sus avisos van sin importe.
//
// Puro, sin I/O ni alias `@/`: lo prueba `node --test`.

import { puedeGestionarCalendario, puedeGestionarClientas, puedeGestionarEquipo, puedeVer, puedeVerFinanzas } from '../permisos-reglas.ts';
import { ventanaLista } from '../student/agenda-instructora.ts';
import { instructoraPuedeTocar, type EstadoFila } from '../asistencia/lista-clase.ts';

export type RolGestion = 'PROPIETARIO' | 'MANAGER' | 'RECEPCION' | 'INSTRUCTOR';
export type TipoActor = 'instructora' | 'equipo';
export type AccionLista = 'asistio' | 'deshacer' | 'no-vino' | 'quitar-no-vino';

export const ACCIONES_LISTA: readonly AccionLista[] = ['asistio', 'deshacer', 'no-vino', 'quitar-no-vino'];

export interface Capacidades {
  /** Ve la sede entera (calendario, llegadas). Si no, solo sus clases. */
  equipo: boolean;
  /** Marca y quita «no vino». */
  noVino: boolean;
  /** Lista y ficha de clientas. */
  clientes: boolean;
  /** Ve importes (penalizaciones, cobros). */
  verDinero: boolean;
  /** Tiene panel al que ir: la instructora no (su trabajo vive en Manager y en la app del estudio). */
  abrirPanel: boolean;
  /** Hoy en modo «Llegadas»: clase de ahora y siguiente, sin cifras de negocio. */
  llegadas: boolean;
  /** Cobros e Informes: quien en el panel ve el dinero Y los informes, o sea la propietaria. */
  negocio: boolean;
  /** El equipo: quién trabaja, sus fichas y las clases por cubrir. Propietaria y gerencia. */
  personal: boolean;
}

export function tipoDeActor(rol: RolGestion): TipoActor {
  return puedeGestionarCalendario(rol) ? 'equipo' : 'instructora';
}

export function capacidadesDe(rol: RolGestion): Capacidades {
  const equipo = tipoDeActor(rol) === 'equipo';
  return {
    equipo,
    noVino: equipo,
    clientes: puedeGestionarClientas(rol),
    verDinero: puedeVerFinanzas(rol),
    abrirPanel: equipo,
    llegadas: rol === 'RECEPCION',
    negocio: puedeVerFinanzas(rol) && puedeVer(rol, '/informes'),
    personal: puedeGestionarEquipo(rol),
  };
}

/** ¿Acepta el servidor esta acción sobre una fila en este estado? */
export function accionPermitida(actor: TipoActor, accion: AccionLista, fila: EstadoFila): boolean {
  if (actor === 'instructora') {
    if (!instructoraPuedeTocar(fila)) return false;
    if (accion === 'asistio') return fila === 'por-marcar';
    if (accion === 'deshacer') return fila === 'vino' || fila === 'vino-auto';
    return false;
  }
  switch (accion) {
    // También desde una falta: corregir tras el cierre es justo esto (quita la falta y la marca).
    case 'asistio': return fila === 'por-marcar' || fila === 'no-vino' || fila === 'sin-comprobar';
    case 'deshacer': return fila === 'vino' || fila === 'vino-auto';
    case 'no-vino': return fila === 'por-marcar';
    case 'quitar-no-vino': return fila === 'no-vino' || fila === 'sin-comprobar';
  }
}

/**
 * «No vino» abre una falta (y su penalización, si el estudio la cobra): nunca antes de que empiece la clase, aunque la
 * lista ya esté abierta para ir marcando llegadas. La app lo ofrece aún más tarde, al terminar.
 */
export function noVinoYaPuede(clase: { inicio: string }, ahoraMs: number): boolean {
  return ahoraMs >= Date.parse(clase.inicio);
}

/** El equipo corrige desde que abre la lista y sin cierre; nunca en una clase cancelada. */
export function equipoPuedeTocarClase(clase: { inicio: string; fin: string; cancelada: boolean }, ahoraMs: number): boolean {
  if (clase.cancelada) return false;
  return ahoraMs >= ventanaLista(clase).abreMs;
}
