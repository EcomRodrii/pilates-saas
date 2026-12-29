import 'server-only';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { caducidadCodigo, codigoDesdeEntero, formatoCodigoValido, MAX_INTENTOS_CODIGO_CORREO } from '@/lib/auth/codigo-correo-reglas';
import { quienPaga } from '@/lib/billing/clave-checkout-embebido';
import { esTablaQueFalta } from '@/lib/db/tabla-que-falta';

// ─────────────────────────────────────────────────────────────────────────────
// Seguir con un pago de clase ya empezado, sin sesión: demostrar con un código que el correo es suyo (29-dic-2026).
//
// Quien paga sin cuenta desde otro navegador recibe `pago-empezado`: hay un pago con ese correo y no ha demostrado que sea
// suyo. Con el código que le llega a ese buzón lo demuestra, y entonces el pago se trata como con la sesión de ese correo:
// se mira en Stripe y, si se puede, se cierra y se abre otro. Aquí no se toca ningún pago ni se abre ninguna sesión.
//
//   1. `enviarCodigoDePago` guarda un código por petición y lo manda, solo si hay una intención de pagar esa clase con ese
//      correo. Quien lo pide recibe siempre lo mismo, la haya o no: el `reto`, un valor al azar sin el que el código no sirve
//      (nadie puede gastar los intentos de otra persona).
//   2. `comprobarCodigoDePago` lo gasta y devuelve un billete firmado. Un solo «no» para todo: incorrecto, caducado, ya
//      usado, sin intentos o inexistente.
//   3. El cobro acepta ese billete (`billeteDeCorreo`) durante diez minutos, solo para ese estudio, esa clase y ese correo.
//
// Mismas reglas que el resto de códigos de Tentare (`lib/auth/codigo-correo-reglas.ts`): 6 cifras, 10 minutos, 5 intentos. El
// código de entrar de Supabase no vale aquí: abre la sesión entera y no se puede atar a un pago.
// ─────────────────────────────────────────────────────────────────────────────

const TABLA = 'codigos_pago_clase';
export const MINUTOS_BILLETE_DE_CORREO = 10;

/** De qué pago: el correo con el que se paga, y qué clase de qué estudio. */
export interface PagoConCorreo { studioId: string; sesionId: string; correo: string }

/** El propósito va dentro: un código o un billete de aquí no vale para otra cosa, ni uno por el otro. */
const firma = (secreto: string, que: 'codigo' | 'billete', p: PagoConCorreo, resto: string[]) => {
  if (!secreto) throw new Error('sin secreto para el código del pago');
  return createHmac('sha256', secreto)
    .update(JSON.stringify(['pago-de-clase', 'v1', que, p.studioId, p.sesionId, p.correo.trim().toLowerCase(), ...resto])).digest('hex');
};

const iguales = (esperado: string, recibido: string) => {
  const a = Buffer.from(esperado);
  const b = Buffer.from(recibido);
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
};

export function firmarBilleteDeCorreo(p: PagoConCorreo, secreto: string, ahoraMs = Date.now()): string {
  const caduca = String(ahoraMs + MINUTOS_BILLETE_DE_CORREO * 60_000);
  return `${caduca}.${firma(secreto, 'billete', p, [caduca])}`;
}

/** Sin secreto, sin correo, caducado, de otra clase o de otro correo: no vale, sin más. */
export function billeteDeCorreoValido(billete: unknown, p: Omit<PagoConCorreo, 'correo'> & { correo: string | null }, secreto: string, ahoraMs = Date.now()): boolean {
  if (typeof billete !== 'string' || billete.length > 100 || !p.correo || !secreto) return false;
  const [caduca, hmac] = billete.split('.');
  if (!hmac || !/^\d+$/.test(caduca) || Number(caduca) <= ahoraMs) return false;
  return iguales(firma(secreto, 'billete', { ...p, correo: p.correo }, [caduca]), hmac);
}

