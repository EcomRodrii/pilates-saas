import { permisoNoEsencial, type Permiso } from '../comunicaciones/no-esenciales.ts';
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
import { emailDeLaPropietaria } from '@/lib/notifications/recipients';
import { hoyEnEstudio } from '@/lib/utils';
import { detectarBloqueo, type Bloqueo, type SenalesEstudio, type TipoBloqueo } from './motor';
import {
  MAX_ENVIOS_POR_PASADA, decidirEnvio, resolucionDe, type CasoPrevio, type CanalRecuperacion, type EstadoRecuperacion,
} from './recuperacion';

// ───────────────────────────────────────────────────────────
// La recuperación automática, ejecutada. Colgada del cron horario `notif-trial` (sin cron nuevo). Funciona con
// nadie conectado: lee `senales_recuperacion()` en el servidor.
//
//   1. CIERRA los casos abiertos: volvió la persona o resolvió la tarea → `resuelto_en`; un caso pendiente se cancela.
//   2. Con el interruptor global ENCENDIDO (`ajustes_plataforma.recuperacion_automatica`), para cada estudio
//      atascado: decide (`decidirEnvio`), RECLAMA la fila antes de enviar (clave única estudio+tipo+canal: dos
//      pasadas a la vez no mandan dos correos), VUELVE A COMPROBAR señales y reglas, y envía.
//   3. Un fallo se queda como «fallido» y NO se reintenta solo (sin bucles); sin Resend configurado se suelta la
//      reclamación y no es un error. Como mucho MAX_ENVIOS_POR_PASADA por hora.
//
// `enviar === null` es el MODO SEGURO (pruebas, previews): decide y cuenta, sin escribir ni mandar nada.
// ───────────────────────────────────────────────────────────

type Admin = SupabaseClient;

export type Enviar = (p: { to: string; estudioNombre: string; tipo: TipoBloqueo; href: string; permiso: () => Promise<Permiso> }) =>
  Promise<{ ok: boolean; skipped?: boolean; vetado?: Exclude<Permiso, 'si'>; error?: string; id?: string }>;

export interface FilaSenales {
  studio_id: string; nombre: string | null; owner_auth_user_id: string | null; alta_en: string;
  tiene_sala: boolean; tiene_instructora: boolean; tiene_tipo_clase: boolean; tiene_clase: boolean; tiene_tarifa: boolean;
  tiene_clientas: boolean; marca_personalizada: boolean; enlace_compartido: boolean;
  reservas_total: number; reservas_30d: number; ultima_accion: string | null; ultima_pantalla: string | null;
}

export function senalesDeFila(f: FilaSenales, ahora: Date): SenalesEstudio {
  return {
    hoy: hoyEnEstudio(ahora), ahora: ahora.toISOString(), creadoEn: f.alta_en, altaNueva: true,
    datosBasicos: true, salas: f.tiene_sala, instructoras: f.tiene_instructora, tipos: f.tiene_tipo_clase,
    clasesProgramadas: f.tiene_clase, tarifas: f.tiene_tarifa, cobrosOnline: false, clientas: f.tiene_clientas,
    marcaPersonalizada: f.marca_personalizada, enlaceCompartido: f.enlace_compartido,
    reservasTotal: f.reservas_total, reservas30d: f.reservas_30d, ultimaAccion: f.ultima_accion,
    ultimaPantalla: f.ultima_pantalla, funcionesUsadas: [],
  };
}

export interface ResumenRecuperacion {
  interruptor: boolean;
  modo: 'real' | 'seguro';
  estudios: number;
  resueltos: number;
  candidatos: number;
  enviados: number;
  simulados: number;
  fallidos: number;
  esperando: number;
}

export async function interruptorGlobal(admin: Admin): Promise<boolean> {
  const { data } = await admin.from('ajustes_plataforma').select('valor').eq('clave', 'recuperacion_automatica').maybeSingle();
  return (data?.valor as { activa?: boolean } | null)?.activa === true;
}

