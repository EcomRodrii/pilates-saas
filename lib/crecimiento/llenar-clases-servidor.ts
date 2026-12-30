// La mitad de servidor de «Llenar clases» (llenar-clases.ts, que es pura): las
// lecturas de la clase y de las clientas AHORA, y la escritura de la invitación.
// Lo usan la ruta (la lista y «Invitar») y el ejecutor, que vuelve a mirarlo todo
// justo antes de mandar cada correo.
//
// Va con service-role, sin RLS: el estudio sale siempre de la sesión de quien
// pide o de la fila que ya es de ese estudio, y cada consulta se acota a él.
// TODAS lanzan si no pueden leer: un fallo nunca es un «sí, invítala».
import { requireSupabaseAdmin } from '@/lib/db/supabase-admin';
import { reglasParaInvitar, topesDeReservaTS, type ReglasParaInvitar } from '@/lib/db/supabase-data-admin';
import { cierreAperturaSuave } from '@/lib/opening/apertura-suave';
import { contarPlazasLibres } from '@/lib/calendario/plazas-libres-servidor';
import { lecturasPlazasLibres } from '@/lib/calendario/plazas-libres-lecturas';
import { construirSnapshot } from '@/lib/decision/snapshot-cache';
import { construirIndices, evaluarAfinidad, type EvaluacionAfinidad } from '@/lib/decision/senales';
import { dbListSociasExcluidasDePerfilado } from '@/lib/decision/db';
import { leerSinMarketing } from '@/lib/privacidad/sin-marketing';
import { permisoComercial } from '@/lib/decision/canales-socia';
import { ALGORITHM_VERSION } from '@/lib/decision/version';
import { enTandas } from '@/lib/en-tandas';
import { mapSesion } from '@/lib/supabase-data';
import { cuandoEstudio, uid } from '@/lib/utils';
import type { Sesion } from '@/lib/types';
import {
  decidirEnvio,
  type CodigoCrearInvitacion, type ContextoClienta, type InvitacionExistente, type MotivoNoEnviada, type PuertoInvitar,
} from './llenar-clases.ts';

const MS_DIA = 86400000;
/** Cuántas clientas se comprueban, como mucho, para una clase: cada una es una llamada a `evaluar_reserva`. */
export const MAX_CANDIDATAS = 40;

export interface ClaseParaInvitar {
  sesion: Sesion;
  nombre: string;
  /** null = ahora no se puede reservar: cancelada, empezada o fuera de su ventana de reserva. */
  plazasLibres: number | null;
  /** Las reglas de reserva del estudio que `evaluar_reserva` no mira. */
  reglas: ReglasParaInvitar;
}

function comprobado<T>(que: string, r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(`llenar-clases: no se ha podido leer ${que}: ${r.error.message}`);
  return r.data;
}

/** La clase con sus plazas de ahora mismo. `null` si no es de este estudio (o no existe). */
export async function leerClase(studioId: string, sesionId: string, ahora: Date): Promise<ClaseParaInvitar | null> {
  const admin = requireSupabaseAdmin();
  const fila = comprobado('la clase', await admin.from('sesiones').select('*').eq('id', sesionId).eq('studio_id', studioId).maybeSingle());
  if (!fila) return null;
  const sesion = mapSesion(fila);
  const tipo = comprobado('el tipo de clase', await admin.from('tipos_clase').select('nombre')
    .eq('id', sesion.tipoClaseId).eq('studio_id', studioId).maybeSingle());
  const reglas = await reglasParaInvitar(admin, { studioId, tipoClaseId: sesion.tipoClaseId, inicioISO: sesion.inicio });
  const clase = { sesion, nombre: (tipo?.nombre as string | undefined)?.trim() || 'la clase', reglas };

  if (sesion.cancelada || new Date(sesion.inicio).getTime() <= ahora.getTime() || !reglas.ventanaAbierta) return { ...clase, plazasLibres: null };
  // Hasta el FIN de la clase: una avería que empiece a mitad también quita su plaza.
  const { sesiones } = await contarPlazasLibres(lecturasPlazasLibres(admin, studioId), {
    desdeIso: sesion.inicio, hastaIso: sesion.fin, ahoraMs: ahora.getTime(),
  });
  const hueco = sesiones.find(s => s.id === sesionId);
  return { ...clase, plazasLibres: hueco && !hueco.cancelada && !hueco.cerrado ? hueco.libres : null };
}

/** Lo que dice el mensaje: el nombre de la clienta, la clase y cuándo es, tal como están ahora. */
export function datosInvitacion(nombreSocia: string, clase: Pick<ClaseParaInvitar, 'nombre' | 'sesion'>): Record<string, string> {
  return { nombre: nombreSocia, clase: clase.nombre, cuando: cuandoEstudio(clase.sesion.inicio) };
}

type FilaMensaje = { id: string; socio_id: string; estado: string; accion: { tipo?: string } | null; resultado: { interrumpida?: boolean; incierto?: boolean } | null; resuelto_en: string };

