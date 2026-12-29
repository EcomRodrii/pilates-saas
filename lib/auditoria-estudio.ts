// Historial de cambios de dinero del estudio: de una fila del libro
// `auditoria_estudio` (migración 20260925152253) a una frase que la propietaria
// entienda —«Recepción cambió un recibo: Importe 85,00 € → 86,00 €»—.
//
// Puro, sin I/O: la vista lo llama y los tests lo cubren. Lo que NO hace es
// decidir qué se registra (eso es el trigger en la base de datos) ni quién lo ve
// (la RLS y `puedeVerAuditoriaFinanciera`).
//
// ⚠️ Solo describe lo que el libro guarda. En un UPDATE `antes`/`despues` llevan
// únicamente las columnas que cambiaron, y la fila se identifica por `contexto`
// (el concepto del recibo, el plan de la cuota…). Si una columna nueva aparece en
// el libro sin etiqueta aquí, se enseña con su nombre en claro en vez de
// esconderla: un cambio de dinero que no se lee no es una auditoría.

import { capitalizarPrimera, formatEuro, fechaCortaEstudio, horaEstudio, TZ_ESTUDIO } from './utils.ts';
import { etiquetaMotivo } from './recibos-eliminar.ts';

export type OperacionAuditoria = 'INSERT' | 'UPDATE' | 'DELETE';

/** La fila tal como llega de PostgREST. */
export interface FilaAuditoria {
  id: number;
  studio_id: string;
  ocurrido_en: string;
  actor_uid: string;
  actor_rol: string;
  origen: string;
  tabla: string;
  fila_id: string;
  operacion: string;
  socio_id: string | null;
  cambios: string[] | null;
  /** Código de motivo (lista cerrada) si el cambio lo pedía; null si no. */
  motivo: string | null;
  contexto: Record<string, unknown> | null;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
}

export interface EntradaAuditoria {
  id: number;
  ocurridoEn: string;
  actorUid: string;
  actorRol: string;
  origen: 'panel' | 'servidor';
  tabla: string;
  filaId: string;
  operacion: OperacionAuditoria;
  socioId: string | null;
  cambios: string[];
  motivo: string | null;
  contexto: Record<string, unknown>;
  antes: Record<string, unknown>;
  despues: Record<string, unknown>;
}

const OPERACIONES: readonly OperacionAuditoria[] = ['INSERT', 'UPDATE', 'DELETE'];

/** null si la fila no es válida: una fila rara se descarta, no rompe la lista. */
export function entradaDeFila(f: FilaAuditoria): EntradaAuditoria | null {
  const operacion = OPERACIONES.find(o => o === f.operacion);
  if (!operacion || typeof f.id !== 'number' || !f.ocurrido_en || !f.tabla) return null;
  return {
    id: f.id,
    ocurridoEn: f.ocurrido_en,
    actorUid: f.actor_uid,
    actorRol: f.actor_rol,
    origen: f.origen === 'servidor' ? 'servidor' : 'panel',
    tabla: f.tabla,
    filaId: f.fila_id,
    operacion,
    socioId: f.socio_id,
    cambios: Array.isArray(f.cambios) ? f.cambios : [],
    motivo: f.motivo?.trim() ? f.motivo.trim() : null,
    contexto: f.contexto ?? {},
    antes: f.antes ?? {},
    despues: f.despues ?? {},
  };
}

// ── Qué es cada tabla ────────────────────────────────────────────────────────

interface InfoTabla {
  /** «un recibo»: va tras el verbo («Cambió un recibo»). */
  uno: string;
  /** Etiqueta corta para el filtro. */
  etiqueta: string;
  /**
   * ¿El libro recoge lo que el equipo hace en esta tabla? `false` si se escribe por
   * un camino que el libro NO ve: ofrecer un filtro o prometer «queda aquí» sería
   * mentir. Lo recogen dos caminos: el trigger de la base de datos (sesión de la
   * persona) y las rutas de servidor con actor explícito (`origen = 'servidor'`).
   */
  desdeElPanel: boolean;
  /** Sin trigger en la base de datos: solo la escriben rutas de servidor. */
  soloServidor?: boolean;
  /** Columnas que se enseñan al crear o borrar la fila, en este orden. */
  principales: readonly string[];
}

