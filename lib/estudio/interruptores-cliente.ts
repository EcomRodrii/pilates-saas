'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { authHeader } from '@/lib/api-client';
import { enTelefono } from '@/lib/gestion/direcciones';
import { MEDIO_PANEL_MOVIL } from '@/lib/panel/panel-movil';
import type { Interruptor } from './interruptores';

// Lo que el servidor dice de los interruptores de ESTE estudio, recordado en la
// pestaña (como las puertas del asistente): sin eso, cada visita a la pantalla
// pintaba la versión apagada y medio segundo después saltaba la encendida, y la
// tabla bajaba bajo el cursor. Se pinta con lo recordado y se vuelve a
// preguntar cuando pasa `VIGENCIA_MS` (el interruptor se cambia en Vercel).
//
// Cualquier respuesta rara o un «no» del servidor = apagado, salvo el diseño
// vigente del panel (`DISENO_VIGENTE`, abajo). Un fallo de red no borra lo recordado ni se recuerda.

// El diseño vigente del panel, encendido para todos. Sin respuesta del servidor (token caducado, mala red) salía el antiguo: ahora manda
// lo vigente, y solo un «apagado» que el servidor diga de verdad lo quita. En un teléfono ni siquiera se espera a la respuesta, porque el
// marco es el de Tentare Manager (`lib/gestion/direcciones.ts`). El alta va aparte: allí «no se sabe» sigue siendo «apagado».
const DISENO_VIGENTE: ReadonlySet<Interruptor> = new Set(['panelNuevo', 'shellNuevo', 'miWebNueva', 'miWebShopify', 'inicioAdaptativo']);
const enSuTelefono = (nombre: Interruptor): boolean => DISENO_VIGENTE.has(nombre) && enTelefono();
const valorDe = (g: Guardado, nombre: Interruptor): boolean => typeof g.d[nombre] === 'boolean' ? g.d[nombre] === true : enSuTelefono(nombre);

type Valores = Partial<Record<Interruptor, boolean>>;
interface Guardado { d: Valores; t: number }

const CLAVE = (studioId: string) => `tentare-interruptores:${studioId}`;
const VIGENCIA_MS = 30 * 60_000;

const memoria = new Map<string, Guardado>();
const enCurso = new Set<string>();
/**
 * Estudios por los que ya se preguntó en esta carga de la página y la pregunta
 * terminó (con respuesta, con un «no» o sin red): a partir de aquí ya no se
 * espera, se decide.
 */
const respondidos = new Set<string>();
const oyentes = new Set<() => void>();
const avisar = () => { for (const f of oyentes) f(); };

function leerGuardado(studioId: string): Guardado | null {
  const m = memoria.get(studioId);
  if (m) return m;
  try {
    // Primero lo recordado entre visitas (localStorage): el panel se pinta ya con lo último que dijo el servidor y se revalida detrás, en vez
    // de enseñar un instante el panel antiguo cada vez que se abre una pestaña nueva (24-nov-2026). Después, lo de la pestaña.
    const v = JSON.parse(localStorage.getItem(CLAVE(studioId)) ?? sessionStorage.getItem(CLAVE(studioId)) ?? 'null') as Guardado | null;
    if (v && typeof v.t === 'number' && v.d && typeof v.d === 'object') {
      memoria.set(studioId, v);
      return v;
    }
  } catch { /* sin almacenamiento: se pregunta */ }
  return null;
}

function guardar(studioId: string, d: Valores | null) {
  if (d) {
    const g = { d, t: Date.now() };
    memoria.set(studioId, g);
    try { localStorage.setItem(CLAVE(studioId), JSON.stringify(g)); } catch { /* solo en memoria */ }
    try { sessionStorage.setItem(CLAVE(studioId), JSON.stringify(g)); } catch { /* solo en memoria */ }
  } else {
    memoria.delete(studioId);
    try { localStorage.removeItem(CLAVE(studioId)); } catch { /* nada que borrar */ }
    try { sessionStorage.removeItem(CLAVE(studioId)); } catch { /* nada que borrar */ }
  }
  avisar();
}

/**
 * Una respuesta que no vale (401, 500, JSON roto) es un «no» para casi todo. Pero si el servidor había apagado la forma
 * del teléfono, no la vuelve a encender un fallo: se deja lo recordado como está, y se preguntará en la siguiente carga.
 */
function sinRespuestaValida(studioId: string) {
  if (leerGuardado(studioId)?.d.panelMovil !== false) guardar(studioId, null);
}