/** Va después de contestar: quien lo pide no puede saber, ni por el tiempo, si había algo que mandar. Nunca lanza. */
export async function enviarCodigoDePago(admin: SupabaseClient, p: PagoConCorreo & {
  reto: string; secreto: string;
  enviar: (correo: { to: string; codigo: string; studioId: string }) => Promise<{ ok: boolean }>;
}): Promise<void> {
  // Sin el correo ni el código: esto acaba en los registros.
  const avisar = (paso: string, detalle?: string) => Sentry.captureMessage(`[codigo-pago-clase] ${paso}`, {
    level: 'warning', tags: { area: 'cobros' }, extra: { studioId: p.studioId, sesionId: p.sesionId, detalle },
  });
  let guardado = false;
  try {
    const { data, error } = await admin.from('intenciones_pago_clase').select('id')
      .eq('studio_id', p.studioId).eq('sesion_id', p.sesionId).eq('identidad', quienPaga(null, p.correo)).maybeSingle();
    if (error && !esTablaQueFalta(error)) avisar('no se pudo mirar la intención', error.message);
    const intencion = data as { id: string } | null;
    if (error || !intencion) return;
    const codigo = codigoDesdeEntero(randomInt(0, 1_000_000));
    const { error: errAlta } = await admin.from(TABLA).insert({
      id: p.reto, studio_id: p.studioId, intencion_id: intencion.id, codigo_hash: firma(p.secreto, 'codigo', p, [p.reto, codigo]),
      intentos: 0, caduca_en: caducidadCodigo(new Date()).toISOString(),
    });
    if (errAlta) { avisar('no se pudo guardar el código', errAlta.message); return; }
    guardado = true;
    const { ok } = await p.enviar({ to: p.correo, codigo, studioId: p.studioId });
    if (ok) return;
    avisar('no salió el correo');
  } catch (e) {
    avisar('fallo al mandar el código', e instanceof Error ? e.name : undefined);
  }
  // Un código que nadie tiene no se queda vivo. Si esto también falla, caduca solo.
  if (guardado) await admin.from(TABLA).delete().eq('id', p.reto).then(undefined, () => undefined);
}

/**
 * El billete, o `null` si el código no vale. Lanza si la base de datos falla.
 *   1. Se cuenta el intento ANTES de comparar, con compare-and-set: de varias peticiones a la vez solo compara una, así que
 *      no se pueden probar más códigos que intentos.
 *   2. Se gasta con una sola escritura condicionada: el mismo código, dos veces a la vez, da un billete.
 * Las escrituras se hacen aunque no haya fila: una petición sin código guardado tarda lo mismo.
 */
export async function comprobarCodigoDePago(admin: SupabaseClient, p: PagoConCorreo & { reto: string; codigo: unknown; secreto: string }): Promise<string | null> {
  if (!formatoCodigoValido(p.codigo)) return null;
  const { data, error } = await admin.from(TABLA).select('codigo_hash, intentos').eq('id', p.reto).eq('studio_id', p.studioId).maybeSingle();
  if (error) throw new Error(`leer código: ${error.message}`);
  const fila = data as { codigo_hash: string; intentos: number } | null;
  const intentos = Math.min(fila?.intentos ?? 0, MAX_INTENTOS_CODIGO_CORREO - 1);
  const vivo = () => new Date().toISOString();
  const { data: contado, error: errContar } = await admin.from(TABLA).update({ intentos: intentos + 1 })
    .eq('id', p.reto).eq('intentos', intentos).is('usado_en', null).gt('caduca_en', vivo()).select('id');
  if (errContar) throw new Error(`contar intento: ${errContar.message}`);
  const hash = firma(p.secreto, 'codigo', p, [p.reto, p.codigo]);
  if (!fila || !contado?.length || !iguales(fila.codigo_hash, hash)) return null;
  const { data: gastado, error: errGastar } = await admin.from(TABLA).update({ usado_en: vivo() })
    .eq('id', p.reto).eq('codigo_hash', hash).is('usado_en', null).gt('caduca_en', vivo()).select('id');
  if (errGastar) throw new Error(`gastar código: ${errGastar.message}`);
  return gastado?.length ? firmarBilleteDeCorreo(p, p.secreto) : null;
}
