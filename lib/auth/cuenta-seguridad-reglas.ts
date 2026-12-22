// Mi perfil · lo que enseña «Cuenta y seguridad» (reglas puras, sin imports de Next ni de `@/`).

export interface SesionAbierta {
  id: string; dispositivo: string; ip: string | null; creadaEn: string; ultimaEn: string; esEsta: boolean;
}

export const TIPOS_ACTIVIDAD = {
  contrasena_cambiada: 'Contraseña cambiada',
  email_cambiado: 'Email de acceso cambiado',
  doble_factor_activado: 'Verificación en dos pasos activada',
  doble_factor_desactivado: 'Verificación en dos pasos desactivada',
  metodo_conectado: 'Método de acceso conectado',
  metodo_desconectado: 'Método de acceso desconectado',
} as const;

export interface ActividadCuenta { tipo: keyof typeof TIPOS_ACTIVIDAD; detalle: string | null; en: string }

export function textoActividad(a: Pick<ActividadCuenta, 'tipo' | 'detalle'>): string {
  const texto = TIPOS_ACTIVIDAD[a.tipo] ?? 'Cambio en tu cuenta';
  const proveedor = a.detalle === 'google' ? 'Google' : a.detalle === 'apple' ? 'Apple' : null;
  return proveedor ? `${texto}: ${proveedor}` : texto;
}

export interface PasoSeguridad { id: 'doble-factor' | 'google'; texto: string; hecho: boolean }

/**
 * Los pasos para reforzar la cuenta: solo cosas que Tentare tiene de verdad.
 */
export function pasosSeguridad(p: { dosPasos: boolean; google: boolean }): PasoSeguridad[] {
  return [
    { id: 'doble-factor', texto: 'Activa la verificación en dos pasos para que no baste con tu contraseña', hecho: p.dosPasos },
    { id: 'google', texto: 'Conecta Google como segunda forma de entrar, por si olvidas la contraseña', hecho: p.google },
  ];
}

export function nivelSeguridad(pasos: readonly PasoSeguridad[]): 'bajo' | 'medio' | 'alto' {
  // Manda el segundo paso: sin él, Google solo añade otra puerta, no protege más.
  if (!pasos.find(p => p.id === 'doble-factor')?.hecho) return 'bajo';
  return pasos.every(p => p.hecho) ? 'alto' : 'medio';
}

/** Por qué no se cierra esa sesión desde la lista, o `null` si se puede. La propia se deja con «Cerrar sesión». */
export function motivoNoCerrar(id: string | null, sesionPropia: string | null): string | null {
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return 'Falta qué sesión cerrar';
  return id.toLowerCase() === sesionPropia?.toLowerCase() ? 'Para salir de este dispositivo usa «Cerrar sesión».' : null;
}