export const TABLAS_AUDITADAS: Readonly<Record<string, InfoTabla>> = {
  recibos: { uno: 'un recibo', etiqueta: 'Recibos', desdeElPanel: true, principales: ['concepto', 'importe', 'estado', 'fecha_vencimiento', 'metodo_cobro'] },
  suscripciones: { uno: 'una cuota o bono', etiqueta: 'Cuotas y bonos', desdeElPanel: true, principales: ['plan_id', 'estado', 'sesiones_restantes', 'fecha_inicio', 'fecha_fin'] },
  ingresos_manuales: { uno: 'un ingreso manual', etiqueta: 'Ingresos manuales', desdeElPanel: true, principales: ['concepto', 'fecha', 'base_imponible', 'total'] },
  planes_tarifa: { uno: 'un plan', etiqueta: 'Planes', desdeElPanel: true, principales: ['nombre', 'precio', 'tipo', 'sesiones', 'activo'] },
  // Sin trigger: solo la escribe la ruta de servidor que aprueba el cobro.
  penalizaciones: { uno: 'una penalización', etiqueta: 'Penalizaciones', desdeElPanel: true, soloServidor: true, principales: ['estado', 'importe', 'tipo'] },
  // Sin trigger: solo la escribe la ruta de servidor de las devoluciones de la caja. El importe, no el motivo (texto libre).
  ventas_pos: { uno: 'una venta de la caja', etiqueta: 'Ventas de la caja', desdeElPanel: true, soloServidor: true, principales: ['importe_devuelto'] },
  // Sin trigger: solo la escriben las funciones de la pausa, desde su ruta de servidor.
  pausas_membresia: { uno: 'una pausa de membresía', etiqueta: 'Pausas de membresía', desdeElPanel: true, soloServidor: true, principales: ['desde', 'vuelve_el', 'cuota_mensual', 'cobro_automatico'] },
  // Sin trigger: solo la escribe la ruta de servidor que emite la rectificativa. Solo importes: el receptor no entra.
  facturas: { uno: 'una factura', etiqueta: 'Rectificativas', desdeElPanel: true, soloServidor: true, principales: ['base_imponible', 'cuota_iva', 'total', 'importe_rectificacion'] },
  // Asistencia segura (migr 20261221130000): las CORRECCIONES de asistencia (quitar una asistencia o un no-show, marcar un
  // no-show). El check-in normal y lo que marcan los procesos automáticos no entran. Lo que deshace la instructora desde
  // su app llega por la ruta de servidor.
  reservas: { uno: 'una asistencia', etiqueta: 'Asistencia', desdeElPanel: true, principales: ['estado', 'check_in_en', 'asistencia_origen'] },
};

type TipoValor = 'euros' | 'fecha' | 'fechahora' | 'estado' | 'si-no' | 'texto';

