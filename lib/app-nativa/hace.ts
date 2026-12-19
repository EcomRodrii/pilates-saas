import { diaEnEstudio } from '../calendario-hora-estudio.ts';

const corta = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' });
const conAnio = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Madrid' });

const dias = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);

/**
 * Cuándo se publicó, como lo diría una persona y por días del estudio (no por horas): «Hoy», «Ayer», «Hace 3 días»;
 * de una semana para atrás, la fecha («10 ago»), con año solo si no es el actual.
 */
export function hace(iso: string, ahora: Date = new Date()): string {
  const d = dias(diaEnEstudio(ahora), diaEnEstudio(iso));
  if (d <= 0) return 'Hoy';
  if (d === 1) return 'Ayer';
  if (d < 7) return `Hace ${d} días`;
  const mismoAnio = diaEnEstudio(ahora).slice(0, 4) === diaEnEstudio(iso).slice(0, 4);
  return (mismoAnio ? corta : conAnio).format(new Date(iso)).replace('.', '');
}
