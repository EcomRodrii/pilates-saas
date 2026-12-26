import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
// Rutas relativas: lo carga estado-panel, que prueba `node --test`.
import { ESTADO_GRATIS, ESTADO_GRATIS_CERRADO } from './plan-gratis.ts';
import { leerVinculadosGratis } from './vinculos-gratis-servidor.ts';
import { avisarUnaVezAlDia } from './convertir-a-gratis.ts';
import { emailDeLaPropietaria } from '../notifications/recipients.ts';
import { enviarAvisoCierreVinculo, type EnvioAvisoCierre } from '../emails/aviso-cierre-vinculo-server.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Antes de cerrar por el plan gratis una cuenta que suma el uso de OTRA cuenta
// (vinculos-gratis.ts). Decisión del fundador, 26-dic-2026:
//
// · Se avisa a su titular 48 h antes. La fecha heredada no se toca: no hay
//   segundo margen, solo no se cierra antes de 48 h desde el aviso ENVIADO.
// · Si el vínculo es dudoso (solo clientes en común, sin la misma cuenta de
//   Stripe), no se cierra hasta que alguien lo confirme en /interno.
// · Sin poder leer, guardar o enviar, no se cierra: se reintenta.
//
// Un aviso por titular y fecha de cierre. La fila se reclama antes de enviar; una
// reclamación sin envío se puede retomar pasados unos minutos, con la misma
// clave de idempotencia en Resend.
// ─────────────────────────────────────────────────────────────────────────────

export const HORAS_AVISO_CIERRE = 48;
/** Con estos días de margen o menos ya se avisa, para cerrar en la fecha y no después. */
export const DIAS_PARA_AVISAR = 2;
const MINUTOS_PARA_RETOMAR = 10;

export type PermisoDeCierre =
  /** Sin cuenta vinculada: se cierra como siempre. */
  | { tipo: 'sin-vinculo' }
  /** Avisada hace 48 h o más. */
  | { tipo: 'cumplido' }
  /** Aún no: `hasta` es desde cuándo se puede cerrar; `null` si el aviso no ha salido. */
  | { tipo: 'espera'; hasta: Date | null }
  | { tipo: 'revision' };

export type EnviarAvisoCierre = (p: EnvioAvisoCierre) => Promise<{ ok: boolean; error?: string }>;

interface FilaAviso { reclamado_en: string; enviado_en: string | null }

