// Rendimiento · Clientas en riesgo: quién ha dejado de venir o viene mucho menos,
// con una regla que se puede explicar en una frase (decisión del fundador, 21-dic-2026):
//
//   · ALTO  — lleva 3 semanas o más sin venir, o su plan vence en 7 días o menos
//             viniendo menos de la mitad que antes.
//   · MEDIO — viene menos de la mitad que antes.
//
// «Antes» son las 8 semanas anteriores a las últimas 4. Cada clienta sale con su
// «¿Por qué?» (`porQue`): los hechos, nunca una puntuación.
//
// Lo que la regla NO hace, para no señalar a quien no toca:
//   · Cuenta por el día de la CLASE, no por el día en que se reservó: con una plaza
//     fija las reservas se crean todas de golpe.
//   · Una clase en la que nadie pasó lista (lib/asistencia/sin-comprobar.ts) no es
//     una falta: cuenta como que pudo venir.
//   · Los días de «Cierre del centro» y los que tuvo la cuota en pausa no cuentan
//     como ausencia ni como ritmo: no podía venir.
//   · Tampoco los que pasó sin plan antes de volver a comprar (fundador, 22-dic-2026):
//     quien vuelve tras meses fuera no «lleva 165 días sin venir». A quien sigue sin
//     plan sí se le cuentan: esa es justo la que se está yendo.
//   · Si el estudio no está pasando lista, no hay lista: sin asistencias
//     registradas, todas parecerían haber dejado de venir.
//
// No escribe a nadie. Puro, sin `@/`: se prueba con `node --test`.
import type { TipoPlan } from '../types.ts';
import { diasEntre, type EstadoClienta } from '../clientas/estado.ts';
import { fechaCorta } from '../clientas/textos.ts';
import { masDias } from '../utils.ts';

export const DIAS_SIN_VENIR_ALTO = 21;
export const DIAS_RENOVACION_CERCA = 7;
/** Las últimas 4 semanas se comparan con las 8 anteriores. */
export const DIAS_AHORA = 28;
export const DIAS_ANTES = 56;
/** Sin 4 visitas en 4 semanas abiertas no hay un «antes» con el que comparar. */
const MIN_VISITAS_ANTES = 4;
const MIN_DIAS_ANTES = 28;
/** Con menos de 2 semanas abiertas, el «ahora» no dice nada. */
const MIN_DIAS_AHORA = 14;

export type NivelRiesgo = 'ALTO' | 'MEDIO';

/** A quién se mira. Las demás no están en riesgo: de prueba, pausadas, de baja, o ya hace más de 60 días. */
const ESTADOS_QUE_SE_MIRAN: ReadonlySet<EstadoClienta> = new Set(['ACTIVA', 'SIN_RENOVAR']);

/** Una clase suya ya pasada. `comprobada`: vino. `false`: nadie pasó lista, así que pudo venir. */
export interface ClasePasada {
  dia: string;
  comprobada: boolean;
}

/** Un plan que hoy le deja reservar. */
export interface PlanVigente {
  tipo: TipoPlan;
  /** 'YYYY-MM-DD', o null si no vence. */
  fin: string | null;
  bajaAlVencer: boolean;
}

export interface EntradaRiesgo {
  estado: EstadoClienta;
  /** Todas las fechas, 'YYYY-MM-DD' en el calendario del estudio. */
  ultimaAsistencia: string | null;
  primeraReserva: string | null;
  primeraCompra: string | null;
  /** Las suyas de las últimas 12 semanas. */
  clases: readonly ClasePasada[];
  /** Su próxima clase reservada. */
  proximaClase: string | null;
  planes: readonly PlanVigente[];
  /** Los días que tuvo la cuota en pausa o congelada. */
  enPausa: ReadonlySet<string>;
  /** Todos sus planes, también los pasados. `fin` incluido; null = sin fecha de fin. */
  historialPlanes: readonly { inicio: string; fin: string | null }[];
}

export interface ContextoRiesgo {
  hoy: string;
  /** Primera asistencia registrada en el estudio dentro de las 12 semanas: antes no hay datos. */
  registroDesde: string;
  /** Los días de cierre del estudio. */
  cerrados: ReadonlySet<string>;
}

export interface Riesgo {
  nivel: NivelRiesgo;
  porQue: string[];
  /** Días abiertos sin venir. null = no se sabe desde cuándo. */
  diasSinVenir: number | null;
  /** Visitas de las últimas 4 semanas y las que tocarían a su ritmo de antes. null = sin un «antes» fiable. */
  ritmo: { ahora: number; antes: number } | null;
  /** Cuándo vence su plan, si es en 7 días o menos. */
  vence: string | null;
}

const maxDia = (...dias: (string | null)[]): string | null => dias.reduce((m, d) => (d && (!m || d > m) ? d : m), null);

