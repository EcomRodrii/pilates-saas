// El Resumen de Rendimiento: las cifras de un periodo frente al anterior, día a
// día. Puro (se prueba con `node --test`); las lecturas, en resumen-servidor.ts.
//
// Cada cifra es la de otra pantalla, no una nueva que la contradiga:
//  · reservas web: `booking_completed` del embudo, como Campañas y Atribución
//    (incluye la compra de un plan hecha desde la página, que también lo emite);
//  · clientas nuevas: la regla de Informes (`cuandoEmpezoCadaClienta`);
//  · ingresos de campañas: `importeIngresado` por día de cobro, solo de lo que
//    pagaron en sus primeros 30 días, la misma ventana que Atribución;
//  · plazas llenadas: reservó ESA clase después de que saliera la invitación, la
//    misma regla con la que el motor mide sus resultados (lib/decision/outcomes.ts).
// Las reservas de campañas y las plazas llenadas se solapan: no se suman.
import { importeIngresado, type ReciboParaCifras } from '../billing/situacion-recibo.ts';
import type { Tramo } from '../cobros/lo-cobrado.ts';
import { diasEntre } from '../clientas/estado.ts';
import { masDias } from '../utils.ts';
import { nombreDeEtiqueta } from '../widgets/embudo.ts';
import { PREFIJO_CAMPANA } from './campanas.ts';

export const PERIODOS_RESUMEN = [7, 30, 90] as const;
export type DiasResumen = (typeof PERIODOS_RESUMEN)[number];
/** Días desde el alta en que lo que paga una clienta se le apunta a su campaña (el día del alta es el 0). */
export const DIAS_INGRESOS_CAMPANA = 30;

/** El `?dias=` de la petición: 30 si no viene, `null` si no es uno de los ofrecidos. */
export function diasDelPeriodo(valor: string | null): DiasResumen | null {
  if (valor === null) return 30;
  return PERIODOS_RESUMEN.find(d => String(d) === valor) ?? null;
}

export interface PeriodoResumen { dias: DiasResumen; actual: Tramo; anterior: Tramo }

/** Los últimos `dias` días, con hoy dentro, y los mismos justo antes. */
export function periodoDelResumen(hoy: string, dias: DiasResumen): PeriodoResumen {
  const desde = masDias(hoy, 1 - dias);
  return { dias, actual: { desde, hasta: hoy }, anterior: { desde: masDias(desde, -dias), hasta: masDias(desde, -1) } };
}

export interface Cifra {
  total: number;
  anterior: number;
  /** En %, redondeado. `null` si antes no hubo nada: no hay con qué comparar. */
  variacion: number | null;
  /** Un valor por día, del más antiguo al último. Las dos series miden lo mismo. */
  serie: number[];
  serieAnterior: number[];
}

export interface Punto { dia: string; valor: number }

const aCentimos = (n: number) => Math.round(n * 100) / 100;

export function cifraDelPeriodo(p: PeriodoResumen, puntos: readonly Punto[]): Cifra {
  const serie = new Array<number>(p.dias).fill(0);
  const serieAnterior = new Array<number>(p.dias).fill(0);
  for (const { dia, valor } of puntos) {
    const i = diasEntre(p.anterior.desde, dia);
    if (i < 0 || i >= 2 * p.dias) continue;
    if (i < p.dias) serieAnterior[i] = aCentimos(serieAnterior[i] + valor);
    else serie[i - p.dias] = aCentimos(serie[i - p.dias] + valor);
  }
  const suma = (xs: number[]) => aCentimos(xs.reduce((a, b) => a + b, 0));
  const total = suma(serie), anterior = suma(serieAnterior);
  return { total, anterior, variacion: anterior > 0 ? Math.round(((total - anterior) / anterior) * 100) : null, serie, serieAnterior };
}

export const esDeCampana = (origen: string | null | undefined): boolean => !!origen?.startsWith(PREFIJO_CAMPANA);

/** Lo que entró de clientas que llegaron por una campaña, en el día en que se cobró. */
export function ingresosDeCampanas(
  clientas: readonly { id: string; origen: string | null; diaAlta: string | null }[],
  recibos: readonly ReciboParaCifras[],
): Punto[] {
  const alta = new Map(clientas.filter(c => esDeCampana(c.origen) && c.diaAlta).map(c => [c.id, c.diaAlta!]));
  const puntos: Punto[] = [];
  for (const r of recibos) {
    const desde = r.socioId ? alta.get(r.socioId) : undefined;
    const dia = r.fechaCobro?.slice(0, 10);
    if (!desde || !dia) continue;
    const dias = diasEntre(desde, dia);
    if (dias < 0 || dias >= DIAS_INGRESOS_CAMPANA) continue;
    const valor = importeIngresado(r);
    if (valor > 0) puntos.push({ dia, valor });
  }
  return puntos;
}

