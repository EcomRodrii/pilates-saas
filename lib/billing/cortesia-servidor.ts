// Cortesías y exención de matrícula, del lado del SERVIDOR (decisión del
// fundador, 19-dic-2026):
//  · la dirección (PROPIETARIO) siempre; recepción solo con el ajuste del estudio
//    `recepcion_da_cortesias`; nadie más (`puedeDarCortesia`);
//  · el motivo se valida aquí, no solo en la pantalla, y queda en la auditoría;
//  · la cortesía se marca (`suscripciones.es_cortesia`) para que NO cuente como
//    primer plan: la matrícula se cobra con el primer plan de pago;
//  · eximir la matrícula es una decisión expresa, con permiso y en la auditoría;
//  · la suscripción y su apunte de auditoría se guardan JUNTOS (una transacción,
//    `insertar_suscripcion_con_auditoria`): o las dos cosas o ninguna. Nunca una
//    cortesía o una exención sin rastro, ni una exención de un alta que no existe.
//
// Las dependencias (lecturas, escritura, auditoría) se inyectan: las rutas pasan
// las de Supabase y los tests unos dobles, para comprobar CADA ROL ejecutando
// esta lógica de verdad (no leyendo el código).
//
// Sin alias `@/` en imports de valor: se prueba con `node --test`.

import { puedeDarCortesia } from '../permisos-reglas.ts';
import { cicloInicialDe } from '../bono-logic.ts';
import { validarMotivoCortesia } from './cortesia.ts';
import { decidirMatricula } from './primer-plan.ts';
import type { EntradaServidor } from '../auditoria/entrada-servidor.ts';
import type { Rol, TipoPlan } from '../types';

export interface SesionCortesia { userId: string; studioId: string; rol: string }

export interface PlanCortesia {
  id: string;
  nombre: string;
  tipo: TipoPlan;
  activo: boolean;
  sesiones: number | null;
  validezDias: number | null;
  periodicidadMeses: number | null;
  matricula: number | null;
}

export interface FilaSuscripcionNueva {
  id: string;
  studio_id: string;
  socio_id: string;
  plan_id: string;
  estado: 'ACTIVA';
  fecha_inicio: string;
  fecha_fin: string | null;
  sesiones_restantes: number | null;
  es_cortesia: boolean;
  baja_al_vencer: boolean;
}
/** La fila de una cortesía (`es_cortesia: true`). */
export type FilaCortesia = FilaSuscripcionNueva;

export interface SuscripcionLeida { socio_id: string; plan_id: string; es_cortesia: boolean }

export type ResultadoInsertar =
  | { ok: true }
  | { ok: false; codigo: 'DUPLICADO' | 'CUPO_ALTAS_LLENO' | 'ERROR'; mensaje: string };

export interface DepsCortesia {
  /** `null` si no se ha podido leer (→ 500, nunca «no concedido» por error). */
  ajusteRecepcion(studioId: string): Promise<boolean | null>;
  existeSocia(studioId: string, socioId: string): Promise<boolean | null>;
  leerPlan(studioId: string, planId: string): Promise<PlanCortesia | null | 'ERROR'>;
  /** La suscripción y su auditoría en UNA transacción: o las dos o ninguna. */
  insertarConAuditoria(fila: FilaSuscripcionNueva, entrada: EntradaServidor): Promise<ResultadoInsertar>;
  /** Para el reintento: la fila con ese id, si es suya. */
  leerSuscripcion(studioId: string, id: string): Promise<SuscripcionLeida | null>;
  /** Planes de pago que ya tuvo (`contarPlanesDePago`); `null` si no se sabe. */
  planesDePago(studioId: string, socioId: string): Promise<number | null>;
  ahoraISO(): string;
  hoy(): string;
}

export interface Respuesta { status: number; body: Record<string, unknown> }

const ID_SUSCRIPCION = /^sus-[A-Za-z0-9_-]{6,60}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** ¿Puede esta sesión dar cortesías / eximir matrícula? Lee el ajuste del estudio en el servidor. */
async function autorizar(deps: DepsCortesia, sesion: SesionCortesia): Promise<Respuesta | null> {
  const rol = sesion.rol as Rol;
  // Sin permiso posible por el rol: ni se lee el ajuste.
  if (!puedeDarCortesia(rol, true)) {
    return { status: 403, body: { error: 'Tu rol no puede dar cortesías ni eximir la matrícula', codigo: 'SIN_PERMISO' } };
  }
  if (rol === 'PROPIETARIO') return null;
  const ajuste = await deps.ajusteRecepcion(sesion.studioId);
  if (ajuste === null) return { status: 500, body: { error: 'No se ha podido comprobar tu permiso. Inténtalo otra vez.' } };
  if (!puedeDarCortesia(rol, ajuste)) {
    return { status: 403, body: { error: 'Tu estudio no ha dado a recepción permiso para dar cortesías', codigo: 'SIN_PERMISO' } };
  }
  return null;
}

