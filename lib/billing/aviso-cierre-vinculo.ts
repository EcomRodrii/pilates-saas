import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
// Rutas relativas: lo carga estado-panel, que prueba `node --test`.
import { ESTADO_GRATIS, ESTADO_GRATIS_CERRADO, LIMITE_RESERVAS_MES, margenDe } from './plan-gratis.ts';
import { hoyEnEstudio } from '../utils.ts';
import { leerVinculadosGratis } from './vinculos-gratis-servidor.ts';
import { avisarUnaVezAlDia } from './convertir-a-gratis.ts';
import { enviarAvisoCierreVinculo, type EnvioAvisoCierre } from '../emails/aviso-cierre-vinculo-server.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Antes de cerrar por el plan gratis una cuenta que suma el uso de OTRA cuenta
// (vinculos-gratis.ts). Decisión del fundador, 26-dic-2026:
//
// · Se avisa a su titular 48 h antes. La fecha heredada no se toca: no hay
//   segundo margen, solo no se cierra antes de 48 h desde el aviso ENVIADO.
// · Si el vínculo es dudoso (solo clientes en común, sin la misma cuenta de
//   Stripe), no se cierra hasta que alguien lo confirme en /interno. Salvo que sus
//   estudios pasen el límite ellos solos: se avisa, pero la fecha heredada de un
//   vínculo dudoso no vale y tienen desde el aviso su margen entero (7 o 30 días).
// · El aviso va al correo de la CUENTA del titular, no al público del estudio.
// · Sin poder leer, guardar o enviar, no se cierra: se reintenta.
//
// ⚠️ INTERRUPTOR `AVISO_CIERRE_VINCULADAS`: solo «true» lo enciende. APAGADO no sale ningún correo de aquí y ninguna
// cuenta que cierre por lo que suma OTRA cuenta se cierra: queda retenida. La que con vínculo firme pasa el límite
// ella sola sigue la política de siempre; con vínculo dudoso, la revisión manual. Apagarlo no borra avisos apuntados,
// y al volver a encenderlo cuentan desde su envío (no hay plazo nuevo). Ya cerradas, siguen cerradas.
//
// Un aviso por titular y fecha de cierre. La fila se reclama antes de enviar; una
// reclamación sin envío se puede retomar pasados unos minutos, con la misma
// clave de idempotencia en Resend.
// ─────────────────────────────────────────────────────────────────────────────

export const HORAS_AVISO_CIERRE = 48;
/** Con estos días de margen o menos ya se avisa, para cerrar en la fecha y no después. */
export const DIAS_PARA_AVISAR = 2;
const MINUTOS_PARA_RETOMAR = 10;
/** El aviso sale dentro de una petición del panel: no se la deja colgada. */
const ESPERA_ENVIO_MS = 5_000;

export type PermisoDeCierre =
  /** Sin cuenta vinculada (o, apagado, pasa el límite ella sola): se cierra como siempre. */
  | { tipo: 'sin-vinculo' }
  /** Avisada hace 48 h o más. */
  | { tipo: 'cumplido' }
  /** Aún no: `hasta` es lo antes que se puede cerrar. Sin aviso enviado, el plazo contado desde ahora. */
  | { tipo: 'espera'; hasta: Date }
  | { tipo: 'revision' }
  /** Interruptor apagado: no se avisa y, sin aviso, no se cierra. */
  | { tipo: 'retenida' };

export type EnviarAvisoCierre = (p: EnvioAvisoCierre) => Promise<{ ok: boolean; error?: string }>;

interface FilaAviso { studio_id: string; horas: number; reclamado_en: string; enviado_en: string | null }

async function correoDeLaCuenta(admin: SupabaseClient, ownerId: string): Promise<string | null> {
  try {
    const { data } = await admin.auth.admin.getUserById(ownerId);
    return data.user?.email ?? null;
  } catch { return null; }
}

