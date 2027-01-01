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

export function modoColaImpagos(env: Record<string, string | undefined> = process.env): ModoCola {
  return modoDe(env.COLA_IMPAGOS);
}

export function modoColaCampanas(env: Record<string, string | undefined> = process.env): ModoCola {
  return modoDe(env.COLA_CAMPANAS);
}

export function modoColaSugerencias(env: Record<string, string | undefined> = process.env): ModoCola {
  return modoDe(env.COLA_SUGERENCIAS);
}

export function modoColaSustituciones(env: Record<string, string | undefined> = process.env): ModoCola {
  return modoDe(env.COLA_SUSTITUCIONES);
}

/** Con todo apagado no se consulta nada: la tabla puede no existir todavía. */
export function colaApagada(env: Record<string, string | undefined> = process.env): boolean {
  return !hayProtegidos(env) && [modoColaValoraciones, modoColaConfirmacion, modoColaAutomatizaciones, modoColaImpagos, modoColaCampanas,
    modoColaSugerencias, modoColaSustituciones].every(m => m(env) === 'off');
}

/**
 * Reparto por estudio: `COLA_ESTUDIOS=<id>@AAAA-MM-DD`, separados por comas. La fecha (de Madrid) es el primer
 * día que ese estudio va por la cola: se pone la de MAÑANA para que hoy no corra por las dos vías. Sin
 * fecha o con otra forma, no cuenta; no hay comodín. Lo usan automatizaciones, impagos, campañas,
 * sugerencias y sustituciones.
 */
export function primerDiaEnCola(
  studioId: string, env: Record<string, string | undefined> = process.env, variable = 'COLA_ESTUDIOS',
): string | null {
  for (const entrada of (env[variable] ?? '').split(',')) {
    const m = /^([^@*\s]+)@(\d{4}-\d{2}-\d{2})$/.exec(entrada.trim());
    if (m && m[1] === studioId) return m[2];
  }
  return null;
}

export function enColaElEstudio(studioId: string, dia: string, env: Record<string, string | undefined> = process.env): boolean {
  const desde = primerDiaEnCola(studioId, env);
  return desde !== null && dia >= desde;
}

/**
 * RETENIDO (`COLA_RETENIDOS=<id>,…`): sus tareas se guardan en la cola y no se ejecutan. Incluye protegido.
 */
export function estaRetenido(studioId: string, env: Record<string, string | undefined> = process.env): boolean {
  return (env.COLA_RETENIDOS ?? '').split(',').map(s => s.trim()).filter(Boolean).includes(studioId);
}

/**
 * PROTEGIDO (`COLA_PROTEGIDOS=<id>@AAAA-MM-DD`, o retenido): desde ese día su trabajo va SIEMPRE por la cola, digan
 * lo que digan los modos. No se «vuelve atrás» a Inngest.
 */
export function estaProtegido(studioId: string, dia: string, env: Record<string, string | undefined> = process.env): boolean {
  if (estaRetenido(studioId, env)) return true;
  const desde = primerDiaEnCola(studioId, env, 'COLA_PROTEGIDOS');
  return desde !== null && dia >= desde;
}

export function vaPorCola(modo: ModoCola, studioId: string, dia: string, env: Record<string, string | undefined> = process.env): boolean {
  return estaProtegido(studioId, dia, env) || (modo === 'on' && enColaElEstudio(studioId, dia, env));
}

export const hayProtegidos = (env: Record<string, string | undefined> = process.env): boolean =>
  Boolean(env.COLA_PROTEGIDOS?.trim() || env.COLA_RETENIDOS?.trim());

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
  ejecutar(carga: Record<string, unknown>, paso: PasoConEspera, intento: number): Promise<unknown>;
  /** La tarea ha muerto y no se reintentará sola: lo que haya que dejar en un estado con salida. */
  alMorir?(carga: Record<string, unknown>): Promise<unknown>;
}

/** Para los flujos que esperan a mitad (`step.sleep`): la tarea se suelta y vuelve cuando toca. */
export type PasoConEspera = Paso & { sleep(id: string, tiempo: number | `${number}${'s' | 'm'}`): Promise<void> };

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
  motivo: 'aplazar' | 'perdido' | 'dormir';
  esperaS: number;
  constructor(motivo: 'aplazar' | 'perdido' | 'dormir', esperaS = 0) { super(motivo); this.motivo = motivo; this.esperaS = esperaS; }
}

const ESPERA_RETENIDA_S = 900;