/** Inserta fila + auditoría y traduce el resultado; un reintento del mismo alta devuelve lo hecho. */
async function guardarConAuditoria(
  deps: DepsCortesia, fila: FilaSuscripcionNueva, entrada: EntradaServidor, queSeHace: string,
): Promise<Respuesta> {
  const ins = await deps.insertarConAuditoria(fila, entrada);
  if (ins.ok) return { status: 200, body: { ok: true, yaHecho: false, suscripcion: fila } };
  if (ins.codigo === 'DUPLICADO') {
    // Fila y auditoría se guardan juntas: si la fila está, su auditoría también.
    const ya = await deps.leerSuscripcion(fila.studio_id, fila.id);
    if (ya && ya.socio_id === fila.socio_id && ya.plan_id === fila.plan_id && ya.es_cortesia === fila.es_cortesia) {
      return { status: 200, body: { ok: true, yaHecho: true, suscripcion: fila } };
    }
    return { status: 409, body: { error: 'Ese identificador ya está en uso. Recarga e inténtalo otra vez.' } };
  }
  if (ins.codigo === 'CUPO_ALTAS_LLENO') {
    return { status: 409, body: { error: 'Ese plan está completo de momento. Elige otro o libera una plaza.', codigo: 'CUPO_ALTAS_LLENO' } };
  }
  return { status: 500, body: { error: `No se ha podido ${queSeHace}: no se ha guardado nada. Inténtalo otra vez.` } };
}

/** Asigna un plan SIN COBRO. No crea recibo ni cobra matrícula, y no cuenta como primer plan. */
export async function asignarCortesia(deps: DepsCortesia, sesion: SesionCortesia, cuerpo: unknown): Promise<Respuesta> {
  const negado = await autorizar(deps, sesion);
  if (negado) return negado;

  const c = (cuerpo ?? {}) as Record<string, unknown>;
  const socioId = texto(c.socioId);
  const planId = texto(c.planId);
  const suscripcionId = texto(c.suscripcionId);
  if (!socioId || !planId || !ID_SUSCRIPCION.test(suscripcionId)) {
    return { status: 400, body: { error: 'Petición no válida' } };
  }
  const motivo = validarMotivoCortesia(c.motivo);
  if (!motivo.ok) return { status: 400, body: { error: motivo.error, codigo: 'MOTIVO_NO_VALIDO' } };

  const studioId = sesion.studioId;
  const [socia, plan] = await Promise.all([deps.existeSocia(studioId, socioId), deps.leerPlan(studioId, planId)]);
  if (socia === null || plan === 'ERROR') return { status: 500, body: { error: 'No se ha podido comprobar el plan. Inténtalo otra vez.' } };
  if (!socia) return { status: 404, body: { error: 'Ese cliente no existe en tu estudio', codigo: 'SOCIA_NO_ENCONTRADA' } };
  if (!plan) return { status: 404, body: { error: 'Ese plan no existe en tu estudio', codigo: 'PLAN_NO_ENCONTRADO' } };
  if (!plan.activo) return { status: 409, body: { error: 'Ese plan está desactivado', codigo: 'PLAN_INACTIVO' } };

  const ciclo = cicloInicialDe(
    { tipo: plan.tipo, sesiones: plan.sesiones ?? null, validezDias: plan.validezDias ?? null, periodicidadMeses: plan.periodicidadMeses ?? undefined },
    deps.ahoraISO(),
  );
  const fila: FilaSuscripcionNueva = {
    id: suscripcionId,
    studio_id: studioId,
    socio_id: socioId,
    plan_id: plan.id,
    estado: 'ACTIVA',
    fecha_inicio: deps.hoy(),
    fecha_fin: ciclo.fechaFin,
    sesiones_restantes: ciclo.sesionesRestantes,
    es_cortesia: true,
    // Una cuota regalada cubre UN ciclo y no se renueva sola: la renovación la
    // cobraría a una clienta que no ha contratado nada (y sin matrícula). Para
    // seguir, el estudio le asigna un plan de pago, que es cuando se cobra la matrícula.
    baja_al_vencer: plan.tipo === 'MENSUAL',
  };
  return guardarConAuditoria(deps, fila, {
    sesion, tabla: 'suscripciones', filaId: suscripcionId, operacion: 'INSERT', socioId,
    despues: { plan_id: plan.id, estado: 'ACTIVA', fecha_fin: fila.fecha_fin, es_cortesia: true },
    contexto: { accion: 'CORTESIA_ASIGNADA', plan: plan.nombre, motivo_cortesia: motivo.motivo },
  }, 'asignar la cortesía');
}

