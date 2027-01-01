// Acceso de quien ya es cliente del estudio: las lecturas y escrituras. Solo servidor (service_role).
// El estudio y la cuenta los pone SIEMPRE quien llama desde la sesión verificada, nunca el cuerpo de la petición.
import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { escaparLike } from '../escapar-like.ts';
import { hashTextoLegal } from '../legal-hash.ts';
import {
  DIAS_INVITACION, DIAS_SOLICITUD, CODIGO_DI_SI_ERES_CLIENTE, CODIGO_SOLICITUD_PENDIENTE,
  MENSAJE_SOLICITUD_PENDIENTE, MENSAJE_INICIA_SESION_PARA_PAGAR, sinMigracion,
} from './acceso-ficha-reglas.ts';

export function nuevoToken(): string {
  return randomBytes(32).toString('base64url');
}
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

type Admin = SupabaseClient;
interface Cuenta { studioId: string; authUserId: string; email: string }

const desdeCuandoVale = () => new Date(Date.now() - DIAS_SOLICITUD * 86_400_000).toISOString();

export interface EstadoAcceso {
  /** `false` sin la migración: todo como antes. */
  activo: boolean;
  conFicha: boolean;
  solicitud: 'pendiente' | 'rechazada' | null;
  /** El estudio tiene fichas que nadie ha reclamado: puede que una sea la suya. */
  preguntar: boolean;
}

async function tieneFicha(admin: Admin, c: Cuenta): Promise<boolean> {
  const { data, error } = await admin.from('socios').select('id')
    .eq('studio_id', c.studioId).eq('auth_user_id', c.authUserId).is('borrado_en', null).limit(1);
  if (error) throw error;
  return !!data?.length;
}

/** UNA ficha sin cuenta con su mismo correo verificado: se vincula sola (`resolverSociaAutenticada`). Con dos, no. */
async function tieneFichaConSuCorreo(admin: Admin, c: Cuenta): Promise<boolean> {
  const { data, error } = await admin.from('socios').select('id')
    .eq('studio_id', c.studioId).is('auth_user_id', null).is('borrado_en', null)
    .ilike('email', escaparLike(c.email.trim())).limit(2);
  if (error) throw error;
  return data?.length === 1;
}

async function hayFichasSinReclamar(admin: Admin, studioId: string): Promise<boolean> {
  const { data, error } = await admin.from('socios').select('id')
    .eq('studio_id', studioId).is('auth_user_id', null).is('borrado_en', null).limit(1);
  if (error) throw error;
  return !!data?.length;
}

/** La solicitud de esta cuenta en este estudio. Una pendiente que aún vale manda sobre cualquier rechazo. */
async function suSolicitud(admin: Admin, c: Cuenta): Promise<{ activo: boolean; estado: 'PENDIENTE' | 'RECHAZADA' | null }> {
  const { data, error } = await admin.from('accesos_ficha').select('estado, creada_en')
    .eq('studio_id', c.studioId).eq('auth_user_id', c.authUserId).in('estado', ['PENDIENTE', 'RECHAZADA'])
    .order('creada_en', { ascending: false }).limit(10);
  if (sinMigracion(error)) return { activo: false, estado: null };
  if (error) throw error;
  const filas = data ?? [];
  const corte = desdeCuandoVale();
  if (filas.some((f) => f.estado === 'PENDIENTE' && Date.parse(String(f.creada_en)) >= Date.parse(corte))) return { activo: true, estado: 'PENDIENTE' };
  return { activo: true, estado: filas[0]?.estado === 'RECHAZADA' ? 'RECHAZADA' : null };
}

export async function estadoDeAcceso(admin: Admin, c: Cuenta): Promise<EstadoAcceso> {
  const s = await suSolicitud(admin, c);
  if (!s.activo) return { activo: false, conFicha: false, solicitud: null, preguntar: false };
  if (await tieneFicha(admin, c) || await tieneFichaConSuCorreo(admin, c)) {
    return { activo: true, conFicha: true, solicitud: null, preguntar: false };
  }
  const solicitud = s.estado === 'PENDIENTE' ? 'pendiente' : s.estado === 'RECHAZADA' ? 'rechazada' : null;
  return { activo: true, conFicha: false, solicitud, preguntar: solicitud !== 'pendiente' && await hayFichasSinReclamar(admin, c.studioId) };
}

