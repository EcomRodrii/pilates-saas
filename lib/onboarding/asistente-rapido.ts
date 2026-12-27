// ─────────────────────────────────────────────────────────────────────────────
// Lo que se conserva del asistente de bienvenida que hubo hasta el 27-dic-2026:
// las respuestas que ya están guardadas (con qué programa venía) y los valores
// de un estudio de Pilates corriente, que son los de «Tu primera clase».
//
// Puro y sin `@/`: se prueba con `node --test`.
// ─────────────────────────────────────────────────────────────────────────────

// ⚠️ Solo plataformas de GESTIÓN de estudio: con qué lleva HOY su agenda, sus
// alumnas y sus cobros (sale de los competidores de /comparativa más las dos respuestas
// honestas que no son un producto: la hoja de cálculo y no usar nada).
export const SIN_SOFTWARE = 'Todavía ninguno';
export const OTRO_SOFTWARE = 'Otro';
export const OPCIONES_SOFTWARE = [
  SIN_SOFTWARE, 'Bsport', 'TIMP', 'Eversports', 'Momence', 'Mindbody', 'Glofox', 'Bonsai', 'Lorari',
  'Excel o Google Sheets', OTRO_SOFTWARE,
] as const;
export const OPCIONES_CENTROS = ['1 estudio', '2-3 estudios', '4-10 estudios', 'Más de 10'] as const;

/** Lo más común en un estudio de Pilates: lo que viene puesto en «Tu primera clase» y se cambia con un toque. */
export const POR_DEFECTO: Readonly<{ salas: string; aforos: readonly string[]; duracion: string; clases: readonly string[] }> = {
  salas: '1 sala',
  aforos: ['8 plazas'],
  duracion: '55 minutos',
  clases: ['Reformer', 'Mat'],
};
