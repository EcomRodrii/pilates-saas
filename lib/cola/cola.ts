// Cola interna para que Inngest solo dé el «despierta»: la carga, los resultados de
// cada paso, los reintentos y la idempotencia viven en Supabase. A Inngest solo
// vuelven números y códigos de error de una lista cerrada.
// Diseño, equivalencia y corte: docs/cola-interna-inngest.md.

export const EVENTO_TICK = 'cola/tick';

/** Despertadores sin datos: lo único que Inngest recibe de la cola. */
export const ticks = (n: number) => Array.from({ length: n }, () => ({ name: EVENTO_TICK, data: {} }));

/** `on`: se encola aquí. `drenar`: vuelve el camino de Inngest y se vacía lo encolado. Cualquier otra cosa: apagada. */
export type ModoCola = 'off' | 'on' | 'drenar';
const modoDe = (v: string | undefined): ModoCola => (v?.trim() === 'on' ? 'on' : v?.trim() === 'drenar' ? 'drenar' : 'off');

export function modoColaValoraciones(env: Record<string, string | undefined> = process.env): ModoCola {
  return modoDe(env.COLA_VALORACIONES);
}

/** Un interruptor por flujo: encender valoraciones no mueve las reservas. */
export function modoColaConfirmacion(env: Record<string, string | undefined> = process.env): ModoCola {
  return modoDe(env.COLA_CONFIRMACION);
}

export function modoColaAutomatizaciones(env: Record<string, string | undefined> = process.env): ModoCola {
  return modoDe(env.COLA_AUTOMATIZACIONES);
}

/**
 * Reparto por estudio: `COLA_ESTUDIOS=<id>@AAAA-MM-DD`, separados por comas. La fecha (de Madrid) es el primer
 * día que ese estudio va por la cola: se pone la de MAÑANA para que hoy no corra por las dos vías. Sin
 * fecha o con otra forma, no cuenta; no hay comodín. Hoy lo usa solo automatizaciones.
 */
export function primerDiaEnCola(studioId: string, env: Record<string, string | undefined> = process.env): string | null {
  for (const entrada of (env.COLA_ESTUDIOS ?? '').split(',')) {
    const m = /^([^@*\s]+)@(\d{4}-\d{2}-\d{2})$/.exec(entrada.trim());
    if (m && m[1] === studioId) return m[2];
  }
  return null;
}

export function enColaElEstudio(studioId: string, dia: string, env: Record<string, string | undefined> = process.env): boolean {
  const desde = primerDiaEnCola(studioId, env);
  return desde !== null && dia >= desde;
}

/** Lo que un flujo usa de `step` de Inngest. */
export type Paso = { run<T>(id: string, fn: () => Promise<T>): Promise<T> };

export interface Trabajo {
  id: string;
  tipo: string;
  carga: Record<string, unknown>;
  /** Resultado de cada paso ya hecho, envuelto en `{ v }` para distinguir «no devolvió nada» de «sin hacer». */
  pasos: Record<string, { v?: unknown }>;
  /** Reclamaciones seguidas sin terminar ningún paso, contando esta. */
  intentos: number;
  /** Cambia en cada reclamación: quien perdió su plazo ya no puede escribir. */
  ficha: string;
}

/** `por_conciliar`: terminó, pero algún efecto no consta. La tarea se conserva con sus pasos. */
export type CodigoError = 'paso_fallido' | 'sin_intentos' | 'por_conciliar';

export interface Almacen {
  /** `false` si ya había uno vivo (pendiente o en curso) con la misma clave. */
  encolar(tipo: string, clave: string, carga: Record<string, unknown>): Promise<boolean>;
  /** El siguiente listo (o con el plazo vencido), sin pasar de `concurrencia` en curso. */
  reclamar(tipo: string, concurrencia: number, plazoS: number): Promise<Trabajo | null>;
  guardarPaso(id: string, ficha: string, paso: string, valor: { v?: unknown }, plazoS: number): Promise<boolean>;
  completar(id: string, ficha: string): Promise<boolean>;
  /** Devuelve el trabajo: a reintentar, aplazado sin gastar intento, o muerto. */
  soltar(id: string, ficha: string, como: { esperaS: number; gastaIntento: boolean; muerto: boolean; codigo: CodigoError | null }): Promise<boolean>;
  /** Segundos hasta el próximo trabajo que se podrá reclamar; `null` si no queda ninguno vivo. */
  proximoEnS(): Promise<number | null>;
}

