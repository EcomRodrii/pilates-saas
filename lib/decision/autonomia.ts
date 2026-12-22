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
//
// Rendimiento (21-dic-2026): qué puede hacer solo se decide por CATEGORÍA de lo
// que se le escribe a una clienta (`modos`), con tres modos — NO / APROBACION /
// AUTO —. `tiposPermitidos` queda como los canales (email, WhatsApp) y
// `descuentosAutomaticos` pasa a ser el reflejo de `modos.OFERTAS === 'AUTO'`.
// Los cobros y avisos de deuda no son configurables: siempre NO.
// ─────────────────────────────────────────────────────────────────────────────

import type { Recomendacion, AccionDecision, TipoRecomendacion } from './tipos.ts';

export type TipoAccion = AccionDecision['tipo'];

/** De qué va lo que Autopilot le escribiría a una clienta. */
export type CategoriaAutopilot = 'SEGUIMIENTOS' | 'INVITAR_CLASES' | 'RIESGO' | 'OFERTAS' | 'COBROS';
/** Las que decide la propietaria. COBROS no está: es «nunca», y no hay forma de escribir otra cosa. */
export type CategoriaConfigurable = Exclude<CategoriaAutopilot, 'COBROS'>;
export type ModoCategoria = 'NO' | 'APROBACION' | 'AUTO';
export type ModosAutopilot = Record<CategoriaConfigurable, ModoCategoria>;

export const CATEGORIAS_CONFIGURABLES: readonly CategoriaConfigurable[] = ['SEGUIMIENTOS', 'INVITAR_CLASES', 'RIESGO', 'OFERTAS'];
const MODOS: readonly ModoCategoria[] = ['NO', 'APROBACION', 'AUTO'];

/**
 * La categoría de cada tipo de recomendación. Un `Record` sobre TODOS los tipos a
 * propósito: un tipo nuevo no compila hasta que alguien decide si Autopilot puede
 * tocarlo. `null` = no le escribe a nadie (un aviso interno para la propietaria):
 * Autopilot no tiene nada que hacer con él.
 */
export const CATEGORIA_DE_TIPO: Readonly<Record<TipoRecomendacion, CategoriaAutopilot | null>> = {
  // Seguimientos y recordatorios: el siguiente paso de algo que ya está en marcha.
  CONTACTAR_LEAD: 'SEGUIMIENTOS',
  CONVERTIR_PRUEBA: 'SEGUIMIENTOS',
  PROPONER_RENOVACION_BONO: 'SEGUIMIENTOS',
  PROPONER_SUSCRIPCION_MENSUAL: 'SEGUIMIENTOS',
  IMPULSAR_ONBOARDING: 'SEGUIMIENTOS',
  // Clientas que vienen menos o han dejado de venir.
  RECUPERAR_SOCIA: 'RIESGO',
  ENVIAR_REACTIVACION: 'RIESGO',
  CONGELAR_MEMBRESIA: 'RIESGO',
  RIESGO_RESERVA_FALLIDA: 'RIESGO',
  // La invitación a una clase que va floja.
  INVITAR_A_CLASE: 'INVITAR_CLASES',
  // Dinero que se le reclama: nunca solo.
  COBRAR_PENDIENTE: 'COBROS',
  RECUPERAR_PAGOS: 'COBROS',
  // Avisos para la propietaria, sin mensaje a una clienta.
  ABRIR_SESION: null,
  REVISAR_PRECIO: null,
  MOVER_HORARIO: null,
  FUSIONAR_SESIONES: null,
  PREPARAR_CAMPANA: null,
  LLENAR_PLAZAS: null,
  CUBRIR_CLASE_EN_RIESGO: null,
  REVISAR_CARGA_EQUIPO: null,
  REVISAR_ABANDONO_CHECKOUT: null,
};

