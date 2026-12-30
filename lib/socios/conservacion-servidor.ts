// Cierre, segregación y acceso excepcional desde el servidor. APAGADO: responde 404 hasta que la propuesta SQL sea
// una migración aplicada. Las comprobaciones de rol de aquí se suman a las de la base, no las sustituyen.
import type { SupabaseClient } from '@supabase/supabase-js';
import { CONSERVACION_ACTIVA } from './conservacion-acceso.ts';
import { RESULTADOS_STRIPE } from './conservacion-terceros.ts';

export interface Respuesta { status: number; body: Record<string, unknown> }

const MOTIVOS: Record<string, string> = {
  SIN_POLITICA: 'No hay una política de conservación aprobada.',
  SIN_SUPRESION: 'La supresión todavía no está ejecutada.',
  SIN_RESOLVER: 'La solicitud no está resuelta.',
  SIN_RESPUESTA: 'Falta la respuesta final.',
  SIN_SEGREGAR: 'Falta segregar lo que se conserva.',
  TERCEROS_PENDIENTES: 'Quedan terceros sin comprobar.',
  SIN_EVIDENCIA: 'Falta evidencia de alguno de los pasos.',
  YA_REGISTRADA: 'Ya estaba registrado.',
  NO_ENCONTRADA: 'No se ha encontrado.',
  SIN_JUSTIFICACION: 'Explica por qué se puede cerrar (al menos 30 caracteres).',
  SIN_PROPUESTA: 'Primero hay que proponer el cierre con sus evidencias.',
  MISMA_PERSONA: 'El cierre lo tiene que aprobar otra persona.',
  SOLO_EQUIPO: 'Solo el equipo de Tentare.',
  STRIPE_PENDIENTE: 'Faltan referencias de Stripe para ese resultado: queda pendiente de reconciliar.',
  SIN_PENDIENTES: 'No hay terceros pendientes que exceptuar.',
  ROL_NO_AUTORIZADO: 'Tu rol no puede cerrar esta solicitud.',
  SIN_AUTORIZACION: 'No hay una autorización aprobada y en plazo para ese dato.',
};
/** Art. 32.2 LOPDGDD: lo bloqueado solo se pone a disposición de estas. */
export const FINALIDADES = ['juzgados_tribunales', 'ministerio_fiscal', 'administracion_competente'];
export const MOTIVOS_EXCEPCION = ['no_verificable', 'sin_acceso_a_cuenta', 'sin_respuesta'];
const NO_DISPONIBLE: Respuesta = { status: 404, body: { error: 'No disponible' } };
const txt = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

async function rpc(admin: SupabaseClient, nombre: string, args: Record<string, unknown>): Promise<Respuesta> {
  const { data, error } = await admin.rpc(nombre, args);
  if (!error) return { status: 200, body: { resultado: data } };
  const clave = Object.keys(MOTIVOS).find((k) => error.message.includes(k));
  return clave ? { status: 409, body: { error: MOTIVOS[clave] } } : { status: 500, body: { error: 'No se pudo registrar' } };
}

