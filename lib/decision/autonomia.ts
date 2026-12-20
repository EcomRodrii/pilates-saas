// ─────────────────────────────────────────────────────────────────────────────
// Piloto automático del Decision OS — lógica pura (ver autonomia.test.ts).
//
// Decide qué recomendaciones pueden EJECUTARSE SOLAS (sin aprobación del dueño).
// El pipeline ya calcula `nivelAutonomia` (0-3) por recomendación, topado por su
// confianza; aquí se combina con la config del estudio para seleccionar las que
// se auto-aprueban. La ejecución en sí reutiliza F3 (DECISION_APPROVED).
//
// SEGURIDAD: off por defecto; solo ALTA confianza + autonomía ≥2; NUNCA cobros a
// tarjeta (COBRAR_RECIBOS queda fuera de la allowlist pase lo que pase); tope
// diario por estudio. Sin I/O — determinista y testeable.
//
// Autopilot (Crecimiento F3) añade dos límites de la propietaria: un mensaje
// a una misma clienta como mucho cada `diasEntreMensajes` días (lo vuelve a
// comprobar `aprobar_recomendacion_autonoma` bajo su lock) y los descuentos,
// que solo salen solos si `descuentosAutomaticos` lo permite.
// ─────────────────────────────────────────────────────────────────────────────

import type { Recomendacion, AccionDecision } from './tipos.ts';

export type TipoAccion = AccionDecision['tipo'];

export interface AutonomiaConfig {
  activa: boolean;
  tiposPermitidos: TipoAccion[];
  maxDiario: number;
  /** Días mínimos entre dos mensajes del motor a una misma clienta (Autopilot). */
  diasEntreMensajes: number;
  /** Si un mensaje que regala un descuento puede salir sin su aprobación. */
  descuentosAutomaticos: boolean;
}

// 52ª pasada de auditoría, hallazgo H1: COBRAR_RECIBOS solo quedaba fuera de
// la allowlist porque el array de abajo no lo incluye — un `.push` o un
// `[...TIPOS_AUTONOMIA_PERMITIDOS, 'COBRAR_RECIBOS']` en un cambio futuro no
// habría dado ningún error, solo el comentario de arriba recordando no
// hacerlo. `Exclude<TipoAccion, 'COBRAR_RECIBOS'>` convierte esa promesa en
// un tipo: intentar meter 'COBRAR_RECIBOS' en el array de abajo es ahora un
// error de compilación, no una regla que haya que acordarse de leer.
type TipoAccionAutonomizable = Exclude<TipoAccion, 'COBRAR_RECIBOS'>;

// Tipos de acción que PUEDEN ejecutarse de forma autónoma. Deliberadamente NO
// incluye COBRAR_RECIBOS (cargo a tarjeta = acción financiera, siempre manual
// — y el tipo de arriba lo impide aunque alguien lo intente) ni
// MARCAR_GESTIONADO (sin efecto externo).
export const TIPOS_AUTONOMIA_PERMITIDOS: TipoAccionAutonomizable[] = ['ENVIAR_EMAIL', 'CONTACTO_MANUAL'];

// Único punto de LECTURA de la allowlist con un `tipo` completo (que sí
// puede ser 'COBRAR_RECIBOS'). El cast es seguro aquí porque solo comprueba
// pertenencia — no permite ESCRIBIR 'COBRAR_RECIBOS' en el array de arriba,
// que sigue siendo un error de tipos si alguien lo intenta.
function esTipoAutonomizable(tipo: TipoAccion): tipo is TipoAccionAutonomizable {
  return (TIPOS_AUTONOMIA_PERMITIDOS as readonly TipoAccion[]).includes(tipo);
}

export const MAX_DIARIO_TOPE = 50;
export const DIAS_ENTRE_MENSAJES_MIN = 1;
export const DIAS_ENTRE_MENSAJES_MAX = 30;

// Off por defecto; si el dueño lo enciende, arranca solo con emails, como mucho
// un mensaje por clienta cada 7 días y sin regalar descuentos sin preguntar.
export const AUTONOMIA_CONFIG_DEFAULT: AutonomiaConfig = {
  activa: false,
  tiposPermitidos: ['ENVIAR_EMAIL'],
  maxDiario: 5,
  diasEntreMensajes: 7,
  descuentosAutomaticos: false,
};