export async function recuperarEstudios(admin: Admin, opciones: { enviar: Enviar | null; ahora?: Date }): Promise<ResumenRecuperacion> {
  const ahora = opciones.ahora ?? new Date();
  const global = await interruptorGlobal(admin);
  const r: ResumenRecuperacion = { interruptor: global, modo: opciones.enviar ? 'real' : 'seguro', estudios: 0, resueltos: 0, candidatos: 0, enviados: 0, simulados: 0, fallidos: 0, esperando: 0 };

  const { data: filas, error } = await admin.rpc('senales_recuperacion', { p_studio_id: null });
  if (error) throw new Error(`senales_recuperacion: ${error.message}`);
  const porEstudio = new Map((filas as FilaSenales[] ?? []).map(f => [f.studio_id, f]));
  r.estudios = porEstudio.size;

  const { data: casosBd, error: eCasos } = await admin.from('recuperacion_casos').select('id, studio_id, tipo_bloqueo, canal, estado, creado_en, enviado_en, resuelto_en, gestion, aplazada_hasta')
    .order('creado_en', { ascending: false }).limit(5000);
  if (eCasos) throw new Error(`recuperacion_casos: ${eCasos.message}`);
  const casos = casosBd ?? [];

  // 1. Cerrar lo resuelto.
  if (opciones.enviar) {
    for (const c of casos) {
      if (c.resuelto_en || c.estado === 'fallido') continue;
      const f = porEstudio.get(c.studio_id as string);
      if (!f) continue;
      const s = senalesDeFila(f, ahora);
      const pendiente = detectarBloqueo(s, { sinInactividad: true });
      const res = resolucionDe({
        enviadoEn: (c.enviado_en as string | null) ?? null, ultimaAccion: s.ultimaAccion,
        sigueBloqueado: pendiente?.tipo === c.tipo_bloqueo,
      });
      if (!res) continue;
      const cambios: Record<string, unknown> = { resuelto_en: ahora.toISOString(), resolucion: res };
      if (c.estado === 'pendiente') cambios.estado = 'cancelado';
      const { error: e } = await admin.from('recuperacion_casos').update(cambios).eq('id', c.id).is('resuelto_en', null);
      if (!e) { r.resueltos++; c.resuelto_en = ahora.toISOString(); }
    }
  }
  if (!global) return r;

  // 2. Enviar a quien siga atascado.
  const { data: pausas } = await admin.from('recuperacion_pausas').select('studio_id');
  const pausados = new Set((pausas ?? []).map(p => p.studio_id as string));
  const previosDe = (id: string): CasoPrevio[] => casos.filter(c => c.studio_id === id).map(c => ({
    tipo: c.tipo_bloqueo as TipoBloqueo, canal: c.canal as CanalRecuperacion, estado: c.estado as EstadoRecuperacion,
    creadoEn: c.creado_en as string, gestion: c.gestion as CasoPrevio['gestion'], aplazadaHasta: c.aplazada_hasta as string | null,
  }));

  for (const f of porEstudio.values()) {
    if (r.enviados + r.simulados >= MAX_ENVIOS_POR_PASADA) break;
    const bloqueo = detectarBloqueo(senalesDeFila(f, ahora));
    if (!bloqueo) continue;
    r.candidatos++;
    const email = f.owner_auth_user_id ? await emailDeLaPropietaria(admin, f.owner_auth_user_id, null) : null;
    const decidir = (b: Bloqueo) => decidirEnvio({ tipo: b.tipo, ahora, global: true, pausado: pausados.has(f.studio_id), tieneCorreo: !!email, previos: previosDe(f.studio_id) });
    const d = decidir(bloqueo);
    if (d.accion === 'esperar') { r.esperando++; continue; }
    if (d.accion !== 'enviar' || !email) continue;
    if (!opciones.enviar) { r.simulados++; continue; }

    // Reclamar ANTES de enviar.
    const { data: reclamo, error: eRec } = await admin.from('recuperacion_casos').insert({
      studio_id: f.studio_id, tipo_bloqueo: bloqueo.tipo, canal: 'email', tarea: bloqueo.tarea, motivo: bloqueo.motivo,
      horas_sin_actividad: bloqueo.horasSinActividad, ultima_pantalla: f.ultima_pantalla,
    }).select('id').single();
    if (eRec) { if (eRec.code === '23505') continue; throw new Error(eRec.message); }

    // Volver a comprobar con datos frescos justo antes de enviar: si volvió o lo resolvió, se cancela.
    const { data: frescas } = await admin.rpc('senales_recuperacion', { p_studio_id: f.studio_id });
    const fresca = (frescas as FilaSenales[] | null)?.[0];
    const ahora2 = new Date();
    const b2 = fresca ? detectarBloqueo(senalesDeFila(fresca, ahora2)) : null;
    if (!b2 || b2.tipo !== bloqueo.tipo) {
      await admin.from('recuperacion_casos').update({ estado: 'cancelado', resuelto_en: ahora2.toISOString(), resolucion: 'volvio' }).eq('id', reclamo.id);
      continue;
    }

    const env = await opciones.enviar({
      to: email, estudioNombre: f.nombre ?? 'tu estudio', tipo: bloqueo.tipo, href: bloqueo.href,
      permiso: () => permisoNoEsencial(admin, f.owner_auth_user_id),
    });
    if (env.ok) {
      await admin.from('recuperacion_casos').update({ estado: 'enviado', enviado_en: new Date().toISOString(), mensaje_id: env.id ?? null }).eq('id', reclamo.id);
      r.enviados++;
      continue;
    }
    // Vetado (pidió solo lo esencial, o no se pudo leer su cuenta): sin caso abierto, y se sigue con los demás.
    if (env.vetado) { await admin.from('recuperacion_casos').delete().eq('id', reclamo.id); continue; }
    if (env.skipped) { await admin.from('recuperacion_casos').delete().eq('id', reclamo.id); break; } // Resend sin configurar: sin rastro
    r.fallidos++;
    await admin.from('recuperacion_casos').update({ estado: 'fallido', error: (env.error ?? 'No salió').slice(0, 200) }).eq('id', reclamo.id);
    Sentry.captureMessage('[recuperacion] el correo no salió', { level: 'warning', tags: { area: 'activacion' }, extra: { studioId: f.studio_id } });
    break; // si Resend falla, insistir con el siguiente solo repite el fallo
  }
  return r;
}

/** Entrega: el webhook de Resend actualiza el caso por su `mensaje_id`. Nunca lanza. */
export async function apuntarEntrega(admin: Admin, mensajeId: string, estado: 'entregado' | 'fallido'): Promise<void> {
  try {
    const cambios = estado === 'entregado' ? { estado, entregado_en: new Date().toISOString() } : { estado, error: 'Rebotó o fue marcado como spam' };
    await admin.from('recuperacion_casos').update(cambios).eq('mensaje_id', mensajeId).in('estado', ['enviado', 'entregado']);
  } catch (err) { Sentry.captureException(err); }
}