/** Todos los días de unos cierres o pausas (`hasta` incluido), cada uno una vez aunque dos se pisen. */
export function diasDe(cierres: readonly { desde: string; hasta: string }[], desde: string, hasta: string): Set<string> {
  const dias = new Set<string>();
  for (const c of cierres) {
    const fin = c.hasta < hasta ? c.hasta : hasta;
    for (let d = c.desde > desde ? c.desde : desde; d <= fin; d = masDias(d, 1)) dias.add(d);
  }
  return dias;
}

/**
 * Los días que pasó sin plan entre uno y el siguiente. Un hueco empieza cuando acabó
 * el plan anterior o en su última clase, lo que sea más tarde: si seguía viniendo, no
 * estaba fuera. El hueco de ahora, sin otra compra detrás, no sale.
 */
export function diasSinPlan(planes: EntradaRiesgo['historialPlanes'], clases: readonly string[], hoy: string): Set<string> {
  const huecos: { desde: string; hasta: string }[] = [];
  let cubierto: string | null = null;
  for (const p of [...planes].sort((a, b) => a.inicio.localeCompare(b.inicio))) {
    const desde = maxDia(cubierto, ...clases.filter(d => d < p.inicio));
    if (desde) huecos.push({ desde: masDias(desde, 1), hasta: masDias(p.inicio, -1) });
    if (p.fin === null) break;
    cubierto = maxDia(cubierto, p.fin);
  }
  return diasDe(huecos, '', hoy);
}

/** Días abiertos entre `desde` (excluido) y `hasta` (incluido). */
function diasAbiertos(desde: string, hasta: string, cerrados: ReadonlySet<string>): number {
  let n = diasEntre(desde, hasta);
  for (const d of cerrados) if (d > desde && d <= hasta) n--;
  return Math.max(0, n);
}

const veces = (n: number) => (n === 1 ? '1 vez' : `${n} veces`);

function ausencia(e: EntradaRiesgo, c: ContextoRiesgo): { desde: string; dias: number; tipo: 'vino' | 'sin-comprobar' | 'nunca' } | null {
  // Una clase sin comprobar posterior a la última asistencia: pudo venir, se cuenta desde ahí.
  const ultima = maxDia(e.ultimaAsistencia, ...e.clases.map(x => x.dia));
  const seguro = ultima === e.ultimaAsistencia || e.clases.some(x => x.dia === ultima && x.comprobada);
  if (ultima) return { desde: ultima, dias: diasAbiertos(ultima, c.hoy, c.cerrados), tipo: seguro ? 'vino' : 'sin-comprobar' };
  // Compró y nunca ha venido. Con su primera clase por llegar, aún no ha empezado; si ya
  // tuvo clases y faltó a todas, tener otra reservada (una plaza fija siempre la tiene) no la excusa.
  const sinEmpezar = e.proximaClase !== null && (!e.primeraReserva || e.primeraReserva >= c.hoy);
  if (!e.primeraCompra || sinEmpezar) return null;
  const desde = maxDia(e.primeraCompra, c.registroDesde)!;
  return desde > c.hoy ? null : { desde, dias: diasAbiertos(desde, c.hoy, c.cerrados), tipo: 'nunca' };
}

function ritmo(e: EntradaRiesgo, c: ContextoRiesgo): { ahora: number; antes: number; cae: boolean; sinComprobar: boolean } | null {
  const corte = masDias(c.hoy, -DIAS_AHORA);
  // El «antes» empieza cuando empezó ella, o cuando el estudio empezó a pasar lista.
  const inicio = maxDia(masDias(corte, -DIAS_ANTES), masDias(c.registroDesde, -1), e.primeraReserva && masDias(e.primeraReserva, -1))!;
  const abiertosAntes = inicio < corte ? diasAbiertos(inicio, corte, c.cerrados) : 0;
  const abiertosAhora = diasAbiertos(corte, c.hoy, c.cerrados);
  if (abiertosAntes < MIN_DIAS_ANTES || abiertosAhora < MIN_DIAS_AHORA) return null;

  // «Antes», solo las comprobadas; «ahora», también las dudosas: la duda siempre a su favor.
  const antes = e.clases.filter(x => x.comprobada && x.dia > inicio && x.dia <= corte).length;
  const recientes = e.clases.filter(x => x.dia > corte && x.dia <= c.hoy);
  if (antes < MIN_VISITAS_ANTES) return null;
  return {
    ahora: recientes.length,
    antes: Math.round((antes * abiertosAhora) / abiertosAntes),
    cae: recientes.length * 2 * abiertosAntes < antes * abiertosAhora,
    sinComprobar: recientes.some(x => !x.comprobada),
  };
}

/** El plan que vence en 7 días o menos, si ningún otro la deja seguir reservando después. */
function venceYa(e: EntradaRiesgo, hoy: string): PlanVigente & { fin: string } | null {
  let ultimo: PlanVigente & { fin: string } | null = null;
  for (const p of e.planes) {
    if (!p.fin) return null;
    if (!ultimo || p.fin > ultimo.fin) ultimo = { ...p, fin: p.fin };
  }
  if (!ultimo) return null;
  const dias = diasEntre(hoy, ultimo.fin);
  return dias >= 0 && dias <= DIAS_RENOVACION_CERCA ? ultimo : null;
}