/** La misma cuenta que `crear_invitacion_clase` y `aprobar_recomendacion_autonoma`: lo que salió o pudo salir. */
function leEscribio(f: Omit<FilaMensaje, 'resuelto_en'>): boolean {
  const salio = f.estado === 'APROBADA' || f.estado === 'EJECUTADA'
    || (f.estado === 'FALLIDA' && (f.resultado?.interrumpida === true || f.resultado?.incierto === true));
  return salio && (f.accion?.tipo === 'ENVIAR_EMAIL' || f.accion?.tipo === 'CONTACTO_MANUAL');
}

/**
 * Lo que se sabe AHORA de cada clienta para esta clase. Una que no es del estudio
 * o está de baja no sale en el mapa, y sin contexto no se invita.
 * `ignorar`: la propia invitación, al enviarla (si no, se frenaría a sí misma).
 */
export async function contextoClientas(
  p: { studioId: string; clase: Pick<ClaseParaInvitar, 'sesion' | 'reglas'>; socioIds: readonly string[]; diasEntreMensajes: number; ahora: Date; ignorar?: string },
): Promise<Map<string, ContextoClienta>> {
  const ids = [...new Set(p.socioIds)];
  if (ids.length === 0) return new Map();
  const admin = requireSupabaseAdmin();
  const { sesion, reglas } = p.clase;
  const desde = new Date(p.ahora.getTime() - p.diasEntreMensajes * MS_DIA).toISOString();
  const [fichasR, vetosR, mensajesR] = await Promise.all([
    admin.from('socios').select('id, email, activo, excluir_de_perfilado, consentimiento_marketing_texto').eq('studio_id', p.studioId).in('id', ids),
    admin.from('memoria_socio').select('socio_id, expira_en').eq('studio_id', p.studioId).in('socio_id', ids)
      .eq('clave', 'NO_CONTACTAR_HASTA').eq('activa', true),
    admin.from('recomendaciones').select('id, socio_id, estado, accion, resultado, resuelto_en').eq('studio_id', p.studioId).in('socio_id', ids)
      .gte('resuelto_en', desde).order('resuelto_en', { ascending: false }),
  ]);
  type Ficha = { id: string; email: string | null; activo: boolean | null; excluir_de_perfilado: boolean | null; consentimiento_marketing_texto: string | null };
  const fichas = (comprobado('las fichas', fichasR) as Ficha[]).filter(f => f.activo !== false);
  const vetadas = new Set((comprobado('los «no contactar»', vetosR) as { socio_id: string; expira_en: string | null }[])
    .filter(v => v.expira_en === null || new Date(v.expira_en) > p.ahora).map(v => v.socio_id));
  const ultimo = new Map<string, number>();
  for (const m of comprobado('los últimos mensajes', mensajesR) as FilaMensaje[]) {
    if (m.id === p.ignorar || !leEscribio(m) || ultimo.has(m.socio_id)) continue;
    ultimo.set(m.socio_id, (p.ahora.getTime() - new Date(m.resuelto_en).getTime()) / MS_DIA);
  }

  const sinMarketing = await leerSinMarketing(admin, p.studioId);
  const permisos = await permisoComercial(p.studioId, fichas);
  const codigos = new Map(await enTandas(fichas, 5, async (f): Promise<[string, string | null]> => {
    const { data, error } = await admin.rpc('evaluar_reserva', {
      p_studio_id: p.studioId, p_sesion_id: sesion.id, p_socio_id: f.id,
      p_opciones: { exigir_entitlement: reglas.exigirPlan, saltar_gate_impago: false, permite_lista_espera: false, aplicar_max_por_dia: true },
    });
    if (error) throw new Error(`llenar-clases: evaluar_reserva: ${error.message}`);
    const e = data as { puede?: boolean; codigo?: string } | null;
    if (e?.puede !== true) return [f.id, e?.codigo ?? 'desconocido'];
    // Lo que la reserva de la alumna mira además de la RPC: la apertura suave y las reservas a la vez.
    if (await cierreAperturaSuave(admin, p.studioId, f.id, sesion.inicio)) return [f.id, 'apertura-suave'];
    const tope = await topesDeReservaTS(admin, {
      studioId: p.studioId, socioId: f.id, sesionId: sesion.id, inicioISO: sesion.inicio,
      maxSimultaneas: reglas.maxSimultaneas, maxPorDia: null, pendientesCuentan: reglas.pendientesCuentan, estricto: true,
    });
    return [f.id, tope ? tope.excede : null];
  }));

  return new Map(fichas.map(f => [f.id, {
    codigoReserva: codigos.get(f.id) ?? null,
    email: f.email,
    consentimientoVigente: permisos.get(f.id)?.consentimientoVigente ?? false,
    correoRoto: permisos.get(f.id)?.correoRoto ?? false,
    noContactar: f.excluir_de_perfilado === true || sinMarketing.has(f.id) || vetadas.has(f.id),
    ultimoMensajeHaceDias: ultimo.get(f.id) ?? null,
  }]));
}