/** El envío, con un máximo de espera. Si se pasa, cuenta como no enviado y se retoma con la misma clave. */
function conLimite(envio: Promise<{ ok: boolean; error?: string }>): Promise<{ ok: boolean; error?: string }> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<{ ok: boolean; error: string }>(si => { reloj = setTimeout(() => si({ ok: false, error: 'el envío tarda demasiado' }), ESPERA_ENVIO_MS); });
  return Promise.race([envio, limite]).finally(() => clearTimeout(reloj));
}

export async function permisoDeCierre(
  admin: SupabaseClient,
  p: {
    studioId: string; ownerId: string | null; cierraEl: string; ahora: Date; enviar?: EnviarAvisoCierre;
    /** `false` si el panel no se cierra de verdad (cobro forzoso apagado o sin configurar): no se avisa de algo que no pasa. */
    puedeAvisar: boolean;
  },
): Promise<PermisoDeCierre> {
  // Desde el aviso: 48 h con vínculo firme; con uno dudoso, su propio margen.
  let horas = HORAS_AVISO_CIERRE;
  const encendido = process.env.AVISO_CIERRE_VINCULADAS === 'true';
  const sinEnviar = (): PermisoDeCierre => encendido
    ? { tipo: 'espera', hasta: new Date(p.ahora.getTime() + horas * 3_600_000) }
    : { tipo: 'retenida' };
  const noSePuede = (que: string, error?: { message: string } | null): PermisoDeCierre => {
    Sentry.captureMessage(`[aviso-cierre-vinculo] no se cierra: ${que}`, {
      level: 'warning', tags: { area: 'billing' }, extra: { studioId: p.studioId, error: error?.message ?? null },
    });
    return sinEnviar();
  };

  let propios = [p.studioId];
  if (p.ownerId) {
    const { data, error } = await admin.from('studios').select('id')
      .eq('owner_auth_user_id', p.ownerId).in('subscription_status', [ESTADO_GRATIS, ESTADO_GRATIS_CERRADO]);
    if (error) return noSePuede('no se han podido leer sus estudios', error);
    propios = [...new Set([p.studioId, ...((data ?? []) as { id: string }[]).map(s => s.id)])];
  }
  const vinculados = await leerVinculadosGratis(admin, propios);
  if (!vinculados) return sinEnviar();
  if (vinculados.length === 0) return { tipo: 'sin-vinculo' };

  const { data: links, error: eLinks } = await admin.from('vinculos_cuentas_gratis')
    .select('studio_id, vinculado_id, motivo, revisado_en')
    .eq('cuenta', true).is('descartado_en', null).in('studio_id', propios);
  if (eLinks) return noSePuede('no se ha podido leer el vínculo', eLinks);
  const vivos = ((links ?? []) as { vinculado_id: string; motivo: string; revisado_en: string | null }[])
    .filter(l => vinculados.includes(l.vinculado_id));
  const firme = vivos.some(l => l.motivo === 'stripe' || l.revisado_en);
  // ¿Pasan el límite sus estudios ellos solos? Solo cambia algo con el vínculo dudoso o el interruptor apagado.
  let solos = false;
  if (!firme || !encendido) {
    const { data, error } = await admin.from('uso_plan_gratis').select('reservas_30_dias').in('studio_id', propios);
    if (error) return noSePuede('no se ha podido leer su uso', error);
    solos = ((data ?? []) as { reservas_30_dias: number | null }[]).reduce((n, f) => n + (f.reservas_30_dias ?? 0), 0) > LIMITE_RESERVAS_MES;
  }
  if (!firme && (!solos || !encendido)) {
    avisarUnaVezAlDia('[aviso-cierre-vinculo] vínculo dudoso con el plazo acabado: revisar en /interno', { studioId: p.studioId });
    return { tipo: 'revision' };
  }
  if (!encendido) {
    if (solos) {
      // Apagar no anula lo ya prometido: un aviso aceptado conserva su plazo.
      if (p.ownerId) {
        const { data, error } = await admin.from('avisos_cierre_vinculo').select('horas, enviado_en')
          .eq('owner_auth_user_id', p.ownerId).eq('cierra_el', p.cierraEl).maybeSingle();
        if (error) return noSePuede('no se ha podido leer el aviso', error);
        const aviso = data as Pick<FilaAviso, 'horas' | 'enviado_en'> | null;
        if (aviso?.enviado_en) {
          const hasta = new Date(Date.parse(aviso.enviado_en) + aviso.horas * 3_600_000);
          if (p.ahora < hasta) return { tipo: 'espera', hasta };
        }
      }
      return { tipo: 'sin-vinculo' };
    }
    avisarUnaVezAlDia('[aviso-cierre-vinculo] apagado: cuenta vinculada retenida sin cerrar', { studioId: p.studioId });
    return sinEnviar();
  }
  if (!firme) horas = margenDe(hoyEnEstudio(p.ahora)) * 24;
  if (!p.puedeAvisar) return sinEnviar();
  if (!p.ownerId) return noSePuede('la cuenta vinculada no tiene titular');

  const clave = { owner_auth_user_id: p.ownerId, cierra_el: p.cierraEl };
  const leer = () => admin.from('avisos_cierre_vinculo').select('studio_id, horas, reclamado_en, enviado_en')
    .eq('owner_auth_user_id', clave.owner_auth_user_id).eq('cierra_el', clave.cierra_el).maybeSingle();
  // Vale el plazo que dijo el correo, aunque después se confirme el vínculo.
  const desde = (enviado: string): PermisoDeCierre => {
    const hasta = new Date(Date.parse(enviado) + horas * 3_600_000);
    return p.ahora >= hasta ? { tipo: 'cumplido' } : { tipo: 'espera', hasta };
  };

  const { data: previa, error: ePrevia } = await leer();
  if (ePrevia) return noSePuede('no se ha podido leer el aviso', ePrevia);
  const fila = previa as FilaAviso | null;
  horas = fila?.horas ?? horas;
  if (fila?.enviado_en) return desde(fila.enviado_en);

  // El estudio del primer intento: el reintento tiene que mandar el mismo correo (idempotencia de Resend).
  const { data: ficha, error: eFicha } = await admin.from('studios').select('nombre').eq('id', fila?.studio_id ?? p.studioId).maybeSingle();
  if (eFicha || !ficha) return noSePuede('no se ha podido leer el estudio', eFicha);
  const { nombre } = ficha as { nombre: string | null };
  const email = await correoDeLaCuenta(admin, p.ownerId);
  if (!email) return noSePuede('el titular no tiene correo');

  const reclamado_en = p.ahora.toISOString();
  if (!fila) {
    const { error } = await admin.from('avisos_cierre_vinculo').insert({ ...clave, studio_id: p.studioId, horas, reclamado_en });
    if (error) return error.code === '23505' ? sinEnviar() : noSePuede('no se ha podido apuntar el aviso', error);
  } else {
    if (p.ahora.getTime() - Date.parse(fila.reclamado_en) < MINUTOS_PARA_RETOMAR * 60_000) return sinEnviar();
    const { data, error } = await admin.from('avisos_cierre_vinculo').update({ reclamado_en })
      .eq('owner_auth_user_id', clave.owner_auth_user_id).eq('cierra_el', clave.cierra_el)
      .eq('reclamado_en', fila.reclamado_en).is('enviado_en', null).select('studio_id');
    if (error) return noSePuede('no se ha podido retomar el aviso', error);
    if (!(data as unknown[] | null)?.length) return sinEnviar();
  }

  const r = await conLimite((p.enviar ?? enviarAvisoCierreVinculo)({
    to: email, estudioNombre: nombre ?? 'tu estudio', horas, idempotencyKey: `cierre-vinculo/${p.ownerId}/${p.cierraEl}`,
  }));
  if (!r.ok) return noSePuede('el correo no salió', r.error ? { message: r.error } : null);
  const { error: eMarca } = await admin.from('avisos_cierre_vinculo').update({ enviado_en: p.ahora.toISOString() })
    .eq('owner_auth_user_id', clave.owner_auth_user_id).eq('cierra_el', clave.cierra_el);
  // Sin la marca se retomará y Resend no lo repite (misma clave): el plazo empieza con la marca.
  if (eMarca) return noSePuede('el aviso salió pero no se ha podido marcar', eMarca);
  return desde(p.ahora.toISOString());
}
