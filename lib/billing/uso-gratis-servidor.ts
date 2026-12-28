import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Sentry from '@sentry/nextjs';
// Rutas relativas: lo mismo que estado-servidor (lo cargan módulos que prueba `node --test`).
import { cargarEstadosClientas } from '../clientas/estado-servidor.ts';
import type { OrigenReserva } from '../migracion/batches.ts';
import {
  estadoDeLoGuardado, estadoGratis, medicionDelGrupo, ESTADO_GRATIS, ESTADO_GRATIS_CERRADO, type EstadoGratis, type UsoGratis,
} from './plan-gratis.ts';
import { hoyEnEstudio, inicioDelDiaEstudio, masDias } from '../utils.ts';
import { detectarVinculosGratis, estudiosVinculadosGratis, leerVinculadosGratis } from './vinculos-gratis-servidor.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Cuánto usa el plan gratis una dueña (plan-gratis.ts): mide, guarda y lee.
//
// · Las alumnas «Activa» salen de la MISMA función que el chip de Clientas y el
//   Resumen (`cargarEstadosClientas`), en el servidor: el número que cierra es
//   el número que ella ve.
// · Las reservas, de las clases de los últimos 30 días (por la fecha de la
//   clase, desde el principio de ese día en Madrid hasta ahora), sin canceladas,
//   lista de espera ni pendientes de aprobar. Las de clase fija cuentan; una
//   falta (NO_ASISTIO) también: la plaza se ocupó.
// · Las reservas importadas de clases anteriores a la primera importación del
//   titular, no. Se sabe cuáles son por `migracion_batches`,
//   que solo escribe el servidor al importar, con la clase y el cliente de
//   cada una: el id de la reserva solo no vale de prueba.
// · Se suman TODOS los estudios gratis de la misma dueña (también uno que se
//   quedó con `cadena_id` de un Checkout de Cadena abandonado): trocear el
//   estudio no lo hace gratis.
// · Y los de OTRAS cuentas que son el mismo negocio (misma cuenta de Stripe,
//   mismo NIF o la mayoría de las alumnas: vinculos-gratis.ts). Cambiar de
//   correo no hace gratis el estudio.
// · Medir es caro (todas las reservas del grupo): se guarda en `uso_plan_gratis`
//   y el gate lo vuelve a medir después de contestar si tiene más de
//   HORAS_VIGENCIA. Una medición a la vez por estudio: se RESERVA con una
//   escritura condicional (`intento_en`), y si falla no se reintenta hasta
//   pasado MINUTOS_ENTRE_INTENTOS. Si algo falla al medir no se guarda nada (un
//   «0» inventado escondería un exceso); un estudio gratis sin medir más de
//   HORAS_SIN_MEDIR_AVISO va a Sentry.
// · El informe en seco de bajas (lib/retencion/gratis-en-seco-servidor.ts) mide
//   con ESTAS funciones (`estudiosGratisDeLaDuena`, `medirUsoGratis`) y deriva
//   con las mismas reglas puras (plan-gratis.ts), pero no guarda nada aquí.
// ─────────────────────────────────────────────────────────────────────────────

/** Cada cuánto se vuelve a medir. El margen es de días: medio día de retraso no cambia nada. */
export const HORAS_VIGENCIA = 12;
const MINUTOS_ENTRE_INTENTOS = 15;
const HORAS_SIN_MEDIR_AVISO = 24;
/** Ventana de las reservas: «150 reservas al mes» son 150 en las clases de los últimos 30 días. */
export const DIAS_VENTANA_RESERVAS = 30;
/** Las que no son uso: no ocupan plaza. */
const RESERVAS_QUE_NO_CUENTAN = '(CANCELADA,LISTA_ESPERA,PENDIENTE_APROBACION)';
/** Filas por página. PostgREST puede cortar antes: se pagina por id hasta que no quede ninguna. */
const FILAS_POR_PAGINA = 1000;

export interface FilaUso {
  studio_id: string;
  alumnas_activas: number | null;
  reservas_30_dias: number | null;
  excedido_desde: string | null;
  medido_en: string | null;
  creado_en: string;
}

/**
 * Los estudios gratis (abiertos o cerrados) de la dueña, con el que se mira
 * siempre dentro, y los de otras cuentas vinculados a ellos (mismo Stripe, NIF o
 * alumnas: vinculos-gratis.ts). `null` si la lectura de la dueña falla.
 */