export async function permisoDeCierre(
  admin: SupabaseClient,
  p: { studioId: string; ownerId: string | null; cierraEl: string; ahora: Date; enviar?: EnviarAvisoCierre },
): Promise<PermisoDeCierre> {
  const sinEnviar: PermisoDeCierre = { tipo: 'espera', hasta: null };
  const noSePuede = (que: string, error?: { message: string } | null): PermisoDeCierre => {
    Sentry.captureMessage(`[aviso-cierre-vinculo] no se cierra: ${que}`, {
      level: 'warning', tags: { area: 'billing' }, extra: { studioId: p.studioId, error: error?.message ?? null },
    });
    return sinEnviar;
  };

  let propios = [p.studioId];
  if (p.ownerId) {
    const { data, error } = await admin.from('studios').select('id')
      .eq('owner_auth_user_id', p.ownerId).in('subscription_status', [ESTADO_GRATIS, ESTADO_GRATIS_CERRADO]);
    if (error) return noSePuede('no se han podido leer sus estudios', error);
    propios = [...new Set([p.studioId, ...((data ?? []) as { id: string }[]).map(s => s.id)])];
  }
  const vinculados = await leerVinculadosGratis(admin, propios);
  if (!vinculados) return sinEnviar;
  if (vinculados.length === 0) return { tipo: 'sin-vinculo' };

  const { data: links, error: eLinks } = await admin.from('vinculos_cuentas_gratis')
    .select('studio_id, vinculado_id, motivo, revisado_en')
    .eq('cuenta', true).is('descartado_en', null).in('studio_id', propios);
  if (eLinks) return noSePuede('no se ha podido leer el vínculo', eLinks);
  const vivos = ((links ?? []) as { vinculado_id: string; motivo: string; revisado_en: string | null }[])
    .filter(l => vinculados.includes(l.vinculado_id));
  if (!vivos.some(l => l.motivo === 'stripe' || l.revisado_en)) {
    avisarUnaVezAlDia('[aviso-cierre-vinculo] vínculo dudoso con el plazo acabado: revisar en /interno', { studioId: p.studioId });
    return { tipo: 'revision' };
  }
  if (!p.ownerId) return noSePuede('la cuenta vinculada no tiene titular');

  const clave = { owner_auth_user_id: p.ownerId, cierra_el: p.cierraEl };
  const leer = () => admin.from('avisos_cierre_vinculo').select('reclamado_en, enviado_en')
    .eq('owner_auth_user_id', clave.owner_auth_user_id).eq('cierra_el', clave.cierra_el).maybeSingle();
  const desde = (enviado: string): PermisoDeCierre => {
    const hasta = new Date(Date.parse(enviado) + HORAS_AVISO_CIERRE * 3_600_000);
    return p.ahora >= hasta ? { tipo: 'cumplido' } : { tipo: 'espera', hasta };
  };

  const { data: previa, error: ePrevia } = await leer();
  if (ePrevia) return noSePuede('no se ha podido leer el aviso', ePrevia);
  const fila = previa as FilaAviso | null;
  if (fila?.enviado_en) return desde(fila.enviado_en);

  const { data: ficha, error: eFicha } = await admin.from('studios').select('nombre, email').eq('id', p.studioId).maybeSingle();
  if (eFicha || !ficha) return noSePuede('no se ha podido leer el estudio', eFicha);
  const { nombre, email: delEstudio } = ficha as { nombre: string | null; email: string | null };
  const email = await emailDeLaPropietaria(admin, p.ownerId, delEstudio);
  if (!email) return noSePuede('el titular no tiene correo');

  const reclamado_en = p.ahora.toISOString();
  if (!fila) {
    const { error } = await admin.from('avisos_cierre_vinculo').insert({ ...clave, studio_id: p.studioId, reclamado_en });
    if (error) return error.code === '23505' ? sinEnviar : noSePuede('no se ha podido apuntar el aviso', error);
  } else {
    if (p.ahora.getTime() - Date.parse(fila.reclamado_en) < MINUTOS_PARA_RETOMAR * 60_000) return sinEnviar;
    const { data, error } = await admin.from('avisos_cierre_vinculo').update({ reclamado_en })
      .eq('owner_auth_user_id', clave.owner_auth_user_id).eq('cierra_el', clave.cierra_el)
      .eq('reclamado_en', fila.reclamado_en).is('enviado_en', null).select('studio_id');
    if (error) return noSePuede('no se ha podido retomar el aviso', error);
    if (!(data as unknown[] | null)?.length) return sinEnviar;
  }

  const r = await (p.enviar ?? enviarAvisoCierreVinculo)({
    to: email, estudioNombre: nombre ?? 'tu estudio', idempotencyKey: `cierre-vinculo/${p.ownerId}/${p.cierraEl}`,
  });
  if (!r.ok) return noSePuede('el correo no salió', r.error ? { message: r.error } : null);
  const { error: eMarca } = await admin.from('avisos_cierre_vinculo').update({ enviado_en: p.ahora.toISOString() })
    .eq('owner_auth_user_id', clave.owner_auth_user_id).eq('cierra_el', clave.cierra_el);
  // Sin la marca se retomará y Resend no lo repite (misma clave): el plazo empieza con la marca.
  if (eMarca) return noSePuede('el aviso salió pero no se ha podido marcar', eMarca);
  return desde(p.ahora.toISOString());
}
