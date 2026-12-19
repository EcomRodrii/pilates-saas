import type { SupabaseClient } from '@supabase/supabase-js';

// Rastro de los accesos a información bancaria (tabla `banco_accesos_auditoria`, solo servidor, append-only).
// Quién (usuario y rol), de qué estudio, cuándo (hora del servidor), qué operación, sobre qué y para qué. NUNCA el IBAN,
// ni su cifrado, ni el titular: ids y cantidades.
//
// Dos modos de fallo, a propósito:
//  · `registrarAccesoBancario` es ESTRICTO: si no se puede anotar, devuelve false y quien llama NO entrega el dato
//    (descifrados, descargas, exportaciones: sin rastro no hay acceso).
//  · `registrarAccesoBancarioSinBloquear` es para lecturas enmascaradas: el fallo se avisa por log pero no corta el panel.

export type OperacionBancaria = 'LECTURA' | 'CONSULTA' | 'DESCIFRADO' | 'DESCARGA' | 'EXPORTACION' | 'ESCRITURA' | 'RECIFRADO';
export type ObjetoBancario = 'MANDATO_SEPA' | 'CUENTA_ACREEDORA';

export interface AccesoBancario {
  studioId: string;
  userId: string | null;
  rol: string | null;
  operacion: OperacionBancaria;
  objeto: ObjetoBancario;
  objetoId?: string | null;
  cantidad?: number | null;
  /** Para qué se accede, en una frase: «generar la remesa SEPA», «actualizar la cuenta acreedora»… */
  finalidad: string;
  /** Ruta o proceso: 'api/cobros/mandatos-sepa/remesa'. */
  origen: string;
}

export function filaAccesoBancario(a: AccesoBancario) {
  return {
    studio_id: a.studioId, user_id: a.userId, rol: a.rol, operacion: a.operacion, objeto: a.objeto,
    objeto_id: a.objetoId ?? null, cantidad: a.cantidad ?? null, finalidad: a.finalidad.trim(), origen: a.origen,
  };
}

export async function registrarAccesoBancario(admin: SupabaseClient, a: AccesoBancario): Promise<boolean> {
  try {
    const { error } = await admin.from('banco_accesos_auditoria').insert(filaAccesoBancario(a));
    if (error) { console.error('[acceso-bancario] no se pudo anotar', a.operacion, a.objeto, error.code ?? ''); return false; }
    return true;
  } catch (e) {
    console.error('[acceso-bancario] no se pudo anotar', a.operacion, a.objeto, e instanceof Error ? e.name : '');
    return false;
  }
}

export async function registrarAccesoBancarioSinBloquear(admin: SupabaseClient, a: AccesoBancario): Promise<void> {
  await registrarAccesoBancario(admin, a);
}