/** Circuito B2C: solo la propietaria, con su estudio y su usuario sacados de la sesión, nunca del cuerpo. */
export async function accionConservacion(
  admin: SupabaseClient, sesion: { rol: string; studioId: string; userId: string }, cuerpo: Record<string, unknown>,
  activa: boolean = CONSERVACION_ACTIVA,
  /** Vuelve a preguntar a los terceros antes de cerrar. Sin ella no se cierra nada. */
  verificarTerceros?: (studioId: string, solicitudId: string) => Promise<boolean>,
): Promise<Respuesta> {
  if (!activa) return NO_DISPONIBLE;
  if (sesion.rol !== 'PROPIETARIO') return { status: 403, body: { error: 'Solo la propietaria' } };
  const base = { p_studio_id: sesion.studioId, p_actor: sesion.userId };
  const solicitud = txt(cuerpo.solicitudId);
  const faltan = { status: 400, body: { error: 'Faltan datos' } };
  switch (cuerpo.accion) {
    case 'segregar':
      return solicitud ? rpc(admin, 'registrar_segregacion_solicitud', { ...base, p_solicitud_id: solicitud }) : faltan;
    case 'cerrar': {
      const ref = txt(cuerpo.respuestaRef);
      const el = txt(cuerpo.respuestaEl);
      const nota = txt(cuerpo.nota);
      if (!solicitud || !ref || !el) return faltan;
      if (!nota || nota.length < 30) return { status: 400, body: { error: MOTIVOS.SIN_JUSTIFICACION } };
      if (!await sinAccesoExceptuado(admin, sesion.studioId, solicitud)
          && (!verificarTerceros || !await verificarTerceros(sesion.studioId, solicitud).catch(() => false))) {
        return { status: 409, body: { error: 'Stripe no confirma que no quede nada suyo. La solicitud sigue incompleta.' } };
      }
      return rpc(admin, 'registrar_cierre_solicitud', { ...base, p_solicitud_id: solicitud, p_respuesta_ref: ref, p_respuesta_el: el, p_nota: nota });
    }
    case 'excepcion-terceros': {
      const motivo = txt(cuerpo.motivo);
      const detalle = txt(cuerpo.detalle);
      const revisar = txt(cuerpo.revisarEl);
      if (!solicitud || !motivo || !MOTIVOS_EXCEPCION.includes(motivo) || !revisar) return faltan;
      if (!detalle || detalle.length < 30) return { status: 400, body: { error: MOTIVOS.SIN_JUSTIFICACION } };
      return rpc(admin, 'proponer_excepcion_terceros', { ...base, p_solicitud_id: solicitud, p_motivo: motivo, p_detalle: detalle, p_revisar_el: revisar });
    }
    case 'pendientes':
      return rpc(admin, 'supresiones_por_cerrar', base);
    case 'accesos':
      return rpc(admin, 'accesos_bloqueados', base);
    case 'pedir-acceso': {
      const filas = Array.isArray(cuerpo.filas) ? cuerpo.filas.map(txt).filter(Boolean) : [];
      const correccion = cuerpo.tipo === 'correccion';
      const finalidad = txt(cuerpo.finalidad);
      const organismo = txt(cuerpo.organismo);
      const tabla = txt(cuerpo.tabla);
      const expediente = txt(cuerpo.expediente);
      if (!tabla || !expediente || !filas.length || (!correccion && (!finalidad || !FINALIDADES.includes(finalidad) || !organismo))) return faltan;
      return rpc(admin, 'solicitar_acceso_bloqueado', { ...base, p_tipo: correccion ? 'correccion' : 'consulta',
        p_finalidad: correccion ? null : finalidad, p_organismo: correccion ? null : organismo, p_expediente: expediente, p_tabla: tabla, p_filas: filas });
    }
    case 'usar-acceso': {
      const autorizacion = txt(cuerpo.autorizacionId);
      const fila = txt(cuerpo.filaId);
      return autorizacion && fila ? rpc(admin, 'usar_acceso_bloqueado', { ...base, p_autorizacion: autorizacion, p_fila: fila }) : faltan;
    }
    default:
      return { status: 400, body: { error: 'Acción desconocida' } };
  }
}

/**
 * Sin acceso a una cuenta del estudio, Stripe no puede confirmar nada: solo entonces, y con la excepción aprobada y sin
 * vencer, se deja de preguntar. La base sigue exigiendo que cubra cada pendiente. Ante un fallo, se pregunta.
 */