function preguntar(studioId: string) {
  if (enCurso.has(studioId)) return;
  enCurso.add(studioId);
  void (async () => {
    try {
      let res: Response;
      try {
        res = await fetch(`/api/estudio/interruptores?estudio=${encodeURIComponent(studioId)}`, { headers: await authHeader() });
      } catch {
        return; // Sin red: ni se recuerda ni se borra lo que hubiera.
      }
      if (!res.ok) { sinRespuestaValida(studioId); return; }
      // Una respuesta que no se entiende es un «no», no un fallo de red.
      const d = (await res.json().catch(() => null)) as unknown;
      // Una respuesta que no nombra `panelMovil` es un «no»: así solo queda sin él lo recordado de antes de que existiera.
      if (d && typeof d === 'object' && !Array.isArray(d)) guardar(studioId, { panelMovil: false, ...(d as Valores) });
      else sinRespuestaValida(studioId);
    } finally {
      enCurso.delete(studioId);
      respondidos.add(studioId);
      avisar();
    }
  })();
}

/** Suscribirse a los interruptores de un estudio y, si no hay nada vigente, preguntar. */
function useSuscripcion(studioId: string | null | undefined) {
  // Estable por estudio: con una función nueva en cada render, React se
  // desuscribiría y volvería a suscribir en cada uno.
  return useCallback((alCambiar: () => void) => {
    oyentes.add(alCambiar);
    if (!studioId) return () => { oyentes.delete(alCambiar); };
    const estrecho = window.matchMedia(MEDIO_PANEL_MOVIL);
    // Lo recordado de antes de existir `panelMovil` no dice nada de él: se vuelve a preguntar en un teléfono (a cualquier
    // ancho: Manager lo espera) y en cuanto la pantalla es estrecha, también si se estrecha con la página ya abierta.
    const preguntarSiFalta = () => {
      const g = leerGuardado(studioId);
      if (g && !('panelMovil' in g.d) && !respondidos.has(studioId) && (estrecho.matches || enTelefono())) preguntar(studioId);
    };
    const g = leerGuardado(studioId);
    if (!g || Date.now() - g.t >= VIGENCIA_MS) preguntar(studioId);
    else preguntarSiFalta();
    estrecho.addEventListener('change', preguntarSiFalta);
    return () => { oyentes.delete(alCambiar); estrecho.removeEventListener('change', preguntarSiFalta); };
  }, [studioId]);
}

export function useInterruptor(nombre: Interruptor, studioId: string | null | undefined): boolean {
  const suscribir = useSuscripcion(studioId);
  const leer = useCallback(() => {
    if (!studioId) return false;
    const g = leerGuardado(studioId);
    return g ? valorDe(g, nombre) : enSuTelefono(nombre) || (respondidos.has(studioId) && DISENO_VIGENTE.has(nombre));
  }, [studioId, nombre]);
  return useSyncExternalStore(suscribir, leer, () => false);
}

/**
 * Como `useInterruptor`, pero con TRES estados: `null` mientras todavía no se
 * sabe (la primera pregunta de esta carga va de camino y no hay nada
 * recordado), y después `true`/`false`.
 *
 * Para lo que sustituye una pantalla ENTERA por otra (la bienvenida nueva del
 * alta frente a la de siempre): con `useInterruptor`, que contesta `false`
 * mientras pregunta, se pintaría un instante la de siempre y saltaría a la
 * nueva. Quien lo use pinta un esqueleto con `null`. Una pregunta que termina
 * mal (sin red, un 401, una respuesta rara) es `false`, o `true` si es el
 * diseño vigente: no se espera para siempre.
 */
export function useInterruptorConEspera(nombre: Interruptor, studioId: string | null | undefined): boolean | null {
  const suscribir = useSuscripcion(studioId);
  const leer = useCallback(() => {
    if (!studioId) return null;
    const g = leerGuardado(studioId);
    // `panelMovil` cambia la pantalla entera del teléfono: ni la nueva ni la de antes hasta que se sepa. Si la pregunta
    // termina sin respuesta manda la nueva, que es la vigente; la de antes solo sale con un «no» del servidor.
    if (nombre === 'panelMovil') {
      if (typeof g?.d.panelMovil === 'boolean') return g.d.panelMovil;
      return respondidos.has(studioId) ? true : null;
    }
    if (g) return valorDe(g, nombre);
    if (enSuTelefono(nombre)) return true;
    return respondidos.has(studioId) ? DISENO_VIGENTE.has(nombre) : null;
  }, [studioId, nombre]);
  return useSyncExternalStore(suscribir, leer, () => null);
}