export interface Manejador {
  concurrencia: number;
  /** El primer intento más los reintentos. */
  intentos: number;
  /** Para pasos largos: pasado este tiempo de invocación, se dejan para la siguiente, que les da los 300 s enteros. */
  arranqueMaxMs?: number;
  ejecutar(carga: Record<string, unknown>, paso: Paso): Promise<unknown>;
}

export interface ResumenDrenado {
  reclamados: number; completados: number; reintentos: number;
  aplazados: number; muertos: number; perdidos: number; porConciliar: number;
  siguienteEnS: number | null;
}

/** Mayor que la duración máxima de la función que drena (300 s): no hay dos vivas a la vez sobre un trabajo. */
export const PLAZO_S = 600;
const PRESUPUESTO_MS = 200_000;
const ESPERAS_S = [30, 120, 600];

class Corte extends Error {
  motivo: 'aplazar' | 'perdido';
  constructor(motivo: 'aplazar' | 'perdido') { super(motivo); this.motivo = motivo; }
}

export async function drenar(
  almacen: Almacen,
  manejadores: Record<string, Manejador>,
  opciones: { ahora?: () => number; presupuestoMs?: number; alFallar?: (e: unknown, t: Trabajo, codigo: CodigoError) => void } = {},
): Promise<ResumenDrenado> {
  const ahora = opciones.ahora ?? Date.now;
  const empieza = ahora();
  const limite = empieza + (opciones.presupuestoMs ?? PRESUPUESTO_MS);
  let hechosEnTotal = 0;
  const r: ResumenDrenado = { reclamados: 0, completados: 0, reintentos: 0, aplazados: 0, muertos: 0, perdidos: 0, porConciliar: 0, siguienteEnS: null };

  for (const [tipo, m] of Object.entries(manejadores)) {
    while (ahora() < limite) {
      const t = await almacen.reclamar(tipo, m.concurrencia, PLAZO_S);
      if (!t) break;
      r.reclamados++;

      // Se llega aquí cuando el proceso murió una y otra vez sin avanzar: no hubo error que capturar.
      if (t.intentos > m.intentos) {
        opciones.alFallar?.(new Error('sin intentos'), t, 'sin_intentos');
        await almacen.soltar(t.id, t.ficha, { esperaS: 0, gastaIntento: true, muerto: true, codigo: 'sin_intentos' });
        r.muertos++;
        continue;
      }

      let hechosAhora = 0;
      const paso: Paso = {
        async run<T>(id: string, fn: () => Promise<T>): Promise<T> {
          const previo = t.pasos[id];
          if (previo) return previo.v as T;
          // Al menos un paso nuevo por reclamación, para que siempre avance.
          if (hechosAhora > 0 && ahora() >= limite) throw new Corte('aplazar');
          if (m.arranqueMaxMs !== undefined && hechosEnTotal > 0 && ahora() - empieza >= m.arranqueMaxMs) throw new Corte('aplazar');
          const v = await fn();
          // Ida y vuelta por JSON: un paso repetido devuelve lo mismo que la primera vez, como en Inngest.
          const guardado = { v: v === undefined ? undefined : JSON.parse(JSON.stringify(v)) };
          if (!(await almacen.guardarPaso(t.id, t.ficha, id, guardado, PLAZO_S))) throw new Corte('perdido');
          t.pasos[id] = guardado;
          hechosAhora++;
          hechosEnTotal++;
          return guardado.v as T;
        },
      };

      try {
        const res = await m.ejecutar(t.carga, paso) as { porConciliar?: number } | undefined;
        if (res?.porConciliar) {
          if (await almacen.soltar(t.id, t.ficha, { esperaS: 0, gastaIntento: false, muerto: true, codigo: 'por_conciliar' })) r.porConciliar++;
          else r.perdidos++;
        } else if (await almacen.completar(t.id, t.ficha)) r.completados++; else r.perdidos++;
      } catch (e) {
        if (e instanceof Corte && e.motivo === 'perdido') { r.perdidos++; continue; }
        if (e instanceof Corte) {
          await almacen.soltar(t.id, t.ficha, { esperaS: 0, gastaIntento: false, muerto: false, codigo: null });
          r.aplazados++;
          break;
        }
        const intentos = hechosAhora > 0 ? 1 : t.intentos;
        const muerto = intentos >= m.intentos;
        opciones.alFallar?.(e, t, 'paso_fallido');
        await almacen.soltar(t.id, t.ficha, {
          esperaS: muerto ? 0 : ESPERAS_S[Math.min(intentos, ESPERAS_S.length) - 1],
          gastaIntento: true, muerto, codigo: 'paso_fallido',
        });
        if (muerto) r.muertos++; else r.reintentos++;
      }
    }
  }

  r.siguienteEnS = await almacen.proximoEnS();
  return r;
}