// Normaliza una config entrante (guardia de servidor): descarta cualquier tipo
// fuera de la allowlist —nunca deja pasar COBRAR_RECIBOS aunque el body lo pida—,
// dedup, acota el tope diario y coacciona `activa` a booleano estricto.
export function sanitizarConfig(input: Partial<AutonomiaConfig> | null | undefined): AutonomiaConfig {
  const tiposIn = Array.isArray(input?.tiposPermitidos) ? input!.tiposPermitidos : AUTONOMIA_CONFIG_DEFAULT.tiposPermitidos;
  const permitidos = tiposIn.filter((t): t is TipoAccion => esTipoAutonomizable(t as TipoAccion));
  const maxIn = typeof input?.maxDiario === 'number' && Number.isFinite(input.maxDiario)
    ? Math.round(input.maxDiario) : AUTONOMIA_CONFIG_DEFAULT.maxDiario;
  const diasIn = typeof input?.diasEntreMensajes === 'number' && Number.isFinite(input.diasEntreMensajes)
    ? Math.round(input.diasEntreMensajes) : AUTONOMIA_CONFIG_DEFAULT.diasEntreMensajes;
  return {
    activa: input?.activa === true,
    tiposPermitidos: [...new Set(permitidos)],
    maxDiario: Math.max(0, Math.min(MAX_DIARIO_TOPE, maxIn)),
    diasEntreMensajes: Math.max(DIAS_ENTRE_MENSAJES_MIN, Math.min(DIAS_ENTRE_MENSAJES_MAX, diasIn)),
    // Booleano estricto, como `activa`: solo `true` deja salir descuentos solos.
    descuentosAutomaticos: input?.descuentosAutomaticos === true,
  };
}

/** ¿El mensaje de esta recomendación regala un descuento? (hoy, la reactivación con su %). */
export function llevaDescuento(r: Pick<Recomendacion, 'datosUsados' | 'accion'>): boolean {
  const pct = r.datosUsados?.descuentoPct ?? (r.accion.tipo === 'ENVIAR_EMAIL' ? r.accion.descuentoPct : undefined);
  return typeof pct === 'number' && pct > 0;
}

// ¿Una recomendación PENDIENTE puede ejecutarse sola?
export function elegibleParaAutonomia(r: Recomendacion, config: AutonomiaConfig): boolean {
  if (!config.activa) return false;
  if (r.estado !== 'PENDIENTE') return false;
  if (r.confianza.nivel !== 'ALTA') return false;
  if (r.nivelAutonomia < 2) return false;
  // Doble guardia: el tipo debe estar en la allowlist global Y en la del estudio.
  if (!esTipoAutonomizable(r.accion.tipo)) return false;
  if (!config.tiposPermitidos.includes(r.accion.tipo)) return false;
  if (llevaDescuento(r) && !config.descuentosAutomaticos) return false;
  return true;
}

// Selecciona las recomendaciones que se ejecutan solas, respetando el cupo diario
// ya consumido. Prioriza por score descendente (las de más impacto primero).
export function seleccionarAutonomas(
  recomendaciones: Recomendacion[],
  config: AutonomiaConfig,
  yaHechasHoy: number,
): Recomendacion[] {
  if (!config.activa) return [];
  const cupo = Math.max(0, config.maxDiario - Math.max(0, yaHechasHoy));
  if (cupo === 0) return [];
  // Una por clienta y tanda: la segunda la frenaría igualmente el límite de
  // días en `aprobar_recomendacion_autonoma`, pero gastaría un intento.
  const clientas = new Set<string>();
  return recomendaciones
    .filter(r => elegibleParaAutonomia(r, config))
    .sort((a, b) => b.score - a.score)
    .filter(r => {
      if (!r.socioId) return true;
      if (clientas.has(r.socioId)) return false;
      clientas.add(r.socioId);
      return true;
    })
    .slice(0, cupo);
}