export interface AutonomiaConfig {
  activa: boolean;
  /** Los canales por los que puede escribir solo: email (ENVIAR_EMAIL) y WhatsApp (CONTACTO_MANUAL). */
  tiposPermitidos: TipoAccion[];
  maxDiario: number;
  /** Días mínimos entre dos mensajes del motor a una misma clienta (Autopilot). */
  diasEntreMensajes: number;
  /** Reflejo de `modos.OFERTAS === 'AUTO'`, que es quien manda (se guarda para versiones anteriores). */
  descuentosAutomaticos: boolean;
  /** Qué puede hacer solo, por categoría. */
  modos: ModosAutopilot;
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
export const MODOS_DEFAULT: ModosAutopilot = {
  SEGUIMIENTOS: 'APROBACION', INVITAR_CLASES: 'APROBACION', RIESGO: 'APROBACION', OFERTAS: 'APROBACION',
};

export const AUTONOMIA_CONFIG_DEFAULT: AutonomiaConfig = {
  activa: false,
  tiposPermitidos: ['ENVIAR_EMAIL'],
  maxDiario: 5,
  diasEntreMensajes: 7,
  descuentosAutomaticos: false,
  modos: MODOS_DEFAULT,
};

function esModo(v: unknown): v is ModoCategoria {
  return typeof v === 'string' && (MODOS as readonly string[]).includes(v);
}

/**
 * Los modos de una config entrante: lo que no venga o no sea válido, a su valor
 * por defecto («Con mi aprobación»). El interruptor heredado de descuentos NUNCA
 * pone nada en automático: solo puede restringir (ver `fusionarConfig`).
 */
function sanitizarModos(input: unknown): ModosAutopilot {
  const m = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  return Object.fromEntries(
    CATEGORIAS_CONFIGURABLES.map(c => [c, esModo(m[c]) ? m[c] : MODOS_DEFAULT[c]]),
  ) as ModosAutopilot;
}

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
  const modos = sanitizarModos(input?.modos);
  return {
    activa: input?.activa === true,
    tiposPermitidos: [...new Set(permitidos)],
    maxDiario: Math.max(0, Math.min(MAX_DIARIO_TOPE, maxIn)),
    diasEntreMensajes: Math.max(DIAS_ENTRE_MENSAJES_MIN, Math.min(DIAS_ENTRE_MENSAJES_MAX, diasIn)),
    // Siempre el reflejo de los modos: nunca pueden decir dos cosas distintas.
    descuentosAutomaticos: modos.OFERTAS === 'AUTO',
    modos,
  };
}

/**
 * Quién puede leer o cambiar Autopilot: solo la propietaria, y solo con un plan
 * que incluya Rendimiento (feature `decisiones`). Lo aplica la ruta
 * /api/decisiones/autonomia; la RLS de `decision_autonomia_config` lo repite
 * (solo PROPIETARIO de su estudio).
 */
export function accesoAutopilot(rol: string | null | undefined, planIncluyeDecisiones: boolean): 'ok' | 'rol' | 'plan' {
  if (rol !== 'PROPIETARIO') return 'rol';
  if (!planIncluyeDecisiones) return 'plan';
  return 'ok';
}

/**
 * La config que resulta de aplicar un cambio (el cuerpo de un PUT) sobre la
 * guardada. Un campo que no venga se queda como estaba, y los modos se fusionan
 * uno a uno: quien cambia solo «Invitar a clases flojas» no toca los otros tres.
 *
 * El interruptor heredado `descuentosAutomaticos` (lo manda una pestaña abierta
 * con la versión anterior, que no conoce los modos) SOLO puede restringir: un
 * `false` baja ofertas de «Automático» a «Con mi aprobación»; un `true` no sube
 * nada. Esa pestaña pudo cargarse antes de que otra pusiera ofertas en «No
 * permitido», y su valor viejo no puede volver a abrirlo. Lo sanea dbSetAutonomiaConfig.
 */
export function fusionarConfig(actual: AutonomiaConfig, cambio: Partial<AutonomiaConfig>): AutonomiaConfig {
  const modosCambio = cambio.modos && typeof cambio.modos === 'object' && !Array.isArray(cambio.modos) ? cambio.modos : {};
  const ofertasLegado: Partial<ModosAutopilot> = cambio.descuentosAutomaticos === false
    && !('OFERTAS' in modosCambio) && actual.modos.OFERTAS === 'AUTO'
    ? { OFERTAS: 'APROBACION' } : {};
  // El interruptor heredado no se copia tal cual: lo deriva sanitizarConfig de los modos.
  const resto: Partial<AutonomiaConfig> = { ...cambio };
  delete resto.descuentosAutomaticos;
  return { ...actual, ...resto, modos: { ...actual.modos, ...ofertasLegado, ...modosCambio } };
}

/**
 * Lo que una pantalla tiene que mandar al guardar: solo lo que ELLA ha cambiado
 * (y de los modos, solo los que ha tocado). Mandar la config entera hacía que una
 * pestaña desfasada devolviera a su valor viejo lo que otra acababa de cambiar —
 * p. ej. ofertas de «No permitido» otra vez a «Automático» al guardar el tope diario.
 */