export interface OrigenReservas {
  tipo: 'campana' | 'widget' | 'recomendacion' | 'etiqueta' | 'sin-etiqueta';
  nombre: string;
  reservas: number;
}

/** La forma del id de una ficha (`soc-` y un id con cifras), a diferencia de una etiqueta como `soc-media`. */
const PARECE_ID = /^soc(io)?-(?=[a-z0-9-]*\d)[a-z0-9-]{8,}$/i;

/**
 * Las reservas web por origen, de más a menos y «sin etiqueta» al final. Un
 * `?ref=` con el id de una socia es una recomendación: se juntan todas, y el id
 * no sale nunca de aquí. Lo que reservan las amigas invitadas desde la app no pasa
 * por la página pública y no está: no es «todo lo que traen las recomendaciones».
 */
export function reservasPorOrigen(
  origenes: readonly (string | null)[],
  nombresCampanas: ReadonlyMap<string, string>,
  idsDeSocias: ReadonlySet<string>,
): OrigenReservas[] {
  const grupos = new Map<string, OrigenReservas>();
  for (const crudo of origenes) {
    const origen = crudo?.trim() || null;
    const grupo = grupoDe(origen, nombresCampanas, idsDeSocias);
    // Dos campañas pueden llamarse igual: la clave es la etiqueta, no el nombre.
    const clave = grupo.tipo === 'recomendacion' || grupo.nombre === SIN_RECONOCER ? grupo.nombre : `origen:${origen ?? ''}`;
    const previo = grupos.get(clave);
    if (previo) previo.reservas++;
    else grupos.set(clave, { ...grupo, reservas: 1 });
  }
  const alFinal = (o: OrigenReservas) => (o.tipo === 'sin-etiqueta' ? 1 : 0);
  return [...grupos.values()].sort((a, b) => alFinal(a) - alFinal(b) || b.reservas - a.reservas || a.nombre.localeCompare(b.nombre, 'es'));
}

const SIN_RECONOCER = 'Etiqueta sin reconocer';

function grupoDe(
  origen: string | null, nombresCampanas: ReadonlyMap<string, string>, idsDeSocias: ReadonlySet<string>,
): Omit<OrigenReservas, 'reservas'> {
  if (origen === null) return { tipo: 'sin-etiqueta', nombre: 'Sin etiqueta' };
  if (idsDeSocias.has(origen)) return { tipo: 'recomendacion', nombre: 'Recomendación de un cliente' };
  const campana = nombresCampanas.get(origen);
  if (campana) return { tipo: 'campana', nombre: campana };
  // La campaña se borró, pero sus reservas pasaron.
  if (esDeCampana(origen)) return { tipo: 'campana', nombre: 'Campaña eliminada' };
  // El id de una ficha borrada o de otro estudio: tampoco se enseña.
  if (PARECE_ID.test(origen)) return { tipo: 'etiqueta', nombre: SIN_RECONOCER };
  const { widgetId, nombre } = nombreDeEtiqueta(origen);
  return { tipo: widgetId ? 'widget' : 'etiqueta', nombre };
}

/** Una invitación a una clase que SALIÓ (EJECUTADA). */
export interface InvitacionEnviada { socioId: string; sesionId: string; enviadaEn: string; automatica: boolean }
/** Una reserva que ocupa plaza (o la ocupó: vino o faltó). */
export interface ReservaDeClase { socioId: string; sesionId: string; creadaEn: string }

export interface PlazaLlenada { sesionId: string; socioId: string; reservadaEn: string; automatica: boolean }

/** Las invitadas que reservaron esa clase DESPUÉS de la invitación. Una plaza por clienta y clase. */
export function plazasLlenadas(invitaciones: readonly InvitacionEnviada[], reservas: readonly ReservaDeClase[]): PlazaLlenada[] {
  const clave = (x: { sesionId: string; socioId: string }) => JSON.stringify([x.sesionId, x.socioId]);
  const invitacion = new Map<string, InvitacionEnviada>();
  for (const i of invitaciones) {
    const previa = invitacion.get(clave(i));
    if (!previa || Date.parse(i.enviadaEn) < Date.parse(previa.enviadaEn)) invitacion.set(clave(i), i);
  }
  const plazas = new Map<string, PlazaLlenada>();
  for (const r of reservas) {
    const i = invitacion.get(clave(r));
    // Por instante, no por texto: PostgREST da `+00:00` y JavaScript `Z`.
    if (!i || !(Date.parse(r.creadaEn) > Date.parse(i.enviadaEn)) || plazas.has(clave(r))) continue;
    plazas.set(clave(r), { sesionId: r.sesionId, socioId: r.socioId, reservadaEn: r.creadaEn, automatica: i.automatica });
  }
  return [...plazas.values()];
}