/**
 * La puerta del alta: ¿se puede crear una ficha NUEVA para esta cuenta? `null` = sí. `primeraVez` es lo que ha contestado
 * la persona; con una solicitud pendiente no vale, hay que anularla antes.
 */
export async function puertaDeAlta(admin: Admin, c: Cuenta, primeraVez: boolean): Promise<string | null> {
  const e = await estadoDeAcceso(admin, c);
  if (!e.activo || e.conFicha) return null;
  if (e.solicitud === 'pendiente') return CODIGO_SOLICITUD_PENDIENTE;
  return e.preguntar && !primeraVez ? CODIGO_DI_SI_ERES_CLIENTE : null;
}

/** ¿Esta cuenta, o este correo, está esperando a que el estudio confirme su ficha? */
async function haySolicitudPendiente(
  admin: Admin, p: { studioId: string; authUserId: string | null; correos: readonly (string | null | undefined)[] },
): Promise<boolean> {
  const base = () => admin.from('accesos_ficha').select('id')
    .eq('studio_id', p.studioId).eq('estado', 'PENDIENTE').gte('creada_en', desdeCuandoVale());
  const correos = [...new Set(p.correos.map((c) => c?.trim().toLowerCase() ?? '').filter(Boolean))];
  const consultas = [
    ...(p.authUserId ? [base().eq('auth_user_id', p.authUserId).limit(1)] : []),
    ...correos.map((c) => base().ilike('email', escaparLike(c)).limit(1)),
  ];
  for (const consulta of consultas) {
    const { data, error } = await consulta;
    if (sinMigracion(error)) return false;
    if (error) throw error;
    if (data?.length) return true;
  }
  return false;
}

/**
 * Antes de cobrar SIN ficha, en las dos puertas de pago: quien espera a que el estudio confirme la suya no paga como si
 * fuera nueva (acabaría en otra ficha). Con sesión se le dice; escribiendo solo el correo, se le pide que entre.
 */
export async function bloqueoDeCobroPorSolicitud(
  admin: Admin, p: { studioId: string; authUserId: string | null; correos: readonly (string | null | undefined)[] },
): Promise<{ error: string; codigo?: string } | null> {
  if (!await haySolicitudPendiente(admin, p)) return null;
  return p.authUserId
    ? { error: MENSAJE_SOLICITUD_PENDIENTE, codigo: CODIGO_SOLICITUD_PENDIENTE }
    : { error: MENSAJE_INICIA_SESION_PARA_PAGAR };
}

export type ResultadoSolicitud =
  'pendiente' | 'ya_tienes_ficha' | 'apagado' | 'demasiadas' | 'enlace_no_valido' | 'correo_sin_confirmar';

interface Datos { nombre: string; telefono: string }
/** Lo que se guarda de la aceptación de las condiciones: el texto y la huella los pone el servidor. */
export interface AceptacionPedida {
  firma: string; texto: string; textoCliente: unknown; ipHmac: string | null; userAgent: string | null;
}

/**
 * «Ya soy cliente» y canje de invitación. La escritura es UNA función de la base (`pedir_ficha_clienta`): todo o nada, e
 * idempotente si se pierde la respuesta. No mira ni devuelve nada de ninguna ficha.
 */
async function pedir(
  admin: Admin, c: Cuenta, d: Datos, a: AceptacionPedida, tokenHash: string | null,
): Promise<ResultadoSolicitud> {
  const hash = hashTextoLegal(a.texto);
  const { data, error } = await admin.rpc('pedir_ficha_clienta', {
    p_studio: c.studioId, p_auth: c.authUserId, p_nombre: d.nombre, p_telefono: d.telefono || null,
    p_token_hash: tokenHash, p_firma: a.firma, p_texto: a.texto, p_texto_hash: hash,
    p_coincide: typeof a.textoCliente === 'string' && a.textoCliente.trim() ? hashTextoLegal(a.textoCliente) === hash : null,
    p_ip_hmac: a.ipHmac, p_user_agent: a.userAgent,
  });
  if (sinMigracion(error)) return 'apagado';
  if (error) throw error;
  return data as ResultadoSolicitud;
}