async function sinAccesoExceptuado(admin: SupabaseClient, studioId: string, solicitudId: string): Promise<boolean> {
  const { data, error } = await admin.from('conservacion_excepciones_terceros').select('id')
    .eq('studio_id', studioId).eq('solicitud_id', solicitudId).eq('motivo', 'sin_acceso_a_cuenta')
    .not('aprobada_por', 'is', null).gte('revisar_el', new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' })).limit(1);
  return !error && !!data?.length;
}

/**
 * Circuito Tentare y aprobación de accesos. SOLO para rutas que ya han comprobado `exigirPermiso(req, 'admin.full')`.
 * El actor sale de esa comprobación, nunca del cuerpo.
 */
export async function accionInterna(
  admin: SupabaseClient, interno: { userId: string }, cuerpo: Record<string, unknown>, activa: boolean = CONSERVACION_ACTIVA,
  /** Vuelve a preguntar al Stripe de Tentare. Sin ella no se cierra nada. */
  verificarStripe?: (solicitudId: string) => Promise<boolean>,
): Promise<Respuesta> {
  if (!activa) return NO_DISPONIBLE;
  const faltan = { status: 400, body: { error: 'Faltan datos' } };
  const id = txt(cuerpo.id);
  switch (cuerpo.accion) {
    case 'listar':
      return rpc(admin, 'panel_conservacion_interno', {});
    case 'aprobar-acceso': {
      const autorizacion = txt(cuerpo.autorizacionId);
      return autorizacion ? rpc(admin, 'aprobar_acceso_bloqueado', { p_id: autorizacion, p_actor: interno.userId }) : faltan;
    }
    case 'aprobar-excepcion': {
      const excepcion = txt(cuerpo.excepcionId);
      return excepcion ? rpc(admin, 'aprobar_excepcion_terceros', { p_id: excepcion, p_actor: interno.userId }) : faltan;
    }
    case 'alta': {
      const estudio = txt(cuerpo.studioId);
      const recibida = txt(cuerpo.recibida);
      return estudio && recibida ? rpc(admin, 'registrar_alta_saas', { p_studio_id: estudio, p_actor: interno.userId, p_recibida: recibida }) : faltan;
    }
    case 'proponer': {
      const args: Record<string, unknown> = { p_id: id, p_actor: interno.userId };
      for (const paso of ['supresiones', 'retenciones', 'terceros', 'respuesta']) {
        args[`p_${paso}_el`] = txt(cuerpo[`${paso}El`]);
        args[`p_${paso}_ref`] = txt(cuerpo[`${paso}Ref`]);
      }
      if (!id || Object.values(args).some((v) => !v)) return { status: 400, body: { error: MOTIVOS.SIN_EVIDENCIA } };
      const nota = txt(cuerpo.nota);
      if (!nota || nota.length < 30) return { status: 400, body: { error: MOTIVOS.SIN_JUSTIFICACION } };
      const resultado = txt(cuerpo.stripeResultado);
      const detalle = txt(cuerpo.stripeDetalle);
      if (!resultado || !(RESULTADOS_STRIPE as readonly string[]).includes(resultado)) return { status: 400, body: { error: MOTIVOS.SIN_EVIDENCIA } };
      if (resultado !== 'eliminado' && (!detalle || detalle.length < 30)) return { status: 400, body: { error: MOTIVOS.SIN_JUSTIFICACION } };
      return rpc(admin, 'proponer_cierre_saas', { ...args, p_nota: nota, p_stripe_resultado: resultado, p_stripe_detalle: detalle });
    }
    // Aprobar y cerrar: otra persona (lo exige la base), con Stripe comprobado en este momento.
    case 'cerrar': {
      if (!id) return faltan;
      if (!verificarStripe || !await verificarStripe(id).catch(() => false)) {
        return { status: 409, body: { error: 'Stripe no confirma el resultado declarado. La solicitud sigue abierta.' } };
      }
      return rpc(admin, 'registrar_cierre_saas', { p_id: id, p_actor: interno.userId });
    }
    default:
      return { status: 400, body: { error: 'Acción desconocida' } };
  }
}