export async function estudiosGratisDeLaDuena(admin: SupabaseClient, studioId: string, ownerId: string | null): Promise<string[] | null> {
  const g = await grupoDeLaDuena(admin, studioId, ownerId);
  return g && [...g.propios, ...g.vinculados];
}

/** El grupo, separado: los de la dueña y los de otras cuentas a los que se suma. */
export async function grupoDeLaDuena(
  admin: SupabaseClient, studioId: string, ownerId: string | null, vinculadosDe = estudiosVinculadosGratis as
    (a: SupabaseClient, g: readonly string[]) => Promise<string[] | null>,
): Promise<{ propios: string[]; vinculados: string[] } | null> {
  let propios = [studioId];
  if (ownerId) {
    const { data, error } = await admin.from('studios').select('id')
      .eq('owner_auth_user_id', ownerId).in('subscription_status', [ESTADO_GRATIS, ESTADO_GRATIS_CERRADO]);
    if (error) return null;
    propios = [...new Set([studioId, ...((data ?? []) as { id: string }[]).map(s => s.id)])];
  }
  // Y los de otras cuentas que son el mismo negocio (vinculos-gratis.ts): con un
  // correo nuevo no se empieza de cero.
  const vinculados = await vinculadosDe(admin, propios);
  return vinculados && { propios, vinculados };
}

