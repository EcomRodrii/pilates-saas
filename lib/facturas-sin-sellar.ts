// Lógica pura: qué recibos COBRADO no tienen ninguna factura sellada.
//
// Auditoría 26ª pasada, P-3. `reintentarFacturasPendientesDeSellar`
// (lib/billing/confirmar-cobro.ts) solo reintenta sellar dentro de una
// ventana de 72h, A PROPÓSITO: sellar HOY una factura de hace semanas tiene
// implicación de trimestre fiscal, y esa decisión es de una persona, no de un
// cron (ver la cabecera de esa función — no se toca esa ventana aquí). Los
// cobros anteriores a que `entregarPlanComprado` empezara a sellar factura al
// entregar se quedaron fuera de esa ventana PARA SIEMPRE, sin ninguna señal
// de que existieran: 32 de 60 recibos COBRADO sin factura, medido en
// producción el 7-sep-2026 (11 `rec-web-*`, 6 `rec-renov-*`, el resto de
// mostrador/siembra).
//
// Sin BD ni Sentry, para poder testearlo con `node --test` — mismo motivo que
// lib/verifactu-cadena.ts. La query y el aviso viven en
// lib/inngest/conciliar-cobros.ts.
import { emiteFacturaAutomatica } from './factura-automatica.ts';
import { hoyEnEstudio } from './utils.ts';
export interface ReciboCobrado {
  id: string; studioId: string; fechaCobro: string | null;
  /** Cómo se cobró. `null` = no consta (cobros antiguos y de pasarela). */
  metodoCobro?: string | null;
  /**
   * Se intentó sellar al cobrar y falló. Con «Hacerle factura» (2-oct-2026) un cobro en
   * efectivo también la pide: si no llega, es avería igual que la de tarjeta.
   */
  facturaPendienteSellar?: boolean | null;
  /** Instante del cobro (`fechaCobro` es solo el día). */
  cobradoEn?: string | null;
  /** Solo de un cobro apuntado a mano: cuándo se registró (`conciliado_en`). */
  registradoEn?: string | null;
}

/**
 * Un cobro apuntado OTRO día («Fecha del cobro») pide su factura al registrarlo, no el día del
 * cobro: ese instante, o `null` si se registró el mismo día.
 */
export function registradoMasTarde(r: Pick<ReciboCobrado, 'fechaCobro' | 'registradoEn'>): string | null {
  const t = r.registradoEn ? Date.parse(r.registradoEn) : NaN;
  if (!r.fechaCobro || !Number.isFinite(t)) return null;
  return hoyEnEstudio(new Date(t)) > r.fechaCobro.slice(0, 10) ? r.registradoEn! : null;
}

/** «Facturar automáticamente» de un estudio a lo largo del tiempo (migr 20261229183000). */
export interface HistorialFacturaAutomatica {
  /** Desde cuándo se anotan los cambios. Antes de esto no se sabe cómo estaba. */
  desde: string | null;
  cambios: { activo: boolean; en: string }[];
  activoHoy: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// 60ª auditoría (14-sep-2026), C-3. Aquí había UNA función contestando DOS
// preguntas distintas, y por eso la vigilancia era ciega justo donde más falta
// hacía:
//
//   1. «¿Está cobrado y sin factura?» → la pregunta de VIGILANCIA y la que
//      importa para la obligación de facturar, que en España no depende del
//      medio de pago.
//   2. «¿Le falta la factura que debería haberse emitido sola?» → la pregunta
//      de AVERÍA: si falta, hay un fallo de software que arreglar.
//
// El filtro por `emiteFacturaAutomatica` contestaba la 2 y se usaba para la 1,
// así que el cron de Sentry NO PODÍA avisar nunca de un cobro en efectivo sin
// factura. Medido en producción el 13-sep y otra vez el 14-sep, sin moverse:
// 33 recibos COBRADO sin factura (1.610,05 €), 3 de ellos en efectivo e
// invisibles para la alarma.
//
// La justificación que sostenía el filtro además ya no es cierta: decía
// proteger «el botón rojo «Sin factura» del panel de cobros», y ese botón
// nunca llamó a esta función (lee `facturas` del estado del cliente) y desde
// #1940 explícitamente no se oculta por método de pago.
//
// El ruido se evita separando las dos cifras en el aviso, no escondiendo una.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Factura SIEMPRE (2-oct-2026, decisión del fundador; antes los diez estudios
 * estaban en 'sin_facturas'). La vigilancia empieza el 4-oct a las 00:00 de Madrid:
 * con un día de margen sobre la migración, para que un cobro hecho entre el
 * despliegue y la migración (aún sin factura, como tocaba) no salga como avería.
 * No es retroactivo.
 */
export const FACTURA_SIEMPRE_DESDE = '2026-10-03T22:00:00Z';

/** ¿Este cobro entra en la vigilancia? Sin fecha de cobro, no: no se sabe si es de antes. */
export function cobradoConFacturaSiempre(r: Pick<ReciboCobrado, 'fechaCobro' | 'registradoEn'>): boolean {
  if (!r.fechaCobro) return false;
  const cuando = registradoMasTarde(r) ?? r.fechaCobro;
  const t = Date.parse(cuando.length === 10 ? `${cuando}T00:00:00Z` : cuando);
  return Number.isFinite(t) && t >= Date.parse(FACTURA_SIEMPRE_DESDE);
}

