// El primer día en que un estudio avisado quedará en pausa. Puro: se prueba con `node --test`.
// Espejo de `estudios_en_pausa()`: 30 días sin uso, y nunca antes del 18-dic-2026.
const PRIMER_DIA = '2026-12-18';

export function fechaPausa(dias: number, ahora: Date): string {
  const porDias = new Date(ahora.getTime() + Math.max(30 - dias, 1) * 86_400_000);
  const dia = porDias.toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
  const elegido = dia < PRIMER_DIA ? PRIMER_DIA : dia;
  return new Date(`${elegido}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' });
}
