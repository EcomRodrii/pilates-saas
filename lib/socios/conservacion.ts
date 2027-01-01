// Conservación por categoría: decide en qué estado está una fila y si PODRÍA destruirse. SIN CONECTAR y sin borrado:
// aquí no hay nada que escriba. Los años y los meses los trae la política aprobada del responsable; sin política activa
// nada es elegible. Ante un hito que falte o no conste, la fila queda en revisión. Fechas `AAAA-MM-DD`.

export const VERSION_REGLAS = '2026-12-29.2';

/** A: el estudio vende y emite, Tentare es encargado. B: la suscripción que Tentare cobra al estudio. No se mezclan. */
export type Circuito = 'B2C_ESTUDIO' | 'SAAS_TENTARE';
/** Criterio interno prudencial (no es un plazo literal del RGPD): 5 años naturales desde el cierre efectivo.
 *  No se aplica solo: la política aprobada tiene que traerlo. */
export const ANOS_REGISTRO_SOLICITUD = 5;

export type Categoria = 'ficha_operativa' | 'factura' | 'registro_fiscal' | 'justificante' | 'registro_solicitud';

export interface Politica {
  /** El estudio que la aprueba en B2C; en SaaS, el estudio cliente al que se aplica. Nunca vale para otro. */
  studioId: string;
  circuito: Circuito;
  version: string;
  activa: boolean;
  /** Referencia del acuerdo del responsable que la aprueba. */
  aprobacionRef: string | null;
  anos: { mercantil: number | null; tributaria: number | null; accionPersonal: number | null; registroSolicitud: number | null };
}

/** `aplica: undefined` = nadie lo ha decidido todavía. `interrupciones`: cada una reinicia el cómputo. */
export interface Causa {
  tipo: 'mercantil' | 'tributaria' | 'accionPersonal';
  aplica: boolean | undefined;
  /** mercantil: último asiento. tributaria: fin del plazo de declaración. accionPersonal: exigibilidad. */
  hito: string | null;
  interrupciones?: string[];
}

/** Reclamación, procedimiento o deber concreto: retiene SOLO los elementos de su alcance. */
export interface Retencion {
  causa: 'reclamacion' | 'procedimiento' | 'deber_legal';
  /** Ids de las filas afectadas. */
  alcance: string[];
  responsable: string;
  revisarEl: string;
  condicionCierre: string;
  /** Sin fecha sigue abierta; una revisión vencida no la suelta. */
  cerradaEn: string | null;
}

/** Hechos de una solicitud de supresión. Ni el acuse ni el envío a un tercero la cierran. */
export interface Solicitud {
  recibida: string;
  acuseEnviado?: string | null;
  supresionesEjecutadas: string | null;
  retencionesSegregadas: string | null;
  respuestaFinalEnviada: string | null;
  /** `[]` = comprobado que no hay ninguno; `undefined` = sin comprobar. */
  terceros: { enviado?: string | null; resultado: string | null; excepcion?: { motivo: string; fecha: string } | null }[] | undefined;
}

export interface Fila {
  id: string;
  studioId: string;
  circuito: Circuito;
  categoria: Categoria;
  supresionPedida: boolean;
  /** Bono o reserva vigente, o disputa o devolución sin cerrar. */
  enUso: boolean;
  /** `[]` = comprobado que no hay ninguna. */
  retenciones: Retencion[] | undefined;
  /** Solo en `registro_solicitud`. */
  solicitud?: Solicitud | null;
  destruidaEn?: string | null;
  causas: Causa[];
}

export type Estado = 'activo' | 'solicitud' | 'obligacion_legal' | 'limitado_reclamacion' | 'bloqueado' | 'destruible' | 'destruido' | 'revision';
export interface Dictamen { estado: Estado; elegible: boolean; vence: string | null; motivos: string[]; version: string }

/** Qué causas puede tener cada categoría: la ficha operativa nunca hereda los plazos contables. */
const CAUSAS_DE: Record<Categoria, Causa['tipo'][]> = {
  ficha_operativa: ['accionPersonal'],
  factura: ['mercantil', 'tributaria', 'accionPersonal'],
  registro_fiscal: ['mercantil', 'tributaria'],
  justificante: ['mercantil', 'tributaria', 'accionPersonal'],
  // Su plazo no sale de `causas` sino del cierre acreditado.
  registro_solicitud: [],
};

const esFecha = (f: unknown): f is string => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f)
  && !Number.isNaN(Date.parse(`${f}T00:00:00Z`)) && new Date(`${f}T00:00:00Z`).toISOString().startsWith(f)
  && f >= '1900-01-01' && f <= '2200-12-31';