/** Pregunta 1 — VIGILANCIA: cobrado y sin ninguna factura, se cobrara como se cobrara. */
export function recibosCobradosSinFactura(
  recibos: ReciboCobrado[],
  idsConFactura: ReadonlySet<string>,
): ReciboCobrado[] {
  return recibos.filter(r => !idsConFactura.has(r.id));
}

/**
 * Pregunta 2 — AVERÍA: de los anteriores, los que SÍ tenían que haberse
 * facturado solos. Es la cifra accionable por ingeniería; el resto (hoy, el
 * efectivo) es una decisión de negocio que se resuelve con el asesor fiscal.
 */
export function recibosConFacturaAutomaticaAusente(
  recibos: ReciboCobrado[],
  idsConFactura: ReadonlySet<string>,
): ReciboCobrado[] {
  return recibosCobradosSinFactura(recibos, idsConFactura)
    .filter(r => emiteFacturaAutomatica(r.metodoCobro) || r.facturaPendienteSellar === true);
}

/**
 * ¿Estaba encendido el ajuste en ese instante? `null` = no se puede saber: sin
 * historial, sin instante de cobro o anterior a lo anotado. Nunca se deduce del
 * valor de hoy hacia atrás.
 */
export function ajusteEncendidoEn(h: HistorialFacturaAutomatica | undefined, instante: string | null | undefined): boolean | null {
  if (!h?.desde || !instante) return null;
  const t = Date.parse(instante);
  if (!(t >= Date.parse(h.desde))) return null;
  const cambios = [...h.cambios].sort((a, b) => Date.parse(a.en) - Date.parse(b.en));
  const ultimo = cambios.filter(c => Date.parse(c.en) <= t).pop();
  if (ultimo) return ultimo.activo;
  // Antes del primer cambio anotado valía lo contrario de ese cambio.
  return cambios.length > 0 ? !cambios[0].activo : h.activoHoy;
}

/**
 * Sin instante de cobro (transferencia, domiciliación, conciliado tarde: `cobrado_en`
 * queda vacío a propósito) solo se sabe el día, y el cobro pudo registrarse en
 * cualquier momento desde entonces. Se afirma algo si desde ese día no hubo ningún cambio.
 */
function ajusteSinInstante(h: HistorialFacturaAutomatica | undefined, dia: string | null | undefined): boolean | null {
  if (!h?.desde || !dia) return null;
  // Margen de 2 h: `fecha_cobro` es el día en Madrid, que empieza antes que el de UTC.
  const inicio = Date.parse(`${dia.slice(0, 10)}T00:00:00Z`) - 2 * 3600_000;
  if (!(inicio >= Date.parse(h.desde))) return null;
  return h.cambios.some(c => Date.parse(c.en) >= inicio) ? null : h.activoHoy;
}

/**
 * Reparte lo que la pregunta 2 da como avería según cómo estaba el ajuste AL
 * COBRAR. Ninguno deja de ser un cobro sin factura: `recibosCobradosSinFactura`
 * los sigue contando todos.
 */
export function separarPorAjuste(
  candidatos: ReciboCobrado[],
  historiales: ReadonlyMap<string, HistorialFacturaAutomatica>,
): { averia: ReciboCobrado[]; noVerificable: ReciboCobrado[]; ajusteApagado: ReciboCobrado[] } {
  const reparto = { averia: [] as ReciboCobrado[], noVerificable: [] as ReciboCobrado[], ajusteApagado: [] as ReciboCobrado[] };
  for (const r of candidatos) {
    // Marcado como pendiente = se intentó sellar y falló: es avería sin mirar el ajuste.
    const h = historiales.get(r.studioId);
    const tarde = registradoMasTarde(r);
    const encendido = r.facturaPendienteSellar === true ? true
      : tarde ? ajusteEncendidoEn(h, tarde)
      : r.cobradoEn ? ajusteEncendidoEn(h, r.cobradoEn) : ajusteSinInstante(h, r.fechaCobro);
    (encendido === null ? reparto.noVerificable : encendido ? reparto.averia : reparto.ajusteApagado).push(r);
  }
  return reparto;
}

// ─────────────────────────────────────────────────────────────────────────────
// Una avería NUEVA no puede esconderse en el atasco viejo. El aviso diario lleva
// semanas diciendo lo mismo (24 recibos, el más reciente del 20-ago, y desde el
// 21-ago los 20 cobros siguientes con su factura): un cobro de mañana sin
// factura solo movería la cifra de 24 a 25 dentro de un issue que ya salta cada
// día, y nadie lo leería. Por eso los recientes van en un aviso propio.
//
// Recientes = cobrados hace MÁS de 72 h (el reintento automático ya se rindió;
// antes de eso aún puede sellarse solo) y MENOS de 10 días (con un tic diario
// avisa una semana entera; después pasa a ser atasco, que es decisión humana).
// Sin fecha de cobro no hay forma de saber si es nuevo: se queda en el atasco.
// ─────────────────────────────────────────────────────────────────────────────
export const HORAS_REINTENTO_FACTURA = 72;
const DIAS_AVERIA_RECIENTE = 10;

export function averiasRecientes(averia: ReciboCobrado[], ahora: Date): ReciboCobrado[] {
  const hasta = ahora.getTime() - HORAS_REINTENTO_FACTURA * 3600_000;
  const desde = ahora.getTime() - DIAS_AVERIA_RECIENTE * 86_400_000;
  return averia.filter(r => {
    const t = r.fechaCobro ? Date.parse(registradoMasTarde(r) ?? r.fechaCobro) : NaN;
    return Number.isFinite(t) && t < hasta && t >= desde;
  });
}
