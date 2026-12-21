// ─────────────────────────────────────────────────────────────────────────────
// `simular` del contrato motor ↔ panel (§4 de `docs/membresias/contrato-motor-panel.md`,
// acordado el 21-dic-2026) para cambio, baja y pausa. Aquí está la FORMA de la
// respuesta y cómo se rellena a partir de lo que ya deciden las funciones de
// ejecución; leer de la base lo hace `simular-servidor.ts`.
//
// Reglas:
//  · Nada se calcula aquí por segunda vez: cada cifra sale de la misma función que
//    usa la ejecución (`evaluarCambioConDiferencia`, `planificarCambioAlRenovar`,
//    `baja_preaviso_evaluar`, `puedeProgramarBaja`, `reservasDentroDeLaPausa`).
//  · Lo que solo decide la base al confirmar (si se puede pausar, la fecha del primer
//    cobro de mantenimiento, cuánto se alarga la cuota al volver…) NO se adivina: va
//    en `no_predecible` con un código, y el campo queda vacío.
//  · `null` en un campo de dinero o de fecha quiere decir «no hay»; «no se sabe» es
//    SOLO lo que figura en `no_predecible`.
//  · Códigos estables con sus datos; el texto lo pone el panel (§1). Los motivos que
//    vienen de las reglas de ejecución traen también su `mensaje`, que hoy viven ahí.
//
// Puro: se prueba con `node --test`.
// ─────────────────────────────────────────────────────────────────────────────

import type { DiferenciaCambioPlan } from '../billing/prorrateo.ts';

export const VERSION_CONTRATO_SIMULAR = 1;

export type AccionSimulada = 'cambio' | 'baja' | 'pausa';

export interface Cargo {
  fecha: string | null;
  /** `null` = no se informa (ver `no_predecible`) o lo decide Stripe. */
  importe: number | null;
}

export interface Motivo {
  codigo: string;
  mensaje?: string;
  datos?: Record<string, unknown>;
}

export interface NoPredecible {
  /** El campo de esta respuesta que queda sin valor (o el efecto que no se puede anticipar). */
  campo: string;
  codigo: string;
}

export interface ReservaAfectada {
  id: string;
  /** Inicio de la clase (ISO). */
  inicio: string;
  motivo: string;
}

export interface Simulacion {
  version_contrato: typeof VERSION_CONTRATO_SIMULAR;
  accion: AccionSimulada;
  /** Variante simulada: `ahora` / `al_renovar` (cambio), `ahora` / `al_vencer` (baja), `crear` / `modificar` (pausa). */
  modo: string;
  /** `null` = lo decide la base al confirmar (ver `no_predecible`). */
  posible: boolean | null;
  importe_ahora: { total: number; desglose: { codigo: string; importe: number; datos?: Record<string, unknown> }[] } | null;
  ultimo_cargo: Cargo | null;
  proximo_cargo: Cargo | null;
  /** Último día con acceso (baja). */
  ultimo_acceso: string | null;
  /** Último día del periodo que se conserva o se hereda (`fecha_fin`). */
  ancla: string | null;
  /** Del contrato (`sesiones_restantes`), nunca sumado del libro. */
  saldo: { antes: number | null; despues: number | null } | null;
  reservas: { compatibles: { id: string; inicio: string }[]; incompatibles: ReservaAfectada[] } | null;
  motivos: Motivo[];
  no_predecible: NoPredecible[];
  /** Lo que hay que mandar al confirmar; si el servidor ya calcula otra cosa, contesta 409. */
  confirmar: Record<string, unknown>;
}

const base = (accion: AccionSimulada, modo: string): Simulacion => ({
  version_contrato: VERSION_CONTRATO_SIMULAR, accion, modo, posible: null, importe_ahora: null,
  ultimo_cargo: null, proximo_cargo: null, ultimo_acceso: null, ancla: null, saldo: null, reservas: null,
  motivos: [], no_predecible: [], confirmar: {},
});