/** Suma meses recortando al último día: 29-02 + 1 año = 28-02. */
export function sumarMeses(fecha: string, meses: number): string {
  const [a, m, d] = fecha.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + meses, Math.min(d, ultimo))).toISOString().slice(0, 10);
}
const diaSiguiente = (f: string) => new Date(Date.parse(`${f}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function vencimiento(causa: Causa, anos: number): string {
  // La tributaria cuenta desde el día siguiente al fin del plazo; una interrupción posterior manda sobre el hito.
  const inicio = causa.tipo === 'tributaria' ? diaSiguiente(causa.hito!) : causa.hito!;
  const desde = [inicio, ...(causa.interrupciones ?? [])].sort().at(-1)!;
  return sumarMeses(desde, anos * 12);
}

/** La última actuación sustantiva, o qué falta para poder decir que está cerrada. Sin evidencia no se imputa fecha. */
export function cierreEfectivo(s: Solicitud | null | undefined, hoy: string): { fecha: string | null; falta: string[] } {
  if (!s || !esFecha(s.recibida)) return { fecha: null, falta: ['sin_datos'] };
  const falta: string[] = [];
  const fechas: string[] = [];
  const hecho = (f: unknown, que: string) => {
    if (esFecha(f) && f >= s.recibida && f <= hoy) fechas.push(f);
    else falta.push(que);
  };
  hecho(s.supresionesEjecutadas, 'supresiones_ejecutadas');
  hecho(s.retencionesSegregadas, 'retenciones_segregadas');
  hecho(s.respuestaFinalEnviada, 'respuesta_final');
  if (!s.terceros) falta.push('terceros_sin_comprobar');
  for (const t of s.terceros ?? []) {
    const excepcion = t.excepcion?.motivo.trim() ? t.excepcion.fecha : null;
    hecho(t.resultado ?? excepcion, 'tercero_pendiente');
  }
  return { fecha: falta.length ? null : fechas.sort().at(-1)!, falta };
}

export function dictaminar(fila: Fila, politica: Politica | null, hoy: string): Dictamen {
  const d = (estado: Estado, motivos: string[], vence: string | null = null): Dictamen =>
    ({ estado, elegible: estado === 'destruible', vence, motivos, version: VERSION_REGLAS });
  if (fila.destruidaEn) return d('destruido', []);
  // Una retención sin alcance no se sabe a qué afecta: no suelta nada.
  const abiertas = (fila.retenciones ?? []).filter((x) => x.cerradaEn === null || !esFecha(x.cerradaEn) || x.cerradaEn > hoy);
  const suyas = abiertas.filter((x) => x.alcance.includes(fila.id));
  if (suyas.length) {
    const incompleta = suyas.some((x) => !x.responsable.trim() || !x.condicionCierre.trim() || !esFecha(x.revisarEl));
    const motivos = suyas.map((x) => `retencion:${x.causa}`);
    if (incompleta) motivos.push('retencion_incompleta');
    else if (suyas.some((x) => x.revisarEl < hoy)) motivos.push('revision_vencida');
    return d('limitado_reclamacion', motivos);
  }
  if (fila.enUso === true) return d('activo', ['en_uso']);
  // Que no conste no es un «no».
  if (!fila.retenciones || fila.enUso !== false) return d('revision', ['uso_o_retenciones_sin_comprobar']);
  if (abiertas.some((x) => !x.alcance.length)) return d('revision', ['retencion_sin_alcance']);
  if (!esFecha(hoy)) return d('revision', ['fecha_de_hoy_no_valida']);
  const cierre = fila.categoria === 'registro_solicitud' ? cierreEfectivo(fila.solicitud, hoy) : null;
  if (cierre && !cierre.fecha) {
    const sinDatos = cierre.falta.includes('sin_datos');
    return d(sinDatos ? 'revision' : 'solicitud', cierre.falta.map((f) => `cierre_sin_acreditar:${f}`));
  }
  if (!fila.supresionPedida && fila.categoria === 'ficha_operativa') return d('activo', ['relacion_vigente']);
  if (!politica || !politica.activa || !politica.aprobacionRef) return d('revision', ['sin_politica']);
  if (politica.studioId !== fila.studioId) return d('revision', ['politica_de_otro_estudio']);
  if (politica.circuito !== fila.circuito) return d('revision', ['politica_de_otro_circuito']);

  const motivos: string[] = [];
  const vences: string[] = [];
  for (const c of fila.causas) {
    if (!CAUSAS_DE[fila.categoria].includes(c.tipo)) motivos.push(`causa_no_admitida:${c.tipo}`);
    else if (c.aplica === undefined) motivos.push(`sin_decidir:${c.tipo}`);
    else if (!c.aplica) continue;
    else if (!esFecha(c.hito) || (c.interrupciones ?? []).some((i) => !esFecha(i))) motivos.push(`hito_desconocido:${c.tipo}`);
    else if (!Number.isInteger(politica.anos[c.tipo]) || politica.anos[c.tipo]! <= 0) motivos.push(`sin_plazo:${c.tipo}`);
    else vences.push(vencimiento(c, politica.anos[c.tipo]!));
  }
  // Cada causa posible de la categoría tiene que estar decidida, también para decir que no aplica.
  for (const tipo of CAUSAS_DE[fila.categoria]) {
    if (!fila.causas.some((c) => c.tipo === tipo)) motivos.push(`sin_evaluar:${tipo}`);
  }
  if (cierre) {
    const anos = politica.anos.registroSolicitud;
    if (!Number.isInteger(anos) || anos! <= 0) motivos.push('sin_plazo:registroSolicitud');
    // El criterio aprobado es el suelo: una política puede alargarlo, no acortarlo.
    else if (anos! < ANOS_REGISTRO_SOLICITUD) motivos.push('plazo_inferior_al_criterio:registroSolicitud');
    else vences.push(sumarMeses(cierre.fecha!, anos! * 12));
  }
  if (motivos.length) return d('revision', motivos);

  const vence = vences.sort().at(-1) ?? null;
  if (vence && hoy <= vence) return d(fila.supresionPedida ? 'bloqueado' : 'obligacion_legal', ['plazo_en_curso'], vence);
  // Sin ninguna causa que aplique: la ficha operativa se retira; lo demás necesita que alguien lo mire.
  if (!vence && fila.categoria !== 'ficha_operativa') return d('revision', ['sin_causa_aplicable']);
  return d('destruible', [], vence);
}

/** Lo único que se guarda como constancia: fechas y cifras. Sin ficha, identificador de la persona ni factura.
 *  En B2C decide el estudio y Tentare deja constancia de la instrucción como encargado; en SaaS responde Tentare. */
export function evidenciaMinima(circuito: Circuito, s: Solicitud, hoy: string) {
  return {
    circuito,
    responsable: circuito === 'B2C_ESTUDIO' ? 'estudio' as const : 'tentare' as const,
    papelTentare: circuito === 'B2C_ESTUDIO' ? 'encargado' as const : 'responsable' as const,
    recibida: s.recibida,
    respuestaFinalEnviada: s.respuestaFinalEnviada,
    cierreEfectivo: cierreEfectivo(s, hoy).fecha,
    tercerosComprobados: s.terceros?.length ?? null,
  };
}

/** Simulacro por estudio: cifras e ids. No hay variante que borre. */
export function simularPurga(filas: Fila[], studioId: string, politica: Politica | null, hoy: string) {
  const propias = filas.filter((f) => f.studioId === studioId);
  // Una retención vale para todo su alcance aunque solo venga anotada en una de las filas.
  const retenciones = propias.flatMap((f) => f.retenciones ?? []);
  const dictamenes = propias.map((f) => ({ id: f.id, ...dictaminar(f.retenciones ? { ...f, retenciones } : f, politica, hoy) }));
  return {
    simulacro: true as const,
    version: VERSION_REGLAS,
    candidatas: dictamenes.filter((x) => x.elegible).map((x) => x.id),
    enRevision: dictamenes.filter((x) => x.estado === 'revision').map((x) => ({ id: x.id, motivos: x.motivos })),
  };
}

/** Un mes desde la recepción (art. 12.3 RGPD); la prórroga, hasta dos más, con motivo y comunicada dentro de ese mes. */
export function plazoDeRespuesta(recibida: string, prorroga?: { meses: number; motivo: string; comunicadaEn: string } | null): string {
  const vale = !!prorroga && Number.isInteger(prorroga.meses) && prorroga.meses >= 1 && prorroga.meses <= 2 && !!prorroga.motivo.trim()
    && esFecha(prorroga.comunicadaEn) && prorroga.comunicadaEn >= recibida && prorroga.comunicadaEn <= sumarMeses(recibida, 1);
  return sumarMeses(recibida, 1 + (vale ? prorroga.meses : 0));
}
