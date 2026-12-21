// ─────────────────────────────────────────────────────────────────────────────
// Rendimiento · Llenar clases flojas — a quién se puede invitar a una clase que
// va floja y, de las demás, por qué no. Lógica pura (llenar-clases.test.ts): lo
// que viene de la base de datos (si puede reservar AHORA, su ficha, su permiso
// para ofertas, cuándo le escribimos por última vez) llega ya leído en
// `ContextoClienta`, y la afinidad, de `evaluarAfinidad` (lib/decision/senales.ts).
//
// Invitar a una clase es un mensaje COMERCIAL (regla del 13-oct): solo a quien
// aceptó recibir novedades, con su correo sano, y como mucho un mensaje del
// motor cada `diasEntreMensajes` días — cuenta todo lo que se le escribió, lo
// mandara Autopilot o lo aprobara la propietaria.
// ─────────────────────────────────────────────────────────────────────────────

import type { EvaluacionAfinidad } from '../decision/senales.ts';

/** Por qué no se invita a una clienta que encaja con la clase. */
export type MotivoNoInvitable =
  | 'ya-reservada'
  | 'sin-plan'
  | 'en-pausa'
  | 'impago'
  | 'clase-llena'
  | 'no-puede-reservar'
  | 'no-contactar'
  | 'sin-email'
  | 'correo-roto'
  | 'sin-consentimiento'
  | 'contactada-hace-poco';

/** Lo que solo se sabe al invitar: la clase, el tope y las invitaciones que ya hay. */
export type MotivoNoEnviada = MotivoNoInvitable | 'clase-no-disponible' | 'ya-invitada' | 'tope';

/** El texto que ve la propietaria junto a cada clienta que no se invita. */
export const TEXTO_MOTIVO: Readonly<Record<MotivoNoEnviada, string>> = {
  'ya-reservada': 'Ya tiene plaza en esta clase',
  'sin-plan': 'Su plan no cubre esta clase',
  'en-pausa': 'Tiene la membresía en pausa',
  'impago': 'Tiene un pago pendiente y no puede reservar',
  'clase-llena': 'La clase ya está llena',
  'no-puede-reservar': 'Ahora mismo no podría reservarla',
  'no-contactar': 'Está marcada para no escribirle',
  'sin-email': 'No tiene email en su ficha',
  'correo-roto': 'Su email rebota',
  'sin-consentimiento': 'No ha aceptado recibir novedades',
  'contactada-hace-poco': 'Ya le escribimos hace poco',
  'clase-no-disponible': 'La clase ya no se puede reservar',
  'ya-invitada': 'Ya tiene una invitación para esta clase',
  'tope': 'Ya hay suficientes invitaciones para las plazas que quedan',
};

/** Como mucho 25 invitaciones por clase, aunque queden más plazas libres. */
export const TOPE_INVITACIONES_POR_CLASE = 25;

/**
 * Cuántas invitaciones tiene sentido mandar para una clase: el doble de las
 * plazas libres (no todas reservan), sin pasar del tope. Sin plazas, ninguna.
 */
export function topeInvitaciones(plazasLibres: number): number {
  if (!Number.isFinite(plazasLibres) || plazasLibres <= 0) return 0;
  return Math.min(TOPE_INVITACIONES_POR_CLASE, Math.floor(plazasLibres) * 2);
}

/** Lo que se sabe AHORA de una clienta, leído en el servidor. */
export interface ContextoClienta {
  /** `codigo` de `evaluar_reserva` para esta clase; null = puede reservarla. */
  codigoReserva: string | null;
  email: string | null;
  consentimientoVigente: boolean;
  correoRoto: boolean;
  /** Se opuso al perfilado (art. 21 RGPD) o tiene un «no contactar» vigente en la memoria del motor. */
  noContactar: boolean;
  /** Días desde el último mensaje del motor a esta clienta; null = nunca. */
  ultimoMensajeHaceDias: number | null;
}

export interface CandidataInvitacion {
  socioId: string;
  nombre: string;
  /** Por qué encaja con la clase («suele venir los martes a esta hora…»). */
  motivo: string;
  noInvitable: MotivoNoEnviada | null;
}

/** El código de `evaluar_reserva` traducido a lo que entiende la propietaria. */
function motivoDeReserva(codigo: string): MotivoNoInvitable {
  switch (codigo) {
    case 'ya-reservada': return 'ya-reservada';
    case 'sin-plan': return 'sin-plan';
    case 'en-pausa': return 'en-pausa';
    case 'impago': return 'impago';
    case 'aforo-lleno': return 'clase-llena';
    default: return 'no-puede-reservar';
  }
}