/** El día siguiente a una fecha ISO (`YYYY-MM-DD`), sin pasar por la zona horaria. */
export function diaSiguienteISO(fecha: string): string {
  const d = new Date(`${fecha.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

type Rechazo = { ok: false; codigo: string; error: string };

/** Una regla de ejecución dijo que no: se devuelve su código (y su mensaje) sin efectos. */
function rechazada(accion: AccionSimulada, modo: string, r: Rechazo, datos?: Record<string, unknown>): Simulacion {
  return { ...base(accion, modo), posible: false, motivos: [{ codigo: r.codigo, mensaje: r.error, ...(datos ? { datos } : {}) }] };
}

// ── Cambio ───────────────────────────────────────────────────────────────────

/**
 * Lo que la ejecución no comprueba en un cambio y, por tanto, la simulación tampoco promete:
 * si sus reservas ya hechas encajan en el plan nuevo y cómo queda el cupo del periodo.
 */
const NO_PREDECIBLE_CAMBIO: NoPredecible[] = [
  { campo: 'reservas', codigo: 'RESERVAS_NO_SE_REVISAN_AL_CAMBIAR' },
  { campo: 'saldo', codigo: 'CUPO_DEL_PERIODO_NO_SE_SIMULA' },
  // El cupo de altas de la tarifa y la capacidad del estudio solo los comprueba la RPC, con bloqueo, al confirmar.
  { campo: 'posible', codigo: 'CUPO_Y_CAPACIDAD_SE_COMPRUEBAN_AL_CONFIRMAR' },
];

/**
 * ¿Cómo renueva el estudio? `false`: el recibo de siempre (precio de la tarifa, el día siguiente al fin).
 * `true`: «cobrar el día 1» proporcional, que en la renovación puede cobrar solo una parte o alargar sin cobro
 * (`decidirRenovacion`, lib/billing/alineacion-dia1.ts). `null`: no se ha podido leer.
 */
export type RenovacionAlineada = boolean | null;

/**
 * El próximo cobro de una cuota manual que renueva tras `fin` con la tarifa `precio`: solo se da si el estudio
 * renueva por el recibo de siempre; con el día 1 proporcional (o sin poder leerlo) es `no_predecible`.
 */
function proximaRenovacion(fin: string | null, precio: number | null, alineada: RenovacionAlineada): { cargo: Cargo | null; noPredecible: NoPredecible[] } {
  if (!fin || precio === null) return { cargo: null, noPredecible: [] };
  if (alineada !== false) {
    return { cargo: null, noPredecible: [{ campo: 'proximo_cargo', codigo: alineada ? 'RENOVACION_ALINEADA_AL_DIA_1' : 'MODO_DE_RENOVACION_ILEGIBLE' }] };
  }
  return { cargo: { fecha: diaSiguienteISO(fin), importe: precio }, noPredecible: [] };
}

export function simulacionCambioConDiferencia(e: {
  /** `null` solo con el ajuste apagado: la ejecución ni siquiera llega a decidir. */
  decision: { ok: true; diferencia: DiferenciaCambioPlan; importe: number } | Rechazo | null;
  ajusteActivo: boolean;
  fechaFin: string | null;
  precioNuevo: number | null;
  /** La cuota tiene la baja programada: la nueva la hereda y no hay más cobros. */
  sinMasCobros?: boolean;
  /** Baja con preaviso ya programada (la nueva la hereda); con `sinMasCobros` falso, aún renueva una vez más. */
  bajaEfectivaEn?: string | null;
  /** Sin dar (tests, llamadas antiguas): el recibo de siempre. `null` NO es eso: es «no se ha podido leer». */
  renovacionAlineada?: RenovacionAlineada;
}): Simulacion {
  if (!e.ajusteActivo) {
    return rechazada('cambio', 'ahora', {
      ok: false, codigo: 'AJUSTE_APAGADO', error: 'El cobro proporcional no está activado en este estudio (Configuración › Cobros).',
    });
  }
  if (!e.decision) throw new Error('simulacionCambioConDiferencia: falta la decisión con el ajuste activo');
  if (!e.decision.ok) return rechazada('cambio', 'ahora', e.decision);
  const fin = e.fechaFin?.slice(0, 10) ?? null;
  const d = e.decision;
  // Hereda la fecha de renovación (y la baja programada, si la hay): el siguiente cobro es el plan nuevo entero.
  const renovacion = e.sinMasCobros ? { cargo: null, noPredecible: [] } : proximaRenovacion(fin, e.precioNuevo, e.renovacionAlineada === undefined ? false : e.renovacionAlineada);
  return {
    ...base('cambio', 'ahora'),
    posible: true,
    importe_ahora: { total: d.importe, desglose: [{ codigo: 'DIFERENCIA_PROPORCIONAL', importe: d.importe, datos: { texto: d.diferencia.texto } }] },
    proximo_cargo: renovacion.cargo,
    ancla: fin,
    motivos: [
      { codigo: 'RECIBO_QUEDA_PENDIENTE', datos: { importe: d.importe } },
      ...(e.sinMasCobros || e.bajaEfectivaEn
        ? [{ codigo: 'BAJA_PROGRAMADA_SE_MANTIENE', ...(e.bajaEfectivaEn ? { datos: { bajaEfectivaEn: e.bajaEfectivaEn } } : {}) }]
        : []),
    ],
    no_predecible: [...NO_PREDECIBLE_CAMBIO, ...renovacion.noPredecible],
    confirmar: { importeConfirmado: d.importe },
  };
}

export function simulacionCambioAlRenovar(e: {
  decision: { ok: true; fechaRenovacion: string } | Rechazo;
  precioNuevo: number | null;
  renovacionAlineada?: RenovacionAlineada;
}): Simulacion {
  if (!e.decision.ok) return rechazada('cambio', 'al_renovar', e.decision);
  const fin = e.decision.fechaRenovacion;
  const renovacion = proximaRenovacion(fin, e.precioNuevo, e.renovacionAlineada === undefined ? false : e.renovacionAlineada);
  return {
    ...base('cambio', 'al_renovar'),
    posible: true,
    importe_ahora: { total: 0, desglose: [] },
    proximo_cargo: renovacion.cargo,
    ancla: fin,
    no_predecible: [...NO_PREDECIBLE_CAMBIO, ...renovacion.noPredecible],
    // El precio del plan nuevo es lo que se cobrará al renovar: si cambia antes de confirmar, 409.
    confirmar: { fechaRenovacionEsperada: fin, precioNuevoEsperado: e.precioNuevo },
  };
}

// ── Baja ─────────────────────────────────────────────────────────────────────

/** Una fila de `baja_preaviso_evaluar` (la misma cuenta que hace `baja_preaviso_programar`). */
export interface FilaBajaPreaviso {
  aplica: boolean;
  preaviso_dias: number | null;
  siguiente_cobro: string | null;
  fecha_limite: string | null;
  en_plazo: boolean | null;
  fecha_efectiva: string | null;
  ultimo_cobro: string | null;
  cobro_pendiente: boolean;
  ya_programada: boolean;
}

export interface ReciboPendiente {
  id: string;
  importe: number;
  conReintento: boolean;
  pagoEnMarcha: boolean;
}

/** Lo que una baja no cambia hoy y que la ejecución tampoco revisa: sus reservas futuras y el saldo del bono. */
const NO_PREDECIBLE_BAJA: NoPredecible[] = [
  { campo: 'reservas', codigo: 'RESERVAS_NO_SE_REVISAN_AL_DAR_DE_BAJA' },
  { campo: 'saldo', codigo: 'SALDO_NO_SE_SIMULA_EN_LA_BAJA' },
];

function motivoRecibos(recibos: readonly ReciboPendiente[], politica: string | null): Motivo[] {
  return recibos.length === 0 ? [] : [{
    codigo: 'RECIBOS_PENDIENTES',
    datos: { politica, recibos: recibos.map(r => ({ id: r.id, importe: r.importe, conReintento: r.conReintento, pagoEnMarcha: r.pagoEnMarcha })) },
  }];
}

/**
 * Baja de una cuota con PREAVISO: todo sale de `baja_preaviso_evaluar`. Fuera de plazo se cobra una cuota
 * más, el día de la renovación y por el precio de la tarifa (el mismo que enseña «Próximo cobro»); si la
 * cobra Stripe, el importe lo decide Stripe y no se da.
 */
export function simulacionBajaConPreaviso(e: {
  fila: FilaBajaPreaviso;
  precio: number | null;
  cobraStripe: boolean;
  recibos: readonly ReciboPendiente[];
  politica: string | null;
  renovacionAlineada?: RenovacionAlineada;
}): Simulacion {
  const f = e.fila;
  const s = base('baja', 'al_vencer');
  const noPredecible = [...NO_PREDECIBLE_BAJA];
  const otraCuota = f.en_plazo === false && !!f.siguiente_cobro;
  const alineada = e.renovacionAlineada === undefined ? false : e.renovacionAlineada;
  // Esa cuota de más es una renovación: con el día 1 proporcional puede ser solo una parte (o ninguna).
  const importe = e.cobraStripe || alineada !== false ? null : e.precio;
  if (otraCuota && e.cobraStripe) noPredecible.push({ campo: 'proximo_cargo.importe', codigo: 'LO_DECIDE_STRIPE' });
  else if (otraCuota && importe === null) {
    noPredecible.push({ campo: 'proximo_cargo.importe', codigo: alineada ? 'RENOVACION_ALINEADA_AL_DIA_1' : 'MODO_DE_RENOVACION_ILEGIBLE' });
  }
  if (!otraCuota && f.ultimo_cobro) noPredecible.push({ campo: 'ultimo_cargo.importe', codigo: 'COBRO_DE_UN_PERIODO_EN_CURSO' });
  return {
    ...s,
    posible: true,
    importe_ahora: { total: 0, desglose: [] },
    ultimo_cargo: f.ultimo_cobro ? { fecha: f.ultimo_cobro, importe: otraCuota ? importe : null } : null,
    proximo_cargo: otraCuota ? { fecha: f.siguiente_cobro, importe } : null,
    ultimo_acceso: f.fecha_efectiva,
    ancla: f.fecha_efectiva,
    motivos: [
      { codigo: f.en_plazo ? 'BAJA_EN_PLAZO' : 'BAJA_FUERA_DE_PLAZO', datos: { preavisoDias: f.preaviso_dias, fechaLimite: f.fecha_limite } },
      ...(f.ya_programada ? [{ codigo: 'BAJA_YA_PROGRAMADA' }] : []),
      ...(f.cobro_pendiente ? [{ codigo: 'COBRO_EN_CURSO' }] : []),
      ...motivoRecibos(e.recibos, e.politica),
    ],
    no_predecible: noPredecible,
    confirmar: { fechaEfectivaEsperada: f.fecha_efectiva },
  };
}

/**
 * Baja SIN preaviso. `al_vencer`: sigue activa hasta `fecha_fin` y la renovación la cancela en vez de
 * cobrar (`puedeProgramarBaja` decide si se puede, igual que al programarla). `ahora`: deja de estar
 * activa hoy; sus recibos pendientes siguen la política del estudio, que aplica la base al cancelar.
 */
export function simulacionBajaSinPreaviso(e: {
  cuando: 'ahora' | 'al_vencer';
  estado: string;
  fechaFin: string | null;
  puedeProgramar: boolean;
  hoy: string;
  recibos: readonly ReciboPendiente[];
  politica: string | null;
}): Simulacion {
  if (e.estado === 'CANCELADA' || e.estado === 'EXPIRADA') {
    return rechazada('baja', e.cuando, { ok: false, codigo: 'YA_NO_ESTA_ACTIVA', error: 'Esta membresía ya no está activa.' });
  }
  if (e.cuando === 'al_vencer' && !e.puedeProgramar) {
    return rechazada('baja', e.cuando, {
      ok: false, codigo: 'NO_SE_PUEDE_PROGRAMAR', error: 'Solo se puede programar la baja de una cuota activa con fecha de renovación.',
    });
  }
  const fin = e.fechaFin?.slice(0, 10) ?? null;
  return {
    ...base('baja', e.cuando),
    posible: true,
    importe_ahora: { total: 0, desglose: [] },
    proximo_cargo: null,
    ultimo_acceso: e.cuando === 'ahora' ? e.hoy : fin,
    ancla: e.cuando === 'ahora' ? e.hoy : fin,
    motivos: motivoRecibos(e.recibos, e.politica),
    no_predecible: [{ campo: 'ultimo_cargo', codigo: 'SIN_DATO_DEL_ULTIMO_COBRO' }, ...NO_PREDECIBLE_BAJA],
    confirmar: {},
  };
}

// ── Pausa ────────────────────────────────────────────────────────────────────

/**
 * Pausa: las reglas (si se puede, la fecha del primer cobro de mantenimiento, cuánto se alarga la cuota
 * al volver) viven solo en `crear_pausa_membresia` / `modificar_pausa_membresia`, que escriben. No hay
 * una evaluación sin escritura, así que no se anticipan. Lo que SÍ sale del mismo código que la ejecución
 * son las reservas que se cancelan (`reservasDentroDeLaPausa`) y los recibos pendientes que tiene.
 */
export function simulacionPausa(e: {
  modo: 'crear' | 'modificar';
  dentro: readonly { id: string; inicio: string }[];
  fuera: readonly { id: string; inicio: string }[];
  conCuota: boolean;
  recibos: readonly ReciboPendiente[];
}): Simulacion {
  return {
    ...base('pausa', e.modo),
    posible: null,
    importe_ahora: { total: 0, desglose: [] },
    reservas: {
      compatibles: e.fuera.map(r => ({ id: r.id, inicio: r.inicio })),
      incompatibles: e.dentro.map(r => ({ id: r.id, inicio: r.inicio, motivo: 'DENTRO_DE_LA_PAUSA' })),
    },
    motivos: [
      ...(e.dentro.length > 0 ? [{ codigo: 'RESERVAS_SE_CANCELAN', datos: { cuantas: e.dentro.length, sinPenalizacion: true, devuelveSesion: true } }] : []),
      ...motivoRecibos(e.recibos, null),
    ],
    no_predecible: [
      { campo: 'posible', codigo: 'LA_PAUSA_LA_VALIDA_LA_BASE_AL_CONFIRMAR' },
      { campo: 'proximo_cargo', codigo: e.conCuota ? 'PRIMER_COBRO_DE_MANTENIMIENTO_LO_FIJA_LA_BASE' : 'RENOVACION_SE_DESPLAZA_AL_VOLVER' },
      { campo: 'ancla', codigo: 'RENOVACION_SE_DESPLAZA_AL_VOLVER' },
      { campo: 'saldo', codigo: 'SESIONES_DEVUELTAS_LAS_DECIDE_LA_CANCELACION' },
      ...(e.recibos.length > 0 ? [{ campo: 'recibos_pendientes', codigo: 'REINTENTOS_DURANTE_LA_PAUSA_PENDIENTES_DEL_MOTOR' }] : []),
    ],
    confirmar: { reservasEsperadas: e.dentro.map(r => r.id) },
  };
}

/** ¿Son las mismas reservas? (orden aparte). Lo usa la ejecución para el 409 `SIMULACION_CAMBIADA`. */
/**
 * El indicador `simular` de un cuerpo de petición: ausente → `false`; booleano → él; cualquier otra cosa
 * (`"true"`, `1`…) → `null`, que la ruta responde con 400. Así un cliente que quiso simular nunca ejecuta.
 */
export function leerSimular(cuerpo: Record<string, unknown> | null | undefined): boolean | null {
  if (!cuerpo || !('simular' in cuerpo) || cuerpo.simular === undefined) return false;
  return typeof cuerpo.simular === 'boolean' ? cuerpo.simular : null;
}

export function mismasReservas(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const x = new Set(a);
  return x.size === b.length && b.every(id => x.has(id));
}
