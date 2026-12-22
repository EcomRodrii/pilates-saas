// Códigos para cambiar el email o la contraseña de la cuenta: la parte que habla con la base de datos
// (migración 20261219130000_codigos_cambio_cuenta). Solo servidor, con service_role.
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  caducidadCodigo, codigoDesdeEntero, esperaParaReenviar, formatoCodigoValido, MAX_INTENTOS,
  type Proposito, type ResultadoCambio,
} from './cambio-acceso-reglas.ts';

type Db = Pick<SupabaseClient, 'from' | 'rpc'>;
const TABLA = 'codigos_cambio_cuenta';

/**
 * HMAC con el secreto del servidor, atado a la cuenta, al propósito y al buzón al que se mandó: un código
 * de contraseña no vale para el email, ni el del buzón actual para el nuevo, ni para otro email nuevo.
 */
export function hashCodigo(secreto: string, p: { userId: string; proposito: Proposito; destino: string; codigo: string }): string {
  if (!secreto) throw new Error('sin secreto para el código');
  return createHmac('sha256', secreto)
    .update(`cambio-cuenta:v1:${p.userId}:${p.proposito}:${p.destino.toLowerCase()}:${p.codigo}`).digest('hex');
}

const nuevoCodigo = () => codigoDesdeEntero(randomInt(0, 1_000_000));

export type ResultadoPedir =
  | { espera: number }
  | { codigo: string; codigoNuevo: string | null };

/**
 * Crea (o sustituye) el código de este propósito. Devuelve los códigos en claro para enviarlos: es la única
 * vez que existen fuera del correo. Un reenvío no sale antes de 30 s del anterior.
 *   · contraseña: un código, al email de la cuenta.
 *   · email: uno al email de la cuenta y otro a `emailNuevo`.
 */
export async function pedirCodigo(db: Db, p: {
  userId: string; emailCuenta: string; proposito: Proposito; emailNuevo?: string | null; secreto: string; ahora?: Date;
}): Promise<ResultadoPedir> {
  const ahora = p.ahora ?? new Date();
  if (p.proposito === 'email' && !p.emailNuevo) throw new Error('falta el email nuevo');
  const { data: actual, error } = await db.from(TABLA).select('enviado_en, usado_en')
    .eq('auth_user_id', p.userId).eq('proposito', p.proposito).maybeSingle();
  if (error) throw new Error(`leer código: ${error.message}`);
  if (actual && !actual.usado_en) {
    const espera = esperaParaReenviar(actual.enviado_en as string, ahora);
    if (espera > 0) return { espera };
  }
  const codigo = nuevoCodigo();
  const codigoNuevo = p.proposito === 'email' ? nuevoCodigo() : null;
  const { error: errorAlta } = await db.from(TABLA).upsert({
    auth_user_id: p.userId, proposito: p.proposito,
    email_nuevo: p.proposito === 'email' ? p.emailNuevo : null,
    codigo_hash: hashCodigo(p.secreto, { userId: p.userId, proposito: p.proposito, destino: p.emailCuenta, codigo }),
    codigo_nuevo_hash: codigoNuevo
      ? hashCodigo(p.secreto, { userId: p.userId, proposito: p.proposito, destino: p.emailNuevo as string, codigo: codigoNuevo })
      : null,
    intentos: 0, enviado_en: ahora.toISOString(), caduca_en: caducidadCodigo(ahora).toISOString(), usado_en: null,
  }, { onConflict: 'auth_user_id,proposito' });
  if (errorAlta) throw new Error(`guardar código: ${errorAlta.message}`);
  return { codigo, codigoNuevo };
}

/** Si el correo no llegó a salir: que el código no quede vivo sin que nadie lo tenga. */
export async function anularCodigo(db: Db, userId: string, proposito: Proposito): Promise<void> {
  await db.from(TABLA).delete().eq('auth_user_id', userId).eq('proposito', proposito);
}