/**
 * Por qué no se invita a una clienta, o null si se puede. Primero lo que impide
 * reservar (no tiene sentido invitar a quien no podría), después por dónde
 * llegarle y si puede recibir una oferta, y por último la frecuencia.
 * Sin contexto (no se pudo leer su ficha), no se invita: un fallo no es un «sí».
 */
export function motivoNoInvitable(
  e: Pick<EvaluacionAfinidad, 'excluida'>,
  ctx: ContextoClienta | undefined,
  diasEntreMensajes: number,
): MotivoNoInvitable | null {
  if (e.excluida) return e.excluida;
  if (!ctx) return 'no-puede-reservar';
  if (ctx.noContactar) return 'no-contactar';
  if (ctx.codigoReserva !== null) return motivoDeReserva(ctx.codigoReserva);
  if (!ctx.email) return 'sin-email';
  if (ctx.correoRoto) return 'correo-roto';
  if (!ctx.consentimientoVigente) return 'sin-consentimiento';
  if (ctx.ultimoMensajeHaceDias !== null && ctx.ultimoMensajeHaceDias < diasEntreMensajes) return 'contactada-hace-poco';
  return null;
}

export interface ListaInvitacion {
  /** Las que se invitarían, por afinidad, hasta el tope de la clase. */
  invitables: CandidataInvitacion[];
  /** Encajan y se podrían invitar, pero pasan del tope de esta clase. */
  fueraDelTope: CandidataInvitacion[];
  /** Encajan pero no se invitan, cada una con su motivo. */
  noInvitables: CandidataInvitacion[];
  tope: number;
}

/** Reparte las clientas que encajan con la clase en invitables, fuera del tope y no invitables. */
export function listaInvitacion(
  evaluaciones: readonly EvaluacionAfinidad[],
  contexto: ReadonlyMap<string, ContextoClienta>,
  opciones: { plazasLibres: number; diasEntreMensajes: number; yaInvitadas?: ReadonlyMap<string, InvitacionExistente> },
): ListaInvitacion {
  const yaInvitadas = opciones.yaInvitadas ?? new Map<string, InvitacionExistente>();
  // Las que salieron o pueden salir cuentan: pulsar dos veces no manda el doble.
  const gastadas = [...yaInvitadas.values()].filter(i => i.cuenta).length;
  const tope = Math.max(0, topeInvitaciones(opciones.plazasLibres) - gastadas);
  const ordenadas = [...evaluaciones].sort((a, b) => b.afinidad - a.afinidad);
  const posibles: CandidataInvitacion[] = [];
  const noInvitables: CandidataInvitacion[] = [];
  for (const e of ordenadas) {
    const noInvitable = yaInvitadas.has(e.socioId)
      ? 'ya-invitada'
      : motivoNoInvitable(e, contexto.get(e.socioId), opciones.diasEntreMensajes);
    const c: CandidataInvitacion = { socioId: e.socioId, nombre: e.nombre, motivo: e.motivo, noInvitable };
    (noInvitable === null ? posibles : noInvitables).push(c);
  }
  return { invitables: posibles.slice(0, tope), fueraDelTope: posibles.slice(tope), noInvitables, tope };
}

// ── Al invitar ───────────────────────────────────────────────────────────────
// La lista se calcula al abrir la pantalla; entre eso y el correo la clase puede
// llenarse, la clienta reservar o retirar su permiso. Por eso se comprueba dos
// veces más: al pulsar «Invitar» (`invitarAClase`) y JUSTO antes de mandar cada
// correo (`decidirEnvio`, desde el ejecutor). Y que no se duplique lo garantiza la
// base de datos: una invitación por clase y clienta, en el estado que sea
// (`crear_invitacion_clase`, `recomendaciones_invitacion_unica`).

/** Lo que se vuelve a leer justo antes de mandar un correo. */
export interface EstadoAlEnviar {
  /** Plazas que se pueden reservar ahora; null = la clase ya no se puede reservar (cancelada, empezada, cerrada). */
  plazasLibres: number | null;
  contexto: ContextoClienta | undefined;
}

/** ¿Sale el correo ahora? La clase va primero: sin sitio no se le escribe a nadie. */
export function decidirEnvio(e: EstadoAlEnviar, diasEntreMensajes: number): MotivoNoEnviada | null {
  if (e.plazasLibres === null) return 'clase-no-disponible';
  if (!Number.isFinite(e.plazasLibres) || e.plazasLibres <= 0) return 'clase-llena';
  return motivoNoInvitable({ excluida: null }, e.contexto, diasEntreMensajes);
}