export function cambiosDeConfig(prev: AutonomiaConfig, next: AutonomiaConfig): Partial<AutonomiaConfig> {
  const cambio: Partial<AutonomiaConfig> = {};
  if (next.activa !== prev.activa) cambio.activa = next.activa;
  if (JSON.stringify([...next.tiposPermitidos].sort()) !== JSON.stringify([...prev.tiposPermitidos].sort())) cambio.tiposPermitidos = next.tiposPermitidos;
  if (next.maxDiario !== prev.maxDiario) cambio.maxDiario = next.maxDiario;
  if (next.diasEntreMensajes !== prev.diasEntreMensajes) cambio.diasEntreMensajes = next.diasEntreMensajes;
  const modos = Object.fromEntries(
    CATEGORIAS_CONFIGURABLES.filter(c => next.modos?.[c] !== prev.modos?.[c]).map(c => [c, next.modos[c]]),
  ) as Partial<ModosAutopilot>;
  if (Object.keys(modos).length > 0) cambio.modos = modos as ModosAutopilot;
  return cambio;
}

// ── Fila de `decision_autonomia_config` ↔ config ─────────────────────────────
// El código puede desplegarse ANTES que la migración 20261221180000: entonces la
// fila no trae `modo_*` y escribirlas falla. Leer sin ellas da los modos que
// equivalen a lo que ya hacía el piloto (lo mismo que rellena la migración), y
// guardar reintenta sin ellas: el estudio no pierde ni gana nada mientras tanto.

export interface FilaAutonomia {
  activa: boolean; tipos_permitidos: string[]; max_diario: number;
  dias_entre_mensajes?: number | null; descuentos_automaticos?: boolean | null;
  modo_seguimientos?: string | null; modo_invitar_clases?: string | null; modo_riesgo?: string | null; modo_ofertas?: string | null;
}

/** ¿La fila viene de una base de datos sin la migración de los modos? */
export function filaSinModos(row: object): boolean {
  return !('modo_riesgo' in row);
}

export function filaAConfig(row: FilaAutonomia): AutonomiaConfig {
  const base = {
    activa: row.activa,
    tiposPermitidos: row.tipos_permitidos as TipoAccion[],
    maxDiario: row.max_diario,
    diasEntreMensajes: row.dias_entre_mensajes ?? undefined,
  };
  if (filaSinModos(row)) {
    // Lo mismo que el relleno de la migración: reactivaciones solas si el piloto
    // ya las enviaba (encendido con email), descuentos solos si ya salían.
    return sanitizarConfig({
      ...base,
      modos: {
        ...MODOS_DEFAULT,
        RIESGO: row.activa === true && row.tipos_permitidos?.includes('ENVIAR_EMAIL') ? 'AUTO' : 'APROBACION',
        OFERTAS: row.descuentos_automaticos === true ? 'AUTO' : 'APROBACION',
      },
    });
  }
  return sanitizarConfig({
    ...base,
    modos: {
      SEGUIMIENTOS: row.modo_seguimientos, INVITAR_CLASES: row.modo_invitar_clases,
      RIESGO: row.modo_riesgo, OFERTAS: row.modo_ofertas,
    } as unknown as ModosAutopilot,
  });
}

export function configAFila(c: AutonomiaConfig, conModos: boolean): FilaAutonomia {
  const fila: FilaAutonomia = {
    activa: c.activa, tipos_permitidos: c.tiposPermitidos, max_diario: c.maxDiario,
    dias_entre_mensajes: c.diasEntreMensajes, descuentos_automaticos: c.descuentosAutomaticos,
  };
  if (conModos) {
    Object.assign(fila, {
      modo_seguimientos: c.modos.SEGUIMIENTOS, modo_invitar_clases: c.modos.INVITAR_CLASES,
      modo_riesgo: c.modos.RIESGO, modo_ofertas: c.modos.OFERTAS,
    });
  }
  return fila;
}

/** Error de PostgREST/Postgres por una columna `modo_*` que aún no existe. */
export function esFaltaColumnaModo(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (error.code === 'PGRST204' || error.code === '42703') && /modo_/.test(error.message ?? '');
}

/**
 * Guarda la config y devuelve la que quedó de verdad, o null. Sin la migración,
 * reintenta sin los modos y relee: si lo que quedó no es lo que se pidió (se
 * pidió cambiar un modo que aún no se puede guardar), null — la API responde
 * error y la pantalla vuelve a lo de antes, en vez de decir que se guardó.
 */