/** El riesgo de una clienta, o null si no lo hay (o no se puede saber). */
export function riesgoDeClienta(e: EntradaRiesgo, contexto: ContextoRiesgo): Riesgo | null {
  if (!ESTADOS_QUE_SE_MIRAN.has(e.estado)) return null;
  const sinPlan = diasSinPlan(e.historialPlanes, [e.ultimaAsistencia ?? '', ...e.clases.map(x => x.dia)].filter(Boolean), contexto.hoy);
  // Para ella, un día en pausa o sin plan es como uno cerrado.
  const c = { ...contexto, cerrados: new Set([...contexto.cerrados, ...e.enPausa, ...sinPlan]) };
  const a = ausencia(e, c);
  const r = ritmo(e, c);
  const plan = venceYa(e, c.hoy);
  const noViene = a !== null && a.dias >= DIAS_SIN_VENIR_ALTO;
  const cae = r?.cae === true;
  if (!noViene && !cae) return null;

  const porQue: string[] = [];
  if (noViene) {
    const fuera = diasEntre(a.desde, c.hoy) - a.dias;
    const causas = ([[sinPlan, 'estuvo sin plan'], [e.enPausa, 'estuvo en pausa'], [contexto.cerrados, 'cerró el estudio']] as const)
      .filter(([dias]) => [...dias].some(d => d > a.desde && d <= c.hoy)).map(([, causa]) => causa);
    const motivo = causas.length > 1 ? `en que ${causas.slice(0, -1).join(', ')} o ${causas.at(-1)}` : `que ${causas[0]}`;
    const sinContar = fuera > 0 ? `, sin contar ${fuera === 1 ? 'el día' : `los ${fuera} días`} ${motivo}` : '';
    const dia = fechaCorta(a.desde, c.hoy);
    porQue.push({
      vino: `Lleva ${a.dias} días sin venir${sinContar}. Su última clase fue el ${dia}.`,
      'sin-comprobar': `Lleva al menos ${a.dias} días sin venir${sinContar}. El ${dia} tenía clase y nadie pasó lista.`,
      nunca: `No consta ninguna asistencia desde el ${dia}: ${a.dias} días${sinContar}.`,
    }[a.tipo]);
  }
  if (cae) {
    porQue.push(`En las últimas 4 semanas ha venido ${r.sinComprobar ? 'como mucho ' : ''}${veces(r.ahora)}; a su ritmo de antes serían unas ${r.antes}.`);
  }
  if (plan) {
    const que = plan.tipo === 'BONO' ? 'Su bono caduca'
      : plan.tipo === 'PUNTUAL' ? 'Su clase suelta caduca'
        : plan.bajaAlVencer ? 'Su cuota vence' : 'Le toca renovar la cuota';
    porQue.push(`${que} el ${fechaCorta(plan.fin, c.hoy)}${plan.tipo === 'MENSUAL' && plan.bajaAlVencer ? ' y ya no se renueva' : ''}.`);
  } else if (e.planes.length === 0) {
    porQue.push('Ahora no tiene ningún plan con el que reservar.');
  }
  if (e.proximaClase) porQue.push(`Tiene una clase reservada el ${fechaCorta(e.proximaClase, c.hoy)}.`);

  return {
    nivel: noViene || plan ? 'ALTO' : 'MEDIO',
    porQue,
    diasSinVenir: a?.dias ?? null,
    ritmo: r && { ahora: r.ahora, antes: r.antes },
    vence: plan?.fin ?? null,
  };
}

/**
 * ¿Está pasando lista el estudio? La primera asistencia registrada de las 12
 * semanas, o null si en las 3 últimas semanas abiertas no hay ninguna.
 */
export function registroDeAsistencia(diasConAsistencia: Iterable<string>, hoy: string, cerrados: ReadonlySet<string>): string | null {
  let primera: string | null = null;
  let ultima: string | null = null;
  for (const d of diasConAsistencia) {
    if (d > hoy) continue;
    if (!primera || d < primera) primera = d;
    if (!ultima || d > ultima) ultima = d;
  }
  return ultima && diasAbiertos(ultima, hoy, cerrados) < DIAS_SIN_VENIR_ALTO ? primera : null;
}

/** ALTO primero; dentro, lo que vence antes y luego quien lleva menos sin venir, que es más fácil que vuelva. */
export function ordenarRiesgo<T extends { socioId: string; riesgo: Riesgo }>(lista: readonly T[]): T[] {
  return [...lista].sort((x, y) => {
    const a = x.riesgo, b = y.riesgo;
    if (a.nivel !== b.nivel) return a.nivel === 'ALTO' ? -1 : 1;
    return (a.vence ?? '9999').localeCompare(b.vence ?? '9999')
      || (a.diasSinVenir ?? Infinity) - (b.diasSinVenir ?? Infinity)
      || x.socioId.localeCompare(y.socioId);
  });
}
