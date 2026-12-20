// Cortesías y exención de matrícula, del lado del SERVIDOR (decisión del
// fundador, 19-dic-2026):
//  · la dirección (PROPIETARIO) siempre; recepción solo con el ajuste del estudio
//    `recepcion_da_cortesias`; nadie más (`puedeDarCortesia`);
//  · el motivo se valida aquí, no solo en la pantalla, y queda en la auditoría;
//  · la cortesía se marca (`suscripciones.es_cortesia`) para que NO cuente como
//    primer plan: la matrícula se cobra con el primer plan de pago;
//  · eximir la matrícula es una decisión expresa, con permiso y en la auditoría.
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

export interface FilaCortesia {
  id: string;
  studio_id: string;
  socio_id: string;
  plan_id: string;
  estado: 'ACTIVA';
  fecha_inicio: string;
  fecha_fin: string | null;
  sesiones_restantes: number | null;
  es_cortesia: true;
  baja_al_vencer: boolean;
}

export interface SuscripcionLeida { socio_id: string; plan_id: string; es_cortesia: boolean; estado: string; fecha_inicio: string | null }

export type ResultadoInsertar =
  | { ok: true }
  | { ok: false; codigo: 'DUPLICADO' | 'CUPO_ALTAS_LLENO' | 'ERROR'; mensaje: string };

export interface DepsCortesia {
  /** `null` si no se ha podido leer (→ 500, nunca «no concedido» por error). */
  ajusteRecepcion(studioId: string): Promise<boolean | null>;
  existeSocia(studioId: string, socioId: string): Promise<boolean | null>;
  leerPlan(studioId: string, planId: string): Promise<PlanCortesia | null | 'ERROR'>;
  insertarSuscripcion(fila: FilaCortesia): Promise<ResultadoInsertar>;
  /** La fila con ese id en el estudio (reintento de cortesía; alta que se exime). `undefined` si la lectura falla. */
  leerSuscripcion(studioId: string, id: string): Promise<SuscripcionLeida | null | undefined>;
  /** Planes de pago que tuvo (`contarPlanesDePago`), sin contar `excluirId`; `null` si no se sabe. */
  planesDePago(studioId: string, socioId: string, excluirId?: string): Promise<number | null>;
  /** ¿Ya consta la exención de la matrícula de esta suscripción? `null` si no se sabe. */
  exencionAnotada(studioId: string, suscripcionId: string): Promise<boolean | null>;
  auditar(entrada: EntradaServidor): Promise<void>;
  /** Como `auditar`, pero dice si quedó escrito: para lo que SOLO existe en la auditoría (la exención). */
  auditarObligatorio(entrada: EntradaServidor): Promise<boolean>;
  ahoraISO(): string;
  hoy(): string;
}

export interface Respuesta { status: number; body: Record<string, unknown> }

const ID_SUSCRIPCION = /^sus-[A-Za-z0-9_-]{6,60}$/;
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
  const fila: FilaCortesia = {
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

  const ins = await deps.insertarSuscripcion(fila);
  if (!ins.ok && ins.codigo === 'DUPLICADO') {
    const ya = await deps.leerSuscripcion(studioId, suscripcionId);
    if (ya && ya.socio_id === socioId && ya.plan_id === plan.id && ya.es_cortesia) {
      return { status: 200, body: { ok: true, yaHecho: true, suscripcion: fila } };
    }
    return { status: 409, body: { error: 'Ese identificador ya está en uso. Recarga e inténtalo otra vez.' } };
  }
  if (!ins.ok && ins.codigo === 'CUPO_ALTAS_LLENO') {
    return { status: 409, body: { error: 'Ese plan está completo de momento. Elige otro o libera una plaza.', codigo: 'CUPO_ALTAS_LLENO' } };
  }
  if (!ins.ok) return { status: 500, body: { error: 'No se ha podido asignar la cortesía: no se ha guardado nada. Inténtalo otra vez.' } };

  await deps.auditar({
    sesion, tabla: 'suscripciones', filaId: suscripcionId, operacion: 'INSERT', socioId,
    despues: { plan_id: plan.id, estado: 'ACTIVA', fecha_fin: fila.fecha_fin, es_cortesia: true },
    contexto: { accion: 'CORTESIA_ASIGNADA', plan: plan.nombre, motivo_cortesia: motivo.motivo },
  });
  return { status: 200, body: { ok: true, yaHecho: false, suscripcion: fila } };
}