/**
 * Da de alta el primer plan de pago con la matrícula EXIMIDA expresamente. Todo se
 * comprueba ANTES de escribir (permiso, motivo, que es su primer plan de pago y que
 * ese plan lleva matrícula) y luego el alta y el apunte de la exención se guardan
 * juntos. Si algo falla no queda nada: ni alta, ni exención.
 *
 * El ciclo (fin y sesiones) lo calcula la pantalla con las reglas del estudio
 * (prorrateo de alta), igual que en un alta normal, que el navegador ya puede
 * escribir por RLS: aquí se exige su forma, el estudio de la sesión y que empiece hoy.
 */
export async function altaConMatriculaEximida(deps: DepsCortesia, sesion: SesionCortesia, cuerpo: unknown): Promise<Respuesta> {
  const negado = await autorizar(deps, sesion);
  if (negado) return negado;

  const c = (cuerpo ?? {}) as Record<string, unknown>;
  const socioId = texto(c.socioId);
  const planId = texto(c.planId);
  const s = (c.suscripcion ?? {}) as Record<string, unknown>;
  const suscripcionId = texto(s.id);
  const fechaFin = s.fechaFin === null ? null : texto(s.fechaFin);
  const sesiones = s.sesionesRestantes === null ? null : s.sesionesRestantes;
  if (!socioId || !planId || !ID_SUSCRIPCION.test(suscripcionId)
      || (fechaFin !== null && !FECHA.test(fechaFin))
      || (sesiones !== null && !(typeof sesiones === 'number' && Number.isInteger(sesiones) && sesiones >= 0 && sesiones <= 1000))) {
    return { status: 400, body: { error: 'Petición no válida' } };
  }
  const motivo = validarMotivoCortesia(c.motivo);
  if (!motivo.ok) return { status: 400, body: { error: motivo.error, codigo: 'MOTIVO_NO_VALIDO' } };

  const studioId = sesion.studioId;
  const hoy = deps.hoy();
  if (texto(s.fechaInicio) !== hoy || (fechaFin !== null && fechaFin < hoy)) {
    return { status: 400, body: { error: 'Las fechas del alta no son válidas. Recarga e inténtalo otra vez.' } };
  }
  const [socia, plan, previos] = await Promise.all([
    deps.existeSocia(studioId, socioId), deps.leerPlan(studioId, planId), deps.planesDePago(studioId, socioId),
  ]);
  if (socia === null || plan === 'ERROR') return { status: 500, body: { error: 'No se ha podido comprobar la matrícula. Inténtalo otra vez.' } };
  if (!socia) return { status: 404, body: { error: 'Ese cliente no existe en tu estudio', codigo: 'SOCIA_NO_ENCONTRADA' } };
  if (!plan) return { status: 404, body: { error: 'Ese plan no existe en tu estudio', codigo: 'PLAN_NO_ENCONTRADO' } };
  if (!plan.activo) return { status: 409, body: { error: 'Ese plan está desactivado', codigo: 'PLAN_INACTIVO' } };

  const d = decidirMatricula({ matriculaCatalogo: plan.matricula, planesPrevios: previos, esCortesia: false, eximida: false });
  if (!d.cobrar) {
    if (d.motivo === 'NO_SE_SABE') return { status: 500, body: { error: 'No se ha podido comprobar la matrícula. Inténtalo otra vez.' } };
    // Nada que eximir: no se apunta una exención que no perdona nada (ni se da el alta aquí).
    return { status: 409, body: { error: 'A este cliente no le toca pagar matrícula con este plan: asígnalo sin eximirla.', codigo: d.motivo } };
  }

  const fila: FilaSuscripcionNueva = {
    id: suscripcionId,
    studio_id: studioId,
    socio_id: socioId,
    plan_id: plan.id,
    estado: 'ACTIVA',
    fecha_inicio: hoy,
    fecha_fin: fechaFin,
    sesiones_restantes: sesiones as number | null,
    es_cortesia: false,
    baja_al_vencer: false,
  };
  const r = await guardarConAuditoria(deps, fila, {
    sesion, tabla: 'suscripciones', filaId: suscripcionId, operacion: 'INSERT', socioId,
    antes: { matricula_a_cobrar: d.importeCatalogo },
    despues: { plan_id: plan.id, estado: 'ACTIVA', fecha_fin: fechaFin, matricula_a_cobrar: 0 },
    contexto: { accion: 'MATRICULA_EXIMIDA', suscripcion_id: suscripcionId, plan_id: plan.id, plan: plan.nombre, importe: d.importeCatalogo, motivo_exencion: motivo.motivo },
  }, 'dar de alta el plan');
  if (r.status === 200) r.body.importeEximido = d.importeCatalogo;
  return r;
}
