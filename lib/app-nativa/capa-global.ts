// La capa global de la app Tentare: entrar, Inicio, Buscar, Cuenta. Es el único diseño de la app de la alumna.

/** El interruptor de la capa nueva ya solo lo mira `/reservar` (web pública); en la app de la alumna no hay otro diseño. */
export const encendidaDeSerie = (interruptor: string | undefined): boolean => interruptor?.trim() !== 'off';

/** Dijo «No tengo estudio»: no se le vuelve a preguntar el código en este móvil. */
export const CLAVE_SIN_ESTUDIO = 'tentare:sin-estudio';

export interface ReservaConSesion {
  studio_id: string;
  sesiones: { inicio: string; tipo_clase_id: string | null; instructor_id: string | null; cancelada: boolean | null };
}

/** Las próximas clases de la cuenta, de todos sus estudios, por hora. */
export function proximasDe<T extends ReservaConSesion>(reservas: readonly T[], ahora: Date, cuantas = 3): T[] {
  return reservas
    .filter((r) => !r.sesiones.cancelada && new Date(r.sesiones.inicio) > ahora)
    .sort((a, b) => Date.parse(a.sesiones.inicio) - Date.parse(b.sesiones.inicio))
    .slice(0, cuantas);
}