/** Todas las filas de una consulta, por páginas de id creciente (no se salta ni repite si entran filas nuevas). `null` si falla. */
async function todasPorId<T extends { id: string }>(
  pagina: (despuesDe: string) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[] | null> {
  const filas: T[] = [];
  for (let ultimo = '';;) {
    const { data, error } = await pagina(ultimo);
    if (error || !data) return null;
    const lote = data as T[];
    if (lote.length === 0) return filas;
    filas.push(...lote);
    ultimo = lote[lote.length - 1].id;
  }
}

/** id → «clase cliente» de cada reserva importada (lotes sin deshacer). */
async function origenDeImportadas(admin: SupabaseClient, studioId: string): Promise<Map<string, string> | null> {
  const lotes = await todasPorId<{ id: string; origen: OrigenReserva[] | null }>(despuesDe => admin.from('migracion_batches')
    .select('id, origen:ids_creados->reservas_origen')
    .eq('studio_id', studioId).is('deshecho_en', null)
    .not('ids_creados->reservas_origen', 'is', null)
    .gt('id', despuesDe).order('id').limit(FILAS_POR_PAGINA));
  if (!lotes) return null;
  return new Map(lotes.flatMap(l => l.origen ?? []).map(([id, sesion, socio]) => [id, `${sesion} ${socio}`]));
}

/**
 * El corte de la migración: la PRIMERA vez que el titular (todos sus estudios y los vinculados) importó reservas,
 * cuente o no aquel lote ya como deshecho. No se renueva con cada importación: si no, bastaría subir cada semana las
 * clases ya dadas para no pasar nunca del límite. `null` si no se puede leer.
 */
async function corteDeMigracion(admin: SupabaseClient, studioId: string): Promise<number | null> {
  const { data: estudio, error } = await admin.from('studios').select('owner_auth_user_id').eq('id', studioId).maybeSingle();
  if (error) return null;
  let propios = [studioId];
  const dueno = (estudio as { owner_auth_user_id: string | null } | null)?.owner_auth_user_id;
  if (dueno) {
    const { data, error: e } = await admin.from('studios').select('id').eq('owner_auth_user_id', dueno);
    if (e) return null;
    propios = [...new Set([studioId, ...((data ?? []) as { id: string }[]).map(s => s.id)])];
  }
  const vinculados = await leerVinculadosGratis(admin, propios);
  if (!vinculados) return null;
  const grupo = [...propios, ...vinculados];
  const { data: primero, error: eLote } = await admin.from('migracion_batches').select('creado_en')
    .in('studio_id', grupo).not('ids_creados->reservas_origen', 'is', null)
    .order('creado_en').limit(1);
  const fecha = (primero as { creado_en: string }[] | null)?.[0]?.creado_en;
  return eLote || !fecha ? null : Date.parse(fecha);
}

/**
 * Las reservas de la ventana que cuentan para el límite. No cuentan las importadas de clases anteriores al corte de la
 * migración (historial), mientras sigan siendo la misma (mismo id, clase y cliente). Una clase dada después, o una
 * reserva movida o reasignada, es uso en Tentare. `null` si algo no se puede leer.
 *
 * Sin importaciones, un recuento. Con ellas, se leen las filas de la ventana (no las de todo lo importado nunca) y se
 * descuenta sobre esas mismas filas: restar dos recuentos hechos en momentos distintos podía contar de menos. El
 * registro se lee DESPUÉS de las reservas, y el importador lo escribe ANTES de insertar.
 */
export async function reservasQueCuentan(
  admin: SupabaseClient, studioId: string, desde: string, hasta: string,
): Promise<number | null> {
  const consulta = (columnas: string, opciones?: { count: 'exact'; head: true }) => admin.from('reservas')
    .select(columnas, opciones)
    .eq('studio_id', studioId)
    .not('estado', 'in', RESERVAS_QUE_NO_CUENTAN)
    .gte('sesiones.inicio', desde).lte('sesiones.inicio', hasta);

  const { count, error } = await consulta('id, sesiones!inner(inicio)', { count: 'exact', head: true });
  if (error || count === null) return null;
  if (count === 0) return 0;
  const hay = await origenDeImportadas(admin, studioId);
  if (!hay) return null;
  if (hay.size === 0) return count;

  const filas = await todasPorId<{ id: string; sesion_id: string; socio_id: string; sesiones: { inicio: string } }>(despuesDe =>
    consulta('id, sesion_id, socio_id, sesiones!inner(inicio)').gt('id', despuesDe).order('id').limit(FILAS_POR_PAGINA));
  const origen = filas && await origenDeImportadas(admin, studioId);
  if (!filas || !origen) return null;
  const corte = await corteDeMigracion(admin, studioId);
  if (corte === null) return null;
  return filas.filter(f => !(origen.get(f.id) === `${f.sesion_id} ${f.socio_id}` && Date.parse(f.sesiones.inicio) < corte)).length;
}

/** Mide alumnas y reservas de cada estudio. `null` si cualquier lectura falla. Solo lee. */
export async function medirUsoGratis(admin: SupabaseClient, ids: string[], ahora: Date): Promise<Map<string, UsoGratis> | null> {
  const hoy = hoyEnEstudio(ahora);
  // Las clases desde el principio (Madrid) de hace 29 días hasta ahora: 30 días de calendario.
  const desde = inicioDelDiaEstudio(masDias(hoy, -(DIAS_VENTANA_RESERVAS - 1)));
  const hasta = ahora.toISOString();
  const usos = new Map<string, UsoGratis>(ids.map(id => [id, { alumnasActivas: 0, reservas30Dias: 0 }]));

  for (const id of ids) {
    const estados = await cargarEstadosClientas(admin, id, { ahora });
    if (!estados) return null;
    let activas = 0;
    for (const e of estados.values()) if (e.estado === 'ACTIVA') activas++;
    usos.get(id)!.alumnasActivas = activas;

    const reservas = await reservasQueCuentan(admin, id, desde, hasta);
    if (reservas === null) return null;
    usos.get(id)!.reservas30Dias = reservas;
  }
  return usos;
}

export interface LecturaUsoGratis {
  estado: EstadoGratis;
  /** Toca volver a medir (falta alguna cifra o son de hace más de HORAS_VIGENCIA). */
  caducado: boolean;
  /** Desde cuándo se pasó el grupo según lo guardado (la fecha más antigua). */
  excedidoDesde: string | null;
}

export const COLUMNAS_USO = 'studio_id, alumnas_activas, reservas_30_dias, excedido_desde, medido_en, creado_en';

/** Lo guardado de un grupo, ya derivado (lo que ve el gate). Puro: no lee ni avisa. */
export function lecturaDeLoGuardado(filas: readonly FilaUso[], ids: readonly string[], ahora: Date): LecturaUsoGratis {
  const { estado, excedidoDesde, medidas } = estadoDeLoGuardado(filas.map(f => ({
    alumnasActivas: f.alumnas_activas, reservas30Dias: f.reservas_30_dias, excedidoDesde: f.excedido_desde, medidoEn: f.medido_en,
  })), ids.length, hoyEnEstudio(ahora));
  // Un estudio del grupo sin medir: hasta medirlo no se dice nada del uso.
  const viejo = medidas.length < ids.length
    || medidas.some(m => ahora.getTime() - new Date(m.medidoEn!).getTime() > HORAS_VIGENCIA * 3_600_000);
  return { estado, caducado: viejo, excedidoDesde };
}

/** Lee lo guardado del grupo de la dueña y deriva el estado. Nunca mide. */
export async function leerUsoGratis(admin: SupabaseClient, studioId: string, ownerId: string | null, ahora: Date): Promise<LecturaUsoGratis> {
  const hoy = hoyEnEstudio(ahora);
  const ids = await estudiosGratisDeLaDuena(admin, studioId, ownerId);
  const sinCifras = (excedidoDesde: string | null): LecturaUsoGratis => ({ estado: estadoGratis({ uso: null, excedidoDesde, hoy }), caducado: true, excedidoDesde });
  if (!ids) return sinCifras(null);
  const { data, error } = await admin.from('uso_plan_gratis').select(COLUMNAS_USO).in('studio_id', ids);
  if (error) return sinCifras(null);
  const filas = (data ?? []) as FilaUso[];
  const lectura = lecturaDeLoGuardado(filas, ids, ahora);
  if (!lectura.estado.uso) {
    const atascada = filas.find(f => !f.medido_en && ahora.getTime() - new Date(f.creado_en).getTime() > HORAS_SIN_MEDIR_AVISO * 3_600_000);
    if (atascada) {
      Sentry.captureMessage('[plan gratis] un estudio gratis lleva más de un día sin poder medirse', {
        level: 'warning', tags: { area: 'billing' }, extra: { studioId: atascada.studio_id },
      });
    }
  }
  return lectura;
}

/**
 * Reserva la medición del estudio: una a la vez, y sin reintentar en bucle si
 * la anterior falló hace poco. Crea la fila la primera vez.
 */
async function reservarMedicion(admin: SupabaseClient, studioId: string, ahora: Date): Promise<boolean> {
  await admin.from('uso_plan_gratis').upsert({ studio_id: studioId }, { onConflict: 'studio_id', ignoreDuplicates: true });
  const limite = new Date(ahora.getTime() - MINUTOS_ENTRE_INTENTOS * 60_000).toISOString();
  const { data, error } = await admin.from('uso_plan_gratis').update({ intento_en: ahora.toISOString() })
    .eq('studio_id', studioId).or(`intento_en.is.null,intento_en.lt.${limite}`).select('studio_id');
  return !error && !!data?.length;
}

/**
 * Mide el grupo de la dueña y lo guarda, con el margen al día. Se llama
 * DESPUÉS de contestar (`after()` en el gate): nadie espera por esto.
 */
export async function refrescarUsoGratis(
  admin: SupabaseClient, studioId: string, ownerId: string | null, ahora: Date, { detectarVinculos = true } = {},
): Promise<boolean> {
  if (!(await reservarMedicion(admin, studioId, ahora))) return false;
  // Antes de medir, ¿es otra cuenta del mismo negocio? Nunca lanza.
  if (detectarVinculos) await detectarVinculosGratis(admin, studioId);
  // Sin poder leer el grupo entero no se guarda nada: queda la última medición buena y se reintenta.
  const grupo = await grupoDeLaDuena(admin, studioId, ownerId, leerVinculadosGratis);
  if (!grupo) return false;
  const ids = [...grupo.propios, ...grupo.vinculados];
  const usos = await medirUsoGratis(admin, ids, ahora);
  if (!usos) return false;
  const { data: previas } = await admin.from('uso_plan_gratis').select('excedido_desde').in('studio_id', ids);
  const { excedidoDesde: desde } = medicionDelGrupo(
    [...usos.values()], ((previas ?? []) as { excedido_desde: string | null }[]).map(p => p.excedido_desde), hoyEnEstudio(ahora),
  );
  const medidoEn = ahora.toISOString();
  const cifras = (id: string) => {
    const u = usos.get(id)!;
    return { studio_id: id, alumnas_activas: u.alumnasActivas, reservas_30_dias: u.reservas30Dias, medido_en: medidoEn };
  };
  // La fecha de exceso solo en los de la dueña: el estudio de otra cuenta al que
  // se suma (vinculos-gratis.ts) se mide, pero su margen no se toca nunca.
  const { error } = await admin.from('uso_plan_gratis')
    .upsert(grupo.propios.map(id => ({ ...cifras(id), excedido_desde: desde })), { onConflict: 'studio_id' });
  if (error) return false;
  if (grupo.vinculados.length > 0) {
    const { error: eV } = await admin.from('uso_plan_gratis').upsert(grupo.vinculados.map(cifras), { onConflict: 'studio_id' });
    if (eV) return false;
  }
  return true;
}