function igual(esperado: string | null | undefined, recibido: string): boolean {
  const a = Buffer.from(String(esperado ?? ''), 'hex');
  const b = Buffer.from(recibido, 'hex');
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

type Fila = { estado?: string; codigo_hash?: string | null; codigo_nuevo_hash?: string | null; email_nuevo?: string | null };

/** Cuenta un intento con la fila bloqueada y la devuelve solo si el código sigue vivo. */
async function intentar(db: Db, userId: string, proposito: Proposito):
  Promise<{ resultado: 'vivo'; fila: Fila } | { resultado: 'caducado' | 'agotado' | 'sin_codigo' }> {
  const { data, error } = await db.rpc('intento_codigo_cambio_cuenta', {
    p_usuario: userId, p_proposito: proposito, p_max_intentos: MAX_INTENTOS,
  });
  if (error) throw new Error(`intento de código: ${error.message}`);
  const fila = (Array.isArray(data) ? data[0] : data) as Fila | null;
  if (fila?.estado === 'vivo') return { resultado: 'vivo', fila };
  return { resultado: fila?.estado === 'caducado' || fila?.estado === 'agotado' ? fila.estado : 'sin_codigo' };
}

/**
 * Primer paso del cambio de email: ¿es bueno el código del buzón ACTUAL? No lo gasta ni cambia nada; el cambio
 * sigue pidiendo los dos (`comprobarCodigo`). Cuenta intento como cualquier otra prueba del mismo código.
 */
export async function comprobarCodigoActual(db: Db, p: {
  userId: string; emailCuenta: string; codigo: unknown; secreto: string;
}): Promise<ResultadoCambio> {
  if (!formatoCodigoValido(p.codigo)) return 'incorrecto';
  const r = await intentar(db, p.userId, 'email');
  if (r.resultado !== 'vivo') return r.resultado;
  const recibido = hashCodigo(p.secreto, { userId: p.userId, proposito: 'email', destino: p.emailCuenta, codigo: p.codigo as string });
  return igual(r.fila.codigo_hash, recibido) ? 'ok' : 'incorrecto';
}

/**
 * Comprueba el código (y, para el email, también el del buzón nuevo) y lo gasta. Solo con 'ok' se puede
 * cambiar nada; con el email, devuelve a cuál se pidió cambiar — el de la fila, nunca uno del cuerpo.
 *   1. `intento_codigo_cambio_cuenta` cuenta el intento con la fila bloqueada (los dos códigos gastan el
 *      mismo intento: no se puede ir probando uno con el otro ya acertado).
 *   2. Se comparan aquí en tiempo constante.
 *   3. `gastar_codigo_cambio_cuenta` lo gasta con compare-and-set: dos peticiones a la vez, solo una pasa.
 * Lanza si la base de datos falla: quien llama responde error y no cambia nada.
 */
export async function comprobarCodigo(db: Db, p: {
  userId: string; emailCuenta: string; proposito: Proposito; codigo: unknown; codigoNuevo?: unknown; secreto: string;
}): Promise<{ resultado: Exclude<ResultadoCambio, 'ok'> } | { resultado: 'ok'; emailNuevo: string | null }> {
  if (!formatoCodigoValido(p.codigo)) return { resultado: 'incorrecto' };
  if (p.proposito === 'email' && !formatoCodigoValido(p.codigoNuevo)) return { resultado: 'incorrecto' };
  const r = await intentar(db, p.userId, p.proposito);
  if (r.resultado !== 'vivo') return { resultado: r.resultado };
  const fila = r.fila;
  const recibido = hashCodigo(p.secreto, { userId: p.userId, proposito: p.proposito, destino: p.emailCuenta, codigo: p.codigo as string });
  let bueno = igual(fila.codigo_hash, recibido);
  if (p.proposito === 'email') {
    const nuevo = fila.email_nuevo ?? '';
    const recibidoNuevo = hashCodigo(p.secreto, { userId: p.userId, proposito: 'email', destino: nuevo, codigo: p.codigoNuevo as string });
    // Los dos siempre, sin cortocircuito: cuánto tarda no dice cuál de los dos falló.
    bueno = igual(fila.codigo_nuevo_hash, recibidoNuevo) && bueno && Boolean(nuevo);
  }
  if (!bueno) return { resultado: 'incorrecto' };
  const { data: gastado, error: errorGastar } = await db.rpc('gastar_codigo_cambio_cuenta', {
    p_usuario: p.userId, p_proposito: p.proposito, p_hash: recibido,
  });
  if (errorGastar) throw new Error(`gastar código: ${errorGastar.message}`);
  if (gastado !== true) return { resultado: 'sin_codigo' };
  return { resultado: 'ok', emailNuevo: p.proposito === 'email' ? (fila.email_nuevo ?? null) : null };
}
