// Interruptor de la IA que recibe DATOS DE SALUD.
//
// Tres rutas mandan texto de salud a Anthropic (aunque sin nombres):
// /api/ai/ficha-clinica-socio, /api/ai/ficha-clinica-clase y /api/ai/instructor-note.
// Mientras no haya un acuerdo con Anthropic como subencargado que las cubra
// (el borrador del acuerdo de encargo lo deja fuera, cláusulas 5.3 y 10.3), esas
// rutas NO envían nada: contestan antes de construir el prompt. Se activan solo
// poniendo IA_DATOS_SALUD_ACTIVA=si en el entorno (decisión de Marcos, no del código).
import { NextResponse } from 'next/server';

export const MENSAJE_IA_SALUD_APAGADA =
  'La redacción con IA de datos de salud está desactivada mientras se cierra el acuerdo con el proveedor de IA. '
  + 'Puedes escribirlo a mano.';

export function iaDatosDeSaludActiva(env: Record<string, string | undefined> = process.env): boolean {
  return env.IA_DATOS_SALUD_ACTIVA?.trim().toLowerCase() === 'si';
}

/** `null` si está activa; si no, la respuesta 503 que la ruta devuelve sin tocar el proveedor. */
export function bloqueoIaDatosDeSalud(env: Record<string, string | undefined> = process.env): NextResponse | null {
  if (iaDatosDeSaludActiva(env)) return null;
  return NextResponse.json({ error: MENSAJE_IA_SALUD_APAGADA, codigo: 'IA_SALUD_APAGADA' }, { status: 503 });
}
