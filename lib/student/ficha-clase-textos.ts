// Las frases de la ficha de una clase (P10). Puras, sin nada nativo (ficha-clase-textos.test.ts).

import { horaFin } from './formato.ts';

const NIVEL: Record<string, string> = {
  Todos: 'Todos los niveles',
  Iniciación: 'Nivel iniciación',
  Medio: 'Nivel medio',
  Avanzado: 'Nivel avanzado',
};

/**
 * El antetítulo bajo la foto: solo el nivel. Antes era «Reformer · nivel todos», y `clase.tipo` y `clase.nombre` son el
 * MISMO campo (`proyectarClases`): el nombre salía dos veces, una encima de la otra.
 */
export function antetituloClase(nivel: string): string {
  return NIVEL[nivel] ?? NIVEL.Todos;
}

const SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «09:05» → «9:05»: la hora como se dice, sin el cero de delante. */
export const horaCorta = (hora: string): string => hora.replace(/^0(?=\d)/, '');

/** «29 de dic de 2026 8:00 — 9:00»: cuándo, entero. Lo que dura va en su propia fila, justo debajo. */
export function textoCuando(c: { fecha: string; hora: string; duracionMin: number }): string {
  const horas = `${horaCorta(c.hora)} — ${horaCorta(horaFin(c.hora, c.duracionMin))}`;
  const [a, m, d] = c.fecha.split('-').map(Number);
  // Una fecha que no se puede leer no se inventa: quedan las horas.
  return MES[m - 1] && d && a ? `${d} de ${MES[m - 1]} de ${a} ${horas}` : horas;
}

/** «mar., 29 dic»: el día en las tarjetas de la «Reserva». */
export function diaCorto(fecha: string): string {
  const dia = new Date(`${fecha}T12:00:00Z`);
  return Number.isNaN(dia.getTime()) ? '' : `${SEMANA[dia.getUTCDay()]}., ${dia.getUTCDate()} ${MES[dia.getUTCMonth()]}`;
}

/** «55 min», «1 hora», «1 h 30 min», «2 horas». */
export function textoDuracion(min: number): string {
  const h = Math.floor(min / 60);
  const resto = min % 60;
  if (h === 0) return `${min} min`;
  return resto ? `${h} h ${resto} min` : `${h} ${h === 1 ? 'hora' : 'horas'}`;
}

/**
 * Dónde: la sala en la primera línea («Sala 1 · Estudio Alma») y la dirección debajo. Sin sala, solo el estudio; sin
 * dirección, sin segunda línea (y sin «Cómo llegar»: no hay a dónde llevarla).
 */
export function textoDonde(estudio: { nombre: string; direccion?: string | null }, sala: string): { linea: string; sub: string | null } {
  const direccion = (estudio.direccion ?? '').trim();
  return { linea: sala.trim() ? `${sala.trim()} · ${estudio.nombre}` : estudio.nombre, sub: direccion || null };
}

/**
 * Lo que se busca en Mapas: «Calle Larios 1, Marbella». Con la ciudad, una calle que se repite en media España no lleva
 * a otra ciudad. Lo usan la ficha y la tarjeta de Inicio, con la MISMA regla.
 */
export function consultaMapa(direccion: string | null | undefined, ciudad: string | null | undefined): string {
  return [direccion, ciudad].map((s) => (s ?? '').trim()).filter(Boolean).join(', ');
}

/**
 * «Quedan 3 plazas de 10». Con la clase empezada o terminada (`cerrada`), solo el aforo: las libres ya no se pueden coger
 * (el servidor rechaza una clase empezada), así que anunciarlas sería ofrecer algo que no hay (RES-11).
 */
export function textoPlazas(capacidad: number, libres: number, cerrada: boolean): string {
  const plazas = `${capacidad} ${capacidad === 1 ? 'plaza' : 'plazas'}`;
  if (cerrada) return plazas;
  if (libres <= 0) return `Completa: ${plazas}`;
  return libres === 1 ? `Queda 1 plaza de ${capacidad}` : `Quedan ${libres} plazas de ${capacidad}`;
}

/**
 * La política de cancelación de ESTA clase, con la ventana ya resuelta (tipo ?? estudio). «Cancelación gratis hasta N h
 * antes» es verdad: antes de esa ventana no se detecta ninguna penalización. El importe por cancelar tarde lo cuenta
 * Mis clases al cancelar (decisión: la ficha no habla de dinero en este bloque).
 */
export function textoCancelacion(aviso: { devolveriaCredito: boolean; horasVentana: number }, opciones: { gastaSesion?: boolean } = {}): string {
  if (aviso.devolveriaCredito) return `Cancelación gratis hasta ${aviso.horasVentana} h antes`;
  // A quien viene con su cuota (o con su clase fija) no se le gasta ninguna sesión: «no se devuelve la sesión» le hablaba
  // de algo que no tiene. Lo que sí es verdad es que cancelar ya es tarde.
  return opciones.gastaSesion === false
    ? `Quedan menos de ${aviso.horasVentana} h: cancelar ahora ya es tarde`
    : 'Ya no se devuelve la sesión si cancelas';
}

/** «+10 créditos al asistir», con el nombre que el estudio da a sus créditos (ya resuelto). */
export function textoCreditosAlAsistir(n: number, nombreCreditos: string): string {
  return `+${n} ${nombreCreditos} al asistir`;
}