// Etiqueta y tipo de las columnas conocidas. El ORDEN de este objeto es el orden
// en el que se enseñan las líneas de un cambio.
const CAMPOS: Readonly<Record<string, { etiqueta: string; tipo: TipoValor }>> = {
  concepto: { etiqueta: 'Concepto', tipo: 'texto' },
  desde: { etiqueta: 'Empieza', tipo: 'fecha' },
  vuelve_el: { etiqueta: 'Vuelve', tipo: 'fecha' },
  cuota_mensual: { etiqueta: 'Cuota de mantenimiento', tipo: 'euros' },
  cobro_automatico: { etiqueta: 'Se cobra sola', tipo: 'si-no' },
  nombre: { etiqueta: 'Nombre', tipo: 'texto' },
  plan_id: { etiqueta: 'Plan', tipo: 'texto' },
  importe: { etiqueta: 'Importe', tipo: 'euros' },
  importe_devuelto: { etiqueta: 'Importe devuelto', tipo: 'euros' },
  precio: { etiqueta: 'Precio', tipo: 'euros' },
  base_imponible: { etiqueta: 'Base imponible', tipo: 'euros' },
  cuota_iva: { etiqueta: 'IVA', tipo: 'euros' },
  total: { etiqueta: 'Total', tipo: 'euros' },
  importe_rectificacion: { etiqueta: 'Importe rectificado', tipo: 'euros' },
  estado: { etiqueta: 'Estado', tipo: 'estado' },
  check_in_en: { etiqueta: 'Hora del check-in', tipo: 'fechahora' },
  asistencia_origen: { etiqueta: 'Marcada por', tipo: 'estado' },
  metodo_cobro: { etiqueta: 'Método de cobro', tipo: 'estado' },
  sepa_estado: { etiqueta: 'Estado del adeudo SEPA', tipo: 'estado' },
  stripe_payment_intent_id: { etiqueta: 'Referencia del cobro', tipo: 'texto' },
  sesiones_restantes: { etiqueta: 'Sesiones restantes', tipo: 'texto' },
  sesiones: { etiqueta: 'Sesiones', tipo: 'texto' },
  tipo: { etiqueta: 'Tipo', tipo: 'estado' },
  activo: { etiqueta: 'Activo', tipo: 'si-no' },
  fecha: { etiqueta: 'Fecha', tipo: 'fecha' },
  fecha_inicio: { etiqueta: 'Inicio', tipo: 'fecha' },
  fecha_fin: { etiqueta: 'Fin', tipo: 'fecha' },
  fecha_vencimiento: { etiqueta: 'Vencimiento', tipo: 'fecha' },
  fecha_cobro: { etiqueta: 'Fecha de cobro', tipo: 'fecha' },
  fecha_devolucion: { etiqueta: 'Fecha de devolución', tipo: 'fecha' },
  proximo_reintento: { etiqueta: 'Próximo reintento', tipo: 'fechahora' },
  // Las escribe el trigger `trg_recibos_marcas_de_tiempo` al cambiar el estado (2-oct-2026):
  // la remesa del panel las anota en el libro junto a su «Estado».
  enviado_al_banco_en: { etiqueta: 'Enviado al banco', tipo: 'fechahora' },
  cargo_pedido_para: { etiqueta: 'Cargo pedido para', tipo: 'fecha' },
  cobrado_en: { etiqueta: 'Hora del cobro', tipo: 'fechahora' },
  intentos_reintento: { etiqueta: 'Reintentos', tipo: 'texto' },
  reembolso_solicitado_en: { etiqueta: 'Reembolso pedido', tipo: 'fechahora' },
  reembolso_stripe_id: { etiqueta: 'Referencia del reembolso', tipo: 'texto' },
  baja_al_vencer: { etiqueta: 'Baja al vencer', tipo: 'si-no' },
};

const ORDEN_CAMPOS = Object.keys(CAMPOS);

// ── Quién ────────────────────────────────────────────────────────────────────

const ROLES: Readonly<Record<string, string>> = {
  PROPIETARIO: 'Propietario',
  MANAGER: 'Gerencia',
  RECEPCION: 'Recepción',
  INSTRUCTOR: 'Instructor',
};

/**
 * «Lucía · Recepción», o «Propietaria» si no se sabe el nombre. El libro guarda
 * el uid y el rol, NO el nombre (no se podría suprimir ni rectificar): lo pone
 * quien pinta, con la plantilla del equipo.
 */
export function quienDe(e: Pick<EntradaAuditoria, 'actorRol'>, nombre?: string | null): string {
  const rol = ROLES[e.actorRol] ?? capitalizarPrimera(e.actorRol.toLowerCase());
  const limpio = nombre?.trim();
  return limpio ? `${limpio} · ${rol}` : rol;
}

// ── Cuándo ───────────────────────────────────────────────────────────────────

function anioEstudio(d: Date): string {
  return d.toLocaleDateString('es-ES', { year: 'numeric', timeZone: TZ_ESTUDIO });
}

/** «25 de septiembre · 14:32» en hora del estudio; con el año si no es el actual. */
export function cuandoDe(iso: string, ahora: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const anio = anioEstudio(d) === anioEstudio(ahora) ? '' : ` de ${anioEstudio(d)}`;
  return `${fechaCortaEstudio(d)}${anio} · ${horaEstudio(d)}`;
}

// ── Valores ──────────────────────────────────────────────────────────────────

const SIN_VALOR = '—';