/** Lo que contesta `crear_invitacion_clase` (migr 20261222101500). */
export type CodigoCrearInvitacion = 'CREADA' | 'YA_INVITADA' | 'TOPE' | 'FRECUENCIA' | 'CLASE_NO_DISPONIBLE' | 'CLIENTA_NO_ENCONTRADA';

const MOTIVO_DE_CODIGO: Readonly<Record<Exclude<CodigoCrearInvitacion, 'CREADA'>, MotivoNoEnviada>> = {
  YA_INVITADA: 'ya-invitada',
  TOPE: 'tope',
  FRECUENCIA: 'contactada-hace-poco',
  CLASE_NO_DISPONIBLE: 'clase-no-disponible',
  CLIENTA_NO_ENCONTRADA: 'no-puede-reservar',
};

export interface InvitacionExistente {
  id: string;
  /** APROBADA: creada y aún sin cerrar. Puede que su aviso al ejecutor no llegara a salir. */
  sinCerrar: boolean;
  /** Salió o puede salir: gasta tope. Una que no llegó a mandarse, no. */
  cuenta: boolean;
}

/** Lecturas y escritura que hacen falta para invitar (llenar-clases-servidor.ts). Todas LANZAN si fallan. */
export interface PuertoInvitar {
  plazasLibres(): Promise<number | null>;
  /** Las invitaciones que ya tiene esta clase, por clienta. */
  invitaciones(): Promise<Map<string, InvitacionExistente>>;
  contexto(socioIds: string[]): Promise<Map<string, ContextoClienta>>;
  /** Una sola operación en la base de datos: tope, frecuencia y «una por clase y clienta» bajo sus locks. */
  crear(socioId: string, tope: number): Promise<{ codigo: CodigoCrearInvitacion; id: string }>;
}

export interface ResultadoInvitar {
  /** Las que hay que pasar al ejecutor: las recién creadas y las que se quedaron sin cerrar. */
  enCola: { socioId: string; recomendacionId: string }[];
  noEnviadas: { socioId: string; motivo: MotivoNoEnviada }[];
  /** Falló a mitad: lo que hay en `enCola` ya está creado y hay que mandarlo igual; el resto no se llegó a crear. */
  error?: unknown;
}

/**
 * Crea las invitaciones de las clientas elegidas. No manda nada: eso lo hace el
 * ejecutor, que vuelve a comprobarlo todo. Falla CERRADO: si una lectura lanza,
 * no se crea ninguna. Si lo que falla es crear la quinta, las cuatro anteriores
 * vuelven en `enCola` junto con el `error`: ya existen, y sin aviso se quedarían ahí.
 *
 * Una invitación ya creada pero sin cerrar vuelve a la cola con SU id: si el
 * aviso al ejecutor falló, volver a pulsar lo repite sin crear otra; y si el
 * primero sí llegó, el ejecutor encuentra la recomendación ya cerrada y no hace nada.
 */
export async function invitarAClase(
  p: PuertoInvitar,
  opciones: { socioIds: readonly string[]; diasEntreMensajes: number },
): Promise<ResultadoInvitar> {
  const ids = [...new Set(opciones.socioIds)];
  const [plazasLibres, existentes, contexto] = await Promise.all([p.plazasLibres(), p.invitaciones(), p.contexto(ids)]);
  const tope = topeInvitaciones(plazasLibres ?? 0);
  const r: ResultadoInvitar = { enCola: [], noEnviadas: [] };
  for (const socioId of ids) {
    const existente = existentes.get(socioId);
    if (existente?.sinCerrar) { r.enCola.push({ socioId, recomendacionId: existente.id }); continue; }
    const motivo = existente ? 'ya-invitada' : decidirEnvio({ plazasLibres, contexto: contexto.get(socioId) }, opciones.diasEntreMensajes);
    if (motivo) { r.noEnviadas.push({ socioId, motivo }); continue; }
    let creada: Awaited<ReturnType<PuertoInvitar['crear']>>;
    try { creada = await p.crear(socioId, tope); } catch (error) { return { ...r, error }; }
    const { codigo, id } = creada;
    if (codigo === 'CREADA') r.enCola.push({ socioId, recomendacionId: id });
    else r.noEnviadas.push({ socioId, motivo: MOTIVO_DE_CODIGO[codigo] });
  }
  return r;
}
