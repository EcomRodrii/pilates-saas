// Acceso de quien ya es cliente del estudio: las lecturas y escrituras. Solo servidor (service_role).
// El estudio y la cuenta los pone SIEMPRE quien llama desde la sesión verificada, nunca el cuerpo de la petición.
import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { escaparLike } from '../escapar-like.ts';
import {
  DIAS_INVITACION, CODIGO_DI_SI_ERES_CLIENTE, CODIGO_SOLICITUD_PENDIENTE,
  sinMigracion,
} from './acceso-ficha-reglas.ts';

export function nuevoToken(): string {
  return randomBytes(32).toString('base64url');
}
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

type Admin = SupabaseClient;
interface Cuenta { studioId: string; authUserId: string; email: string }

const TOPE_PENDIENTES_POR_ESTUDIO = 300;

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

/** La última solicitud de esta cuenta en este estudio. `null` en `activo` = sin migración. */
async function ultimaSolicitud(admin: Admin, c: Cuenta): Promise<{ activo: boolean; id: string | null; estado: string | null }> {
  const { data, error } = await admin.from('accesos_ficha').select('id, estado')
    .eq('studio_id', c.studioId).eq('auth_user_id', c.authUserId).in('estado', ['PENDIENTE', 'RECHAZADA'])
    .order('creada_en', { ascending: false }).limit(1);
  if (sinMigracion(error)) return { activo: false, id: null, estado: null };
  if (error) throw error;
  const f = data?.[0];
  return { activo: true, id: (f?.id as string | undefined) ?? null, estado: (f?.estado as string | undefined) ?? null };
}

export async function estadoDeAcceso(admin: Admin, c: Cuenta): Promise<EstadoAcceso> {
  const s = await ultimaSolicitud(admin, c);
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

/** Para el cobro: con una solicitud pendiente no se paga como si fuera nueva. */
export async function tieneSolicitudPendiente(admin: Admin, c: Cuenta): Promise<boolean> {
  const s = await ultimaSolicitud(admin, c);
  return s.activo && s.estado === 'PENDIENTE' && !(await tieneFicha(admin, c));
}

export type ResultadoSolicitud = 'pendiente' | 'ya_tienes_ficha' | 'apagado' | 'demasiadas' | 'enlace_no_valido';

interface Datos { nombre: string; telefono: string }

/** «Ya soy cliente». Idempotente: con una pendiente, la actualiza. No mira ni devuelve nada de ninguna ficha. */
export async function solicitarAcceso(admin: Admin, c: Cuenta, d: Datos): Promise<ResultadoSolicitud> {
  const s = await ultimaSolicitud(admin, c);
  if (!s.activo) return 'apagado';
  if (await tieneFicha(admin, c) || await tieneFichaConSuCorreo(admin, c)) return 'ya_tienes_ficha';
  const datos = { email: c.email.trim(), nombre: d.nombre, telefono: d.telefono || null };
  if (s.estado === 'PENDIENTE' && s.id) {
    const { error } = await admin.from('accesos_ficha').update(datos).eq('id', s.id).eq('estado', 'PENDIENTE');
    if (error) throw error;
    return 'pendiente';
  }
  const { count, error: errorCuenta } = await admin.from('accesos_ficha')
    .select('id', { count: 'exact', head: true }).eq('studio_id', c.studioId).eq('estado', 'PENDIENTE');
  if (errorCuenta) throw errorCuenta;
  if ((count ?? 0) >= TOPE_PENDIENTES_POR_ESTUDIO) return 'demasiadas';
  const { error } = await admin.from('accesos_ficha')
    .insert({ studio_id: c.studioId, auth_user_id: c.authUserId, estado: 'PENDIENTE', ...datos });
  // 23505: otra pestaña la ha creado a la vez.
  if (error && error.code !== '23505') throw error;
  return 'pendiente';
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
export async function canjearInvitacion(admin: Admin, c: Cuenta, token: string, d: Datos): Promise<ResultadoSolicitud> {
  const s = await ultimaSolicitud(admin, c);
  if (!s.activo) return 'apagado';
  if (await tieneFicha(admin, c)) return 'ya_tienes_ficha';
  const { data, error } = await admin.from('accesos_ficha').select('id, estado, socio_id, auth_user_id, expira_en')
    .eq('studio_id', c.studioId).eq('token_hash', hashToken(token)).limit(1);
  if (error) throw error;
  const inv = data?.[0];
  if (!inv) return 'enlace_no_valido';
  // Repetir el canje con la misma cuenta (doble clic, recargar) no es un segundo uso.
  if (inv.estado === 'PENDIENTE' && inv.auth_user_id === c.authUserId) return 'pendiente';
  if (inv.estado !== 'INVITADA' || Date.parse(String(inv.expira_en)) <= Date.now()) return 'enlace_no_valido';

  const yaPendiente = s.estado === 'PENDIENTE' ? s.id : null;
  const cambio = yaPendiente
    // Ya había pedido acceso: se gasta la invitación y su solicitud pasa a apuntar a la ficha.
    ? { estado: 'ANULADA', resuelta_en: new Date().toISOString() }
    : { estado: 'PENDIENTE', auth_user_id: c.authUserId, email: c.email.trim(), nombre: d.nombre, telefono: d.telefono || null };
  const { data: gastada, error: errorGasto } = await admin.from('accesos_ficha')
    .update(cambio).eq('id', inv.id).eq('estado', 'INVITADA').gt('expira_en', new Date().toISOString()).select('id');
  if (errorGasto) throw errorGasto;
  if (!gastada?.length) return 'enlace_no_valido';
  if (yaPendiente) {
    const { error: errorApuntar } = await admin.from('accesos_ficha')
      .update({ socio_id: inv.socio_id }).eq('id', yaPendiente).eq('estado', 'PENDIENTE');
    if (errorApuntar) throw errorApuntar;
  }
  return 'pendiente';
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

/** `false` sin migración. */
export async function revocarInvitacion(admin: Admin, p: { studioId: string; socioId: string; por: string }): Promise<boolean> {
  const { error } = await admin.from('accesos_ficha')
    .update({ estado: 'ANULADA', resuelta_en: new Date().toISOString(), resuelta_por: p.por })
    .eq('studio_id', p.studioId).eq('socio_id', p.socioId).eq('estado', 'INVITADA');
  if (sinMigracion(error)) return false;
  if (error) throw error;
  return true;
}

export async function rechazarSolicitud(admin: Admin, p: { studioId: string; id: string; por: string }): Promise<boolean> {
  const { data, error } = await admin.from('accesos_ficha')
    .update({ estado: 'RECHAZADA', socio_id: null, nombre: null, telefono: null, resuelta_en: new Date().toISOString(), resuelta_por: p.por })
    .eq('studio_id', p.studioId).eq('id', p.id).eq('estado', 'PENDIENTE').select('id');
  if (error) throw error;
  return !!data?.length;
}