/** Estados cuyo nombre en claro no sale de quitar los guiones bajos («No asistio», sin tilde). */
const ESTADOS_LEGIBLES: Readonly<Record<string, string>> = {
  ASISTIDA: 'Asistió',
  NO_ASISTIO: 'No vino',
  PERSONA: 'Una persona',
  SISTEMA: 'El sistema',
};
const MAX_TEXTO = 80;

/** 'YYYY-MM-DD' → «3 nov 2026». Sin pasar por el huso del navegador. */
function fechaSola(v: string): string {
  const d = new Date(`${v.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function formatearValor(campo: string, valor: unknown, ahora: Date = new Date()): string {
  if (valor === null || valor === undefined || valor === '') return SIN_VALOR;
  const tipo = CAMPOS[campo]?.tipo ?? 'texto';
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No';
  if (tipo === 'euros') {
    const n = typeof valor === 'number' ? valor : Number(valor);
    return Number.isFinite(n) ? formatEuro(n) : String(valor);
  }
  if (typeof valor === 'object') return SIN_VALOR;
  const texto = String(valor);
  if (tipo === 'fecha') return fechaSola(texto);
  if (tipo === 'fechahora') return cuandoDe(texto, ahora);
  if (tipo === 'estado') {
    // `hasOwn`: el valor viene de un JSON de la base y `constructor` respondería con una función.
    return Object.hasOwn(ESTADOS_LEGIBLES, texto) ? ESTADOS_LEGIBLES[texto] : capitalizarPrimera(texto.toLowerCase().replace(/_/g, ' '));
  }
  return texto.length > MAX_TEXTO ? `${texto.slice(0, MAX_TEXTO - 1)}…` : texto;
}

function etiquetaCampo(campo: string): string {
  return CAMPOS[campo]?.etiqueta ?? capitalizarPrimera(campo.replace(/_/g, ' '));
}

function porOrdenDeCampos(a: string, b: string): number {
  const ia = ORDEN_CAMPOS.indexOf(a);
  const ib = ORDEN_CAMPOS.indexOf(b);
  return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || a.localeCompare(b);
}

// ── La entrada descrita ──────────────────────────────────────────────────────

export interface OpcionesDescripcion {
  ahora?: Date;
  /** Para pintar «Mensual Ilimitado» en vez de `plan-4`. */
  nombreDePlan?: (id: string) => string | null | undefined;
  /** Nombre de quien actuó, por su uid de cuenta (la plantilla del equipo). */
  nombreDeActor?: (uid: string) => string | null | undefined;
}

export interface LineaCambio {
  campo: string;
  /** Presente en un cambio y en una baja. */
  antes?: string;
  /** Presente en un cambio y en un alta. */
  despues?: string;
}

export interface EntradaDescrita {
  id: number;
  tabla: string;
  socioId: string | null;
  cuando: string;
  quien: string;
  /** «Cambió un recibo», o lo que hizo si lo dice una ruta de servidor: «Pidió un reembolso». */
  titulo: string;
  /** Qué fila era, si el libro lo sabe: «Mensual Ilimitado — Jul 2026». */
  objeto: string | null;
  /** «Está duplicado»: por qué lo hizo, si lo dijo. */
  motivo: string | null;
  lineas: LineaCambio[];
  /** Un descuento o devolución de UNA sesión de un bono: ruido diario, no un ajuste. */
  rutina: boolean;
}

const VERBOS: Readonly<Record<OperacionAuditoria, string>> = { INSERT: 'Creó', UPDATE: 'Cambió', DELETE: 'Eliminó' };

/**
 * Lo que hizo la persona, cuando la entrada la escribe una ruta de servidor
 * (`contexto.accion`). Sin esto, un reembolso saldría como «Cambió un recibo».
 * Un código que no conoce cae en el verbo genérico, no se esconde.
 */
/**
 * La frase de un código de acción, o null. `hasOwn`: la acción viene de un JSON de la base y un objeto
 * normal responde también a `constructor` o `__proto__` con algo que no es texto — y React no pinta un objeto.
 */
export function fraseDeAccion(accion: unknown): string | null {
  return typeof accion === 'string' && Object.hasOwn(ACCIONES, accion) ? ACCIONES[accion] : null;
}

export const ACCIONES: Readonly<Record<string, string>> = {
  REEMBOLSO_PEDIDO: 'Pidió un reembolso',
  USUARIO_CREADO: 'Añadió un usuario',
  USUARIO_INVITADO: 'Envió una invitación',
  ROL_CAMBIADO: 'Cambió el rol de un usuario',
  ACCESO_QUITADO: 'Quitó el acceso a un usuario',
  ACCESO_DEVUELTO: 'Devolvió el acceso a un usuario',
  PROPIEDAD_TRANSFERIDA: 'Transfirió la propiedad del estudio',
  PAUSA_INICIADA: 'Pausó una membresía',
  PAUSA_MODIFICADA: 'Cambió una pausa de membresía',
  PAUSA_FINALIZADA: 'Terminó una pausa de membresía',
  RECIBO_MARCADO_DEVUELTO: 'Marcó un recibo como devuelto',
  ENTREGA_REVERTIDA: 'Revirtió la entrega de una devolución',
  COBRO_LANZADO: 'Lanzó el cobro de un recibo con el método de pago guardado',
  COBRO_MARCADO_A_MANO: 'Marcó un recibo como cobrado a mano',
  FACTURA_RECTIFICATIVA_EMITIDA: 'Emitió una factura rectificativa',
  DEVOLUCION_CAJA: 'Devolvió una venta de la caja',
  REEMBOLSO_APUNTADO: 'Apuntó en la caja un reembolso ya hecho en Stripe',
  DEVOLUCION_PENDIENTE_DE_REVISION: 'Una devolución ya hecha en Stripe quedó pendiente de revisión',
  PENALIZACION_APROBADA: 'Aprobó cobrar una penalización',
  PENALIZACION_CORREGIDA: 'Aprobó una penalización que ya estaba resuelta',
  PENALIZACION_SIN_CONSENTIMIENTO: 'Una penalización se cerró sin cobrar: el contrato no la recoge',
  INGRESO_MANUAL_CREADO: 'Creó un ingreso manual',
  INGRESO_MANUAL_EDITADO: 'Cambió un ingreso manual',
  INGRESO_MANUAL_ELIMINADO: 'Eliminó un ingreso manual',
  CLASE_SUELTA_VENDIDA: 'Vendió una clase suelta en el mostrador',
  CLASE_SUELTA_ANULADA_POR_CUOTA: 'Anuló una clase suelta que ya cubría su cuota',
  RECIBO_REEMBOLSADO_A_MANO: 'Devolvió el dinero de un cobro',
  RECIBO_REINTENTADO_POR_BANCO: 'Volvió a pasar por el banco un recibo devuelto',
  COBRO_CONFIRMADO_POR_BANCO: 'Confirmó que el banco cobró un recibo de la remesa',
  CUOTA_CAMBIADA_CON_DIFERENCIA: 'Cambió a una cuota más cara cobrando la diferencia proporcional',
  CUOTA_CAMBIADA_AL_RENOVAR: 'Cambió de cuota manteniendo la fecha de renovación (el precio nuevo se cobra al renovar)',
  PLAN_ASIGNADO: 'Asignó un plan desde el panel (con sus recibos y la matrícula, si tocaba)',
  CORTESIA_ASIGNADA: 'Asignó un plan sin cobrarlo (cortesía), con su motivo',
  MATRICULA_EXIMIDA: 'Eximió la matrícula del primer plan de pago, con su motivo',
  SUSCRIPCION_REACTIVADA: 'Reactivó una suscripción cancelada (sin cobro si ya estaba pagada, con su recibo si empezó un ciclo nuevo)',
  RECIBO_IMPORTE_CAMBIADO: 'Cambió el importe de un recibo pendiente',
  DPA_CONFIRMACION_REINTENTADA: 'Reintentó la confirmación por correo de la aceptación del acuerdo de encargo',
  ALINEACION_DIA_1_MODO_CAMBIADO: 'Cambió cómo se alinean al día 1 los clientes que ya tiene el estudio',
  ASISTENCIA_DESHECHA: 'Quitó una asistencia desde su lista',
  ASISTENCIA_REPUESTA: 'Volvió a marcar una asistencia que se había quitado',
  NO_SHOW_MARCADO: 'Marcó que una clienta no vino a su clase',
  NO_SHOW_QUITADO: 'Quitó un «no vino» de una clienta',
  ASISTENCIA_CORREGIDA_POR_CANCELACION: 'Canceló una clase con asistencias ya registradas: la asistencia pasó a cancelada y se corrigió su bono (la penalización, solo si no estaba cobrada ni en cobro)',
  PENALIZACION_REVISADA_POR_CANCELACION: 'Canceló una clase con una penalización de «No vino» ya con recibo: el recibo se anuló si estaba limpio, o se conservó sin reintentos para que una persona lo revise',
};

function objetoDe(e: EntradaAuditoria, o: OpcionesDescripcion): string | null {
  const ctx = e.contexto;
  const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  if (e.tabla === 'suscripciones') {
    const plan = texto(ctx.plan_id) ?? texto(e.despues.plan_id) ?? texto(e.antes.plan_id);
    return plan ? (o.nombreDePlan?.(plan) ?? null) : null;
  }
  return texto(ctx.concepto) ?? texto(ctx.nombre);
}

/** Descuento o devolución de una sola sesión: solo cambia `sesiones_restantes`, ±1. */
export function esRutina(e: EntradaAuditoria): boolean {
  if (e.tabla !== 'suscripciones' || e.operacion !== 'UPDATE') return false;
  if (e.cambios.length !== 1 || e.cambios[0] !== 'sesiones_restantes') return false;
  const antes = Number(e.antes.sesiones_restantes);
  const despues = Number(e.despues.sesiones_restantes);
  return Number.isFinite(antes) && Number.isFinite(despues) && Math.abs(despues - antes) === 1;
}

function lineasDe(e: EntradaAuditoria, o: OpcionesDescripcion): LineaCambio[] {
  const ahora = o.ahora ?? new Date();
  const valor = (campo: string, v: unknown) =>
    campo === 'plan_id' && typeof v === 'string' ? (o.nombreDePlan?.(v) ?? SIN_VALOR) : formatearValor(campo, v, ahora);

  if (e.operacion === 'UPDATE') {
    const lineas: LineaCambio[] = [...e.cambios].sort(porOrdenDeCampos).map(campo => ({
      campo: etiquetaCampo(campo),
      antes: valor(campo, e.antes[campo]),
      despues: valor(campo, e.despues[campo]),
    }));
    // Un reembolso o una aprobación no cambian una columna de importe, pero lo que importa
    // es CUÁNTO dinero: lo trae la ruta de servidor en el contexto.
    const importe = e.contexto.importe;
    if (fraseDeAccion(e.contexto.accion) && typeof importe === 'number' && !lineas.some(l => l.campo === etiquetaCampo('importe'))) {
      lineas.unshift({ campo: etiquetaCampo('importe'), despues: valor('importe', importe) });
    }
    return lineas;
  }
  const fila = e.operacion === 'INSERT' ? e.despues : e.antes;
  const columnas = TABLAS_AUDITADAS[e.tabla]?.principales ?? Object.keys(fila).sort(porOrdenDeCampos);
  return columnas
    .filter(c => fila[c] !== undefined && fila[c] !== null && fila[c] !== '')
    .map(campo => {
      const v = valor(campo, fila[campo]);
      return e.operacion === 'INSERT' ? { campo: etiquetaCampo(campo), despues: v } : { campo: etiquetaCampo(campo), antes: v };
    });
}

function tituloDe(e: EntradaAuditoria, uno: string): string {
  return fraseDeAccion(e.contexto.accion) ?? `${VERBOS[e.operacion]} ${uno}`;
}

export function describirEntrada(e: EntradaAuditoria, o: OpcionesDescripcion = {}): EntradaDescrita {
  const uno = TABLAS_AUDITADAS[e.tabla]?.uno ?? `un registro de ${e.tabla.replace(/_/g, ' ')}`;
  return {
    id: e.id,
    tabla: e.tabla,
    socioId: e.socioId,
    cuando: cuandoDe(e.ocurridoEn, o.ahora),
    quien: quienDe(e, o.nombreDeActor?.(e.actorUid)),
    titulo: tituloDe(e, uno),
    objeto: objetoDe(e, o),
    motivo: e.motivo ? etiquetaMotivo(e.motivo) : null,
    lineas: lineasDe(e, o),
    rutina: esRutina(e),
  };
}
