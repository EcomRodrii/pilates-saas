'use client';

// Dos cosas más que se deciden en Tentare Manager: las peticiones de clase fija y renovar una clase que se acaba. Son
// las rutas del panel, con sus permisos; los textos que comparten están en `plazas-fijas-solicitudes` y `series-renovacion`.

import { comprobar, leerOpcionesClase, llamar, type SesionGestion } from '@/lib/gestion/cliente';
import { escribir, type Hecho } from '@/lib/gestion/cliente-clase';
import type { PeticionParaDecidir } from '@/lib/plazas-fijas-solicitudes';
import { nombreSerie, type ResultadoRenovarSerie, type SeriePorRenovar } from '@/lib/series-renovacion';

const PETICIONES = '/api/plazas-fijas/solicitudes';
const RENOVAR = '/api/series/renovar';

export interface PeticionClaseFija extends PeticionParaDecidir { id: string; socioId: string; socia: string; franja: string }

/** La más antigua, primero. */
export async function leerPeticiones(): Promise<PeticionClaseFija[]> {
  const res = await llamar(PETICIONES);
  comprobar(res, 'plazas-fijas/solicitudes');
  return ((await res.json()) as { peticiones: PeticionClaseFija[] }).peticiones;
}

/**
 * Si la pantalla ya enseña que pasa de su límite, aprobar es aceptarlo. Si pasa ahora y no al pedirla, el servidor contesta
 * `SUPERA_LIMITE` y se decide otra vez. Repetir es seguro: solo resuelve lo que sigue pendiente.
 */
export const decidirPeticion = (p: PeticionClaseFija, aprobar: boolean, motivo: string): Promise<Hecho> =>
  escribir(PETICIONES, { id: p.id, aprobar, motivo: aprobar ? null : motivo.trim() || null, confirmarLimite: p.superaLimite },
    'No se ha guardado. Vuelve a intentarlo.', (d) => (typeof d.mensaje === 'string' ? d.mensaje : 'Hecho'),
    'Se ha cortado antes de saber si se ha guardado. Vuelve a pulsar: si ya estaba hecho, te lo diremos.');

export interface SerieConNombre extends SeriePorRenovar { nombre: string }

/** Las que terminan en los próximos 30 días, o terminaron hace poco. Sin los nombres (si no se pueden leer) se ven el día y la hora. */
export async function leerSeriesPorRenovar(sesion: SesionGestion): Promise<SerieConNombre[]> {
  const [res, opciones] = await Promise.all([llamar(RENOVAR), leerOpcionesClase(sesion)]);
  comprobar(res, 'series/renovar');
  const { tipos, salas } = opciones && opciones !== 'no-puede' ? opciones : { tipos: [], salas: [] };
  return ((await res.json()) as { series: SeriePorRenovar[] }).series.map((s) => ({
    ...s, nombre: nombreSerie(s, (id) => tipos.find((t) => t.id === id)?.nombre, (id) => salas.find((x) => x.id === id)?.nombre),
  }));
}

export type Renovacion = { ok: true; resultado: ResultadoRenovarSerie } | Extract<Hecho, { ok: false }>;

async function conResultado(cuerpo: Record<string, unknown>, respaldo: string, sinConfirmar: string): Promise<Renovacion> {
  const vuelta: { resultado?: ResultadoRenovarSerie } = {};
  const r = await escribir(RENOVAR, cuerpo, respaldo, (d) => { vuelta.resultado = d.resultado as ResultadoRenovarSerie | undefined; return ''; }, sinConfirmar);
  if (!r.ok) return r;
  return vuelta.resultado ? { ok: true, resultado: vuelta.resultado } : { ok: false, error: respaldo };
}

const SIN_SIMULAR = 'No hemos podido mirar el calendario.';
/** Lo que haría renovar, sin crear nada. `null`: las mismas semanas que la última vez. */
export const simularRenovacion = (serieId: string, semanas: number | null) =>
  conResultado({ serieId, accion: 'simular', semanas }, SIN_SIMULAR, SIN_SIMULAR);

/** `periodoVisto`: lo que se ha revisado. Si ya se ha renovado (otra persona, o un reintento), el servidor no crea otra tanda. */
export const renovarSerie = (serieId: string, semanas: number, periodoVisto: number) =>
  conResultado({ serieId, accion: 'renovar', semanas, periodoVisto }, 'No se ha podido renovar la clase.',
    'Se ha cortado antes de saber si se ha renovado. Vuelve a pulsar: no se crearán dos veces.');

export const noRenovarSerie = (serieId: string): Promise<Hecho> =>
  escribir(RENOVAR, { serieId, accion: 'no_renovar' }, 'No se ha guardado. Vuelve a intentarlo.',
    () => 'No te lo volveremos a recordar.', 'Se ha cortado antes de saber si se ha guardado. Vuelve a pulsar.');