/**
 * Exime EXPRESAMENTE la matrícula del primer plan de pago YA DADO DE ALTA. La
 * exención no cambia ninguna fila: su único rastro es el apunte de auditoría, y
 * solo se escribe ligado a una suscripción que existe. Si el alta falló, no hay
 * suscripción y no se anota nada (antes se anotaba primero y el alta podía fallar
 * después, dejando una exención sin alta). Quien llama, si esto no sale, cobra la
 * matrícula: sin constancia no hay exención.
 */
export async function eximirMatricula(deps: DepsCortesia, sesion: SesionCortesia, cuerpo: unknown): Promise<Respuesta> {
  const negado = await autorizar(deps, sesion);
  if (negado) return negado;

  const c = (cuerpo ?? {}) as Record<string, unknown>;
  const socioId = texto(c.socioId);
  const planId = texto(c.planId);
  const suscripcionId = texto(c.suscripcionId);
  if (!socioId || !planId || !ID_SUSCRIPCION.test(suscripcionId)) return { status: 400, body: { error: 'Petición no válida' } };
  const motivo = validarMotivoCortesia(c.motivo);
  if (!motivo.ok) return { status: 400, body: { error: motivo.error, codigo: 'MOTIVO_NO_VALIDO' } };

  const studioId = sesion.studioId;
  const errorLectura = { status: 500, body: { error: 'No se ha podido comprobar la matrícula. Inténtalo otra vez.' } };
  const [socia, plan, alta] = await Promise.all([
    deps.existeSocia(studioId, socioId), deps.leerPlan(studioId, planId), deps.leerSuscripcion(studioId, suscripcionId),
  ]);
  if (socia === null || plan === 'ERROR' || alta === undefined) return errorLectura;
  if (!socia) return { status: 404, body: { error: 'Ese cliente no existe en tu estudio', codigo: 'SOCIA_NO_ENCONTRADA' } };
  if (!plan) return { status: 404, body: { error: 'Ese plan no existe en tu estudio', codigo: 'PLAN_NO_ENCONTRADO' } };
  // Sin alta guardada no se exime nada: la exención es de ESTE plan recién dado de alta.
  if (!alta || alta.socio_id !== socioId || alta.plan_id !== plan.id || alta.es_cortesia
      || alta.estado !== 'ACTIVA' || alta.fecha_inicio !== deps.hoy()) {
    return { status: 409, body: { error: 'No hay un alta de hoy de este plan que eximir: no se ha eximido la matrícula.', codigo: 'ALTA_NO_ENCONTRADA' } };
  }
  const yaAnotada = await deps.exencionAnotada(studioId, suscripcionId);
  if (yaAnotada === null) return errorLectura;
  if (yaAnotada) return { status: 200, body: { ok: true, yaHecho: true } };
  // ¿Era su primer plan de pago? Sin contar el alta que se exime.
  const previos = await deps.planesDePago(studioId, socioId, suscripcionId);

  const d = decidirMatricula({ matriculaCatalogo: plan.matricula, planesPrevios: previos, esCortesia: false, eximida: false });
  if (!d.cobrar) {
    if (d.motivo === 'NO_SE_SABE') return { status: 500, body: { error: 'No se ha podido comprobar la matrícula. Inténtalo otra vez.' } };
    // Nada que eximir: no se apunta una exención que no ha perdonado nada.
    return { status: 409, body: { error: 'A este cliente no le toca pagar matrícula con este plan', codigo: d.motivo } };
  }

  // Si no queda escrito, no se exime (falla cerrada): quien llama cobra la matrícula.
  const anotada = await deps.auditarObligatorio({
    sesion, tabla: 'suscripciones', filaId: suscripcionId, operacion: 'UPDATE', socioId,
    antes: { matricula_a_cobrar: d.importeCatalogo },
    despues: { matricula_a_cobrar: 0 },
    contexto: { accion: 'MATRICULA_EXIMIDA', suscripcion_id: suscripcionId, plan_id: plan.id, plan: plan.nombre, importe: d.importeCatalogo, motivo_exencion: motivo.motivo },
  });
  if (!anotada) return { status: 500, body: { error: 'No se ha podido dejar constancia de la exención: no se ha eximido.' } };
  return { status: 200, body: { ok: true, yaHecho: false, importeEximido: d.importeCatalogo } };
}