/** Las invitaciones que ya tiene una clase, por clienta. */
export async function invitacionesDeClase(studioId: string, sesionId: string): Promise<Map<string, InvitacionExistente>> {
  const filas = comprobado('las invitaciones', await requireSupabaseAdmin().from('recomendaciones').select('id, socio_id, estado, accion, resultado')
    .eq('studio_id', studioId).eq('sesion_id', sesionId).eq('tipo', 'INVITAR_A_CLASE')) as Omit<FilaMensaje, 'resuelto_en'>[];
  return new Map(filas.map(f => [f.socio_id, { id: f.id, sinCerrar: f.estado === 'APROBADA', cuenta: leEscribio(f) }]));
}

/**
 * Las clientas que encajan con la clase, las más afines primero. La costumbre sale
 * del snapshot (hasta 24 h); que hoy puedan reservar, no: eso lo dice
 * `contextoClientas`, así que aquí no se descarta a nadie por plan ni por reserva
 * con un dato de ayer. Quien se opuso al perfilado no se evalúa siquiera.
 */
export async function clientasAfines(studioId: string, sesion: Sesion, ahora: Date): Promise<EvaluacionAfinidad[]> {
  const [snapshot, excluidas] = await Promise.all([construirSnapshot(studioId, ahora), dbListSociasExcluidasDePerfilado(studioId)]);
  const sin = new Set(excluidas);
  const s = { ...snapshot, socios: snapshot.socios.filter(x => !sin.has(x.id)) };
  return evaluarAfinidad(sesion, s, construirIndices(s), ahora)
    .slice(0, MAX_CANDIDATAS)
    .map(e => ({ ...e, excluida: null }));
}

/** El puerto de `invitarAClase` conectado con Supabase. */
export function puertoInvitar(
  p: { studioId: string; clase: ClaseParaInvitar; userId: string; diasEntreMensajes: number; ahora: Date },
): PuertoInvitar {
  const sesionId = p.clase.sesion.id;
  const cuando = cuandoEstudio(p.clase.sesion.inicio);
  return {
    plazasLibres: async () => p.clase.plazasLibres,
    invitaciones: () => invitacionesDeClase(p.studioId, sesionId),
    contexto: (socioIds) => contextoClientas({ studioId: p.studioId, clase: p.clase, socioIds, diasEntreMensajes: p.diasEntreMensajes, ahora: p.ahora }),
    crear: async (socioId, tope) => {
      const admin = requireSupabaseAdmin();
      const ficha = comprobado('la ficha', await admin.from('socios').select('nombre').eq('id', socioId).eq('studio_id', p.studioId).maybeSingle());
      if (!ficha) return { codigo: 'CLIENTA_NO_ENCONTRADA', id: '' };
      const id = uid();
      const { data, error } = await admin.rpc('crear_invitacion_clase', {
        p_id: id, p_studio_id: p.studioId, p_sesion_id: sesionId, p_socio_id: socioId,
        p_titulo: `Invitación a ${p.clase.nombre}, ${cuando}`,
        p_motivo: 'Invitación a una clase con plazas libres.',
        p_datos: datosInvitacion(ficha.nombre as string, p.clase),
        p_algorithm_version: ALGORITHM_VERSION, p_resuelto_por: p.userId,
        p_dias_entre_mensajes: p.diasEntreMensajes, p_tope: tope,
      });
      if (error) throw new Error(`llenar-clases: crear_invitacion_clase: ${error.message}`);
      return { codigo: data as CodigoCrearInvitacion, id };
    },
  };
}

/**
 * Lo último antes del correo: la clase, sus plazas y la clienta, leídas otra vez.
 * Devuelve el motivo por el que NO sale, o los datos con los que se redacta. La
 * frecuencia ya la decidió la base de datos al crearla, bajo el lock de la clienta.
 */
export async function comprobarInvitacionAlEnviar(
  p: { studioId: string; sesionId: string; socioId: string; nombreSocia: string; recomendacionId: string; ahora: Date },
): Promise<{ motivo: MotivoNoEnviada } | { motivo: null; datos: Record<string, string> }> {
  const clase = await leerClase(p.studioId, p.sesionId, p.ahora);
  if (!clase || clase.plazasLibres === null) return { motivo: 'clase-no-disponible' };
  const contexto = await contextoClientas({
    studioId: p.studioId, clase, socioIds: [p.socioId], diasEntreMensajes: 1, ahora: p.ahora, ignorar: p.recomendacionId,
  });
  const ctx = contexto.get(p.socioId);
  const motivo = decidirEnvio({ plazasLibres: clase.plazasLibres, contexto: ctx ? { ...ctx, ultimoMensajeHaceDias: null } : undefined }, 1);
  return motivo ? { motivo } : { motivo: null, datos: datosInvitacion(p.nombreSocia, clase) };
}
