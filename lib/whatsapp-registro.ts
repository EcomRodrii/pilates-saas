// Reglas puras del registro del número, para el servidor y para la pantalla.
export const MAX_REGISTROS = 10;
const VENTANA_MS = 72 * 3_600_000;

/** Registros pedidos a Meta para ese número en las últimas 72 h (Meta admite 10). */
export function historialDeRegistros(config: Record<string, string>, phoneId: string, ahora: number): number[] {
  try {
    const v: unknown = JSON.parse(config.registroHistorial || '{}');
    const lista = (v as Record<string, unknown>)[phoneId];
    return Array.isArray(lista) ? lista.filter((t): t is number => typeof t === 'number' && t > ahora - VENTANA_MS) : [];
  } catch { return []; }
}

/** El historial con la lista de ese número cambiada, sin perder la de los demás. */
export function conHistorial(config: Record<string, string>, phoneId: string, lista: number[]): string {
  let previo: Record<string, unknown> = {};
  try { previo = JSON.parse(config.registroHistorial || '{}') as Record<string, unknown>; } catch { /* ilegible: se empieza */ }
  return JSON.stringify({ ...previo, [phoneId]: lista });
}

/** Códigos de Meta ante los que no sirve insistir. */
export function motivoDeBloqueo(codigo: number | undefined): 'pin' | 'permiso' | 'limite' | null {
  if (codigo === undefined) return null;
  if ([133005, 133008, 133009, 131031].includes(codigo)) return 'pin';
  if (codigo === 133016) return 'limite';
  return [0, 3, 10, 190, 131005].includes(codigo) || (codigo >= 200 && codigo <= 299) ? 'permiso' : null;
}

/** Lo que ve la propietaria mientras el número no está confirmado. */
export function textoPendiente(config: Record<string, string>): string {
  const inicio = 'Falta confirmar el número: los recordatorios por WhatsApp no salen todavía.';
  if (config.registroBloqueado === 'pin') return `${inicio} Quita el PIN de verificación en dos pasos en WhatsApp Manager y vuelve a conectar.`;
  if (config.registroBloqueado === 'permiso') return `${inicio} El permiso de Meta ha caducado: vuelve a conectar.`;
  if (historialDeRegistros(config, config.phoneId, Date.now()).length >= MAX_REGISTROS) {
    return `${inicio} Meta no admite más intentos durante 72 horas.`;
  }
  if (config.registroDiscrepancia) return `${inicio} Meta da datos distintos sobre si el número está en la app del móvil; no tocamos nada hasta aclararlo.`;
  return `${inicio} Meta aún no lo da por conectado.`;
}