export async function solicitarAcceso(admin: Admin, c: Cuenta, d: Datos, a: AceptacionPedida): Promise<ResultadoSolicitud> {
  const s = await suSolicitud(admin, c);
  if (!s.activo) return 'apagado';
  if (await tieneFicha(admin, c) || await tieneFichaConSuCorreo(admin, c)) return 'ya_tienes_ficha';
  return pedir(admin, c, d, a, null);
}

/** La persona se arrepiente («es mi primera vez»). */
export async function anularSolicitud(admin: Admin, c: Cuenta): Promise<void> {
  const { error } = await admin.from('accesos_ficha')
    .update({ estado: 'ANULADA', nombre: null, telefono: null, resuelta_en: new Date().toISOString() })
    .eq('studio_id', c.studioId).eq('auth_user_id', c.authUserId).eq('estado', 'PENDIENTE');
  if (error && !sinMigracion(error)) throw error;
}

/**
 * Canjea una invitación: la deja como solicitud apuntada a su ficha, para que el estudio la confirme. Un solo uso: dos
 * cuentas a la vez, solo una gana. Caducada, revocada, usada o de otro estudio contestan lo mismo.
 */
export async function canjearInvitacion(
  admin: Admin, c: Cuenta, token: string, d: Datos, a: AceptacionPedida,
): Promise<ResultadoSolicitud> {
  const s = await suSolicitud(admin, c);
  if (!s.activo) return 'apagado';
  if (await tieneFicha(admin, c)) return 'ya_tienes_ficha';
  return pedir(admin, c, d, a, hashToken(token));
}

/** Enlace nuevo para una ficha; el anterior deja de valer. El token en claro solo existe en esta respuesta. */
export async function crearInvitacion(
  admin: Admin, p: { studioId: string; socioId: string; por: string },
): Promise<{ token: string; caduca: string } | 'apagado' | 'ficha_no_valida' | 'la_ficha_ya_tiene_cuenta'> {
  const { data: ficha, error: errorFicha } = await admin.from('socios').select('id, auth_user_id')
    .eq('id', p.socioId).eq('studio_id', p.studioId).is('borrado_en', null).maybeSingle();
  if (errorFicha) throw errorFicha;
  if (!ficha) return 'ficha_no_valida';
  if (ficha.auth_user_id) return 'la_ficha_ya_tiene_cuenta';
  const revocada = await revocarInvitacion(admin, p);
  if (!revocada) return 'apagado';
  const token = nuevoToken();
  const caduca = new Date(Date.now() + DIAS_INVITACION * 86_400_000).toISOString();
  const { error } = await admin.from('accesos_ficha').insert({
    studio_id: p.studioId, socio_id: p.socioId, estado: 'INVITADA', token_hash: hashToken(token), expira_en: caduca, creada_por: p.por,
  });
  if (error) throw error;
  return { token, caduca };
}

/**
 * `false` sin migración. `yLoPedidoConElla`: el estudio retira el enlace a propósito, así que tampoco vale la solicitud
 * que alguien haya hecho ya con él (puede que quien lo abrió no fuera la persona).
 */
export async function revocarInvitacion(
  admin: Admin, p: { studioId: string; socioId: string; por: string; yLoPedidoConElla?: boolean },
): Promise<boolean> {
  const cambio = { estado: 'ANULADA', resuelta_en: new Date().toISOString(), resuelta_por: p.por };
  const { error } = await admin.from('accesos_ficha').update(cambio)
    .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('estado', 'INVITADA');
  if (sinMigracion(error)) return false;
  if (error) throw error;
  if (p.yLoPedidoConElla) {
    const { error: errorPedido } = await admin.from('accesos_ficha').update(cambio)
      .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('estado', 'PENDIENTE').not('token_hash', 'is', null);
    if (errorPedido) throw errorPedido;
  }
  return true;
}

export async function rechazarSolicitud(admin: Admin, p: { studioId: string; id: string; por: string }): Promise<boolean> {
  const { data, error } = await admin.from('accesos_ficha')
    .update({ estado: 'RECHAZADA', socio_id: null, nombre: null, telefono: null, resuelta_en: new Date().toISOString(), resuelta_por: p.por })
    .eq('studio_id', p.studioId).eq('id', p.id).eq('estado', 'PENDIENTE').select('id');
  if (error) throw error;
  return !!data?.length;
}