export async function drenar(
  almacen: Almacen,
  manejadores: Record<string, Manejador>,
  opciones: {
    ahora?: () => number; presupuestoMs?: number; alFallar?: (e: unknown, t: Trabajo, codigo: CodigoError) => void;
    /** Tareas que no se deben ejecutar todavía: se devuelven sin gastar intento. */
    retener?: (t: Trabajo) => boolean;
  } = {},
): Promise<ResumenDrenado> {
  const ahora = opciones.ahora ?? Date.now;
  const empieza = ahora();
  const limite = empieza + (opciones.presupuestoMs ?? PRESUPUESTO_MS);
  let hechosEnTotal = 0;
  const r: ResumenDrenado = { reclamados: 0, completados: 0, reintentos: 0, aplazados: 0, muertos: 0, perdidos: 0, porConciliar: 0, siguienteEnS: null };

  const morir = async (m: Manejador, t: Trabajo) => {
    try { await m.alMorir?.(t.carga); } catch (e) { opciones.alFallar?.(e, t, 'paso_fallido'); }
  };

  for (const [tipo, m] of Object.entries(manejadores)) {
    while (ahora() < limite) {
      const t = await almacen.reclamar(tipo, m.concurrencia, PLAZO_S);
      if (!t) break;
      // No cuenta como reclamada: que una cadena de despertadores no viva solo de retenidas.
      if (opciones.retener?.(t)) {
        await almacen.soltar(t.id, t.ficha, { esperaS: ESPERA_RETENIDA_S, gastaIntento: false, muerto: false, codigo: null });
        r.aplazados++;
        continue;
      }
      r.reclamados++;

      // Se llega aquí cuando el proceso murió una y otra vez sin avanzar: no hubo error que capturar.
      if (t.intentos > m.intentos) {
        opciones.alFallar?.(new Error('sin intentos'), t, 'sin_intentos');
        // Si la ficha ya no es suya (supresión a mitad), la tarea sigue viva: no se avisa de ninguna muerte.
        if (await almacen.soltar(t.id, t.ficha, { esperaS: 0, gastaIntento: true, muerto: true, codigo: 'sin_intentos' })) {
          r.muertos++;
          await morir(m, t);
        } else r.perdidos++;
        continue;
      }

      let hechosAhora = 0;
      const paso: PasoConEspera = {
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
        async sleep(id, tiempo) {
          const ms = typeof tiempo === 'number' ? tiempo : parseInt(tiempo, 10) * (tiempo.endsWith('m') ? 60_000 : 1000);
          const hasta = await paso.run(id, async () => ahora() + ms);
          if (hasta > ahora()) throw new Corte('dormir', Math.ceil((hasta - ahora()) / 1000));
        },
      };

      try {
        // `intento` como el `attempt` de Inngest: 0 la primera vez de ese paso.
        const res = await m.ejecutar(t.carga, paso, t.intentos - 1) as { porConciliar?: number } | undefined;
        if (res?.porConciliar) {
          if (await almacen.soltar(t.id, t.ficha, { esperaS: 0, gastaIntento: false, muerto: true, codigo: 'por_conciliar' })) r.porConciliar++;
          else r.perdidos++;
        } else if (await almacen.completar(t.id, t.ficha)) r.completados++; else r.perdidos++;
      } catch (e) {
        if (e instanceof Corte && e.motivo === 'perdido') { r.perdidos++; continue; }
        if (e instanceof Corte && e.motivo === 'dormir') {
          await almacen.soltar(t.id, t.ficha, { esperaS: e.esperaS, gastaIntento: false, muerto: false, codigo: null });
          r.aplazados++;
          continue;
        }
        if (e instanceof Corte) {
          await almacen.soltar(t.id, t.ficha, { esperaS: 0, gastaIntento: false, muerto: false, codigo: null });
          r.aplazados++;
          break;
        }
        const intentos = hechosAhora > 0 ? 1 : t.intentos;
        const muerto = intentos >= m.intentos;
        opciones.alFallar?.(e, t, 'paso_fallido');
        const soltada = await almacen.soltar(t.id, t.ficha, {
          esperaS: muerto ? 0 : ESPERAS_S[Math.min(intentos, ESPERAS_S.length) - 1],
          gastaIntento: true, muerto, codigo: 'paso_fallido',
        });
        if (!muerto) r.reintentos++;
        else if (soltada) { r.muertos++; await morir(m, t); }
        else r.perdidos++;
      }
    }
  }

  r.siguienteEnS = await almacen.proximoEnS();
  return r;
}