export async function guardarConfigTolerante(
  io: {
    escribir(fila: FilaAutonomia): Promise<{ error: { code?: string; message?: string } | null }>;
    leer(): Promise<AutonomiaConfig | null>;
  },
  config: AutonomiaConfig,
): Promise<AutonomiaConfig | null> {
  const c = sanitizarConfig(config);
  const conModos = await io.escribir(configAFila(c, true));
  if (!conModos.error) return c;
  if (!esFaltaColumnaModo(conModos.error)) return null;
  const sinModos = await io.escribir(configAFila(c, false));
  if (sinModos.error) return null;
  const quedo = await io.leer();
  if (!quedo) return null;
  return JSON.stringify(quedo.modos) === JSON.stringify(c.modos) ? quedo : null;
}

/** ¿El mensaje de esta recomendación regala un descuento? (hoy, la reactivación con su %). */
export function llevaDescuento(r: Pick<Recomendacion, 'datosUsados' | 'accion'>): boolean {
  const pct = r.datosUsados?.descuentoPct ?? (r.accion.tipo === 'ENVIAR_EMAIL' ? r.accion.descuentoPct : undefined);
  return typeof pct === 'number' && pct > 0;
}

/**
 * La categoría de una recomendación concreta: la de su tipo, salvo que regale
 * algo, que entonces es también una oferta (ver `modoDe`).
 */
export function categoriaDe(r: Pick<Recomendacion, 'tipo'>): CategoriaAutopilot | null {
  return CATEGORIA_DE_TIPO[r.tipo] ?? null;
}

const ORDEN: Record<ModoCategoria, number> = { NO: 0, APROBACION: 1, AUTO: 2 };
const masRestrictivo = (a: ModoCategoria, b: ModoCategoria): ModoCategoria => (ORDEN[a] <= ORDEN[b] ? a : b);

/**
 * Qué puede hacer Autopilot con esta recomendación. Cobros y avisos internos:
 * NO, siempre. Un mensaje que regala algo responde a su categoría Y a la de
 * ofertas, la más restrictiva de las dos: «no escribas a clientas en riesgo»
 * no se salta porque el mensaje lleve un descuento.
 */
export function modoDe(r: Pick<Recomendacion, 'tipo' | 'datosUsados' | 'accion'>, config: Pick<AutonomiaConfig, 'modos'>): ModoCategoria {
  const categoria = categoriaDe(r);
  if (categoria === null || categoria === 'COBROS') return 'NO';
  const base = config.modos[categoria];
  return llevaDescuento(r) ? masRestrictivo(base, config.modos.OFERTAS) : base;
}

/**
 * ¿Hay algo que pueda salir solo con esta config? Hoy el único mensaje con autonomía
 * suficiente es la vuelta con descuento (`ENVIAR_REACTIVACION`, siempre por email): pide a la vez
 * RIESGO y OFERTAS en automático. La pantalla lo dice así; `autonomia.test.ts` lo ata a las reglas.
 */
export function enviaAlgoSolo(c: Pick<AutonomiaConfig, 'modos' | 'tiposPermitidos' | 'maxDiario'>): boolean {
  return c.modos.RIESGO === 'AUTO' && c.modos.OFERTAS === 'AUTO' && c.tiposPermitidos.includes('ENVIAR_EMAIL') && c.maxDiario > 0;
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
  if (modoDe(r, config) !== 'AUTO') return false;
  return true;
}

/**
 * ¿Ya se le escribió por ESTA ausencia? El cooldown de una recomendación (30 días para
 * la oferta de vuelta) la deja volver a proponerse, y sola saldría cada mes mientras
 * siga sin venir. La propietaria puede insistir; Autopilot, no.
 * `ejecutadas`: dedupeKey → cuándo se ejecutó por última vez.
 */
export function yaEscritaEnEstaAusencia(r: Pick<Recomendacion, 'dedupeKey' | 'datosUsados'>, ejecutadas: ReadonlyMap<string, string>, now: Date): boolean {
  const dias = r.datosUsados.diasSinVenir;
  const ultima = ejecutadas.get(r.dedupeKey);
  if (typeof dias !== 'number' || !ultima) return false;
  return new Date(ultima).getTime() > now.getTime() - (dias + 1) * 86400000;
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
