'use client';

// ─────────────────────────────────────────────────────────────────────────────
// La guía paso a paso de puesta en marcha: quién la ve y en qué va.
// Qué está hecho lo dicen SIEMPRE los datos del estudio (lib/guia/ruta-puesta-en-marcha.ts);
// los pasos que saltó se guardan en el ESTUDIO (`studios.guia_pasos_saltados`, 2-dic-2026: antes solo
// en este navegador y en otro dispositivo volvían a salir sin revisar), con el navegador como copia
// por si la escritura falla, y saltar nunca da un paso por hecho. Las dos reglas (reserva y cancelación)
// además se dan por revisadas solas si ya no son las de serie (`lib/guia/reglas-tocadas.ts`).
//
// Dos ganchos, como `use-pon-en-marcha.ts`: `useGuiaActiva()` es barato (solo `useCore`,
// para el marco que se pinta en todas las pantallas) y `useGuiaPasoAPaso()` calcula la ruta.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useStudio } from '@/lib/studio-context';
import { useGuiaPasoAPasoActiva } from '@/lib/estudio/panel-nuevo-cliente';
import { calcularOnboarding, datosOnboardingDelEstudio, estudioActivado } from '@/lib/onboarding';
import { rutaPuestaEnMarcha, type RutaPuestaEnMarcha } from '@/lib/guia/ruta-puesta-en-marcha';
import { pasosDeReglasTocados } from '@/lib/guia/reglas-tocadas';
import { useAltaNuevaPropia } from './use-pon-en-marcha';
import type { EstadoAlta } from '@/lib/alta/estado';

/** ¿Es la propietaria de un estudio del alta nueva, con la guía encendida? `null` = se está preguntando. */
export function useGuiaActiva(): { activo: boolean | null; studioId: string | null; estado: EstadoAlta | null | undefined } {
  const alta = useAltaNuevaPropia();
  const guia = useGuiaPasoAPasoActiva();
  return { ...alta, activo: alta.activo === null ? null : alta.activo && guia };
}

// ── Los pasos saltados, en este navegador ───────────────────────────────────

const clave = (studioId: string) => `tentare-guia-saltados:${studioId}`;
const oyentes = new Set<() => void>();
const cache = new Map<string, string>();

function leer(studioId: string): string {
  const c = cache.get(studioId);
  if (c !== undefined) return c;
  let v = '[]';
  try { v = localStorage.getItem(clave(studioId)) ?? '[]'; } catch { /* sin almacenamiento */ }
  cache.set(studioId, v);
  return v;
}

function parse(crudo: string): string[] {
  try {
    const v = JSON.parse(crudo) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  } catch { return []; }
}

export function saltarPaso(studioId: string, id: string): void {
  const actuales = parse(leer(studioId));
  if (actuales.includes(id)) return;
  const nuevo = JSON.stringify([...actuales, id]);
  cache.set(studioId, nuevo);
  try { localStorage.setItem(clave(studioId), nuevo); } catch { /* solo en memoria */ }
  for (const f of oyentes) f();
}

function useSaltados(studioId: string | null): string[] {
  const suscribir = useCallback((f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, []);
  const crudo = useSyncExternalStore(suscribir, () => (studioId ? leer(studioId) : '[]'), () => '[]');
  return useMemo(() => parse(crudo), [crudo]);
}

// ── La ruta ──────────────────────────────────────────────────────────────────

export interface GuiaPasoAPaso {
  activo: boolean | null;
  studioId: string | null;
  estado: EstadoAlta | null | undefined;
  /** `null` mientras falta algo para calcularla (el estudio, los datos o el servidor). */
  ruta: RutaPuestaEnMarcha | null;
  ocultada: boolean;
  saltar: (id: string) => void;
}

export function useGuiaPasoAPaso(): GuiaPasoAPaso {
  const base = useGuiaActiva();
  const ruta = useRutaDelEstudio(base.activo === true, base.studioId, base.estado);
  return { ...base, ...ruta };
}

/**
 * La ruta de puesta en marcha de CUALQUIER estudio: la usan la guía (solo los del alta nueva) y el
 * Inicio adaptativo (todos). `estado` es lo que sabe el servidor del alta; `null` = este estudio no
 * lo tiene y deciden los datos del panel; `undefined` = aún se está preguntando.
 */
export function useRutaDelEstudio(habilitada: boolean, studioId: string | null, estado: EstadoAlta | null | undefined) {
  const {
    studio, instructores, tiposClase, sesiones, socios, reservas,
    salas, planesTarifa, suscripciones, automationRules, bannersPortal, dataLoaded, datosIncompletos, updateStudio,
  } = useStudio();
  const enEsteNavegador = useSaltados(studioId);
  const delEstudio = studio?.guiaPasosSaltados;
  const tocadas = useMemo(() => pasosDeReglasTocados(studio), [studio]);
  const saltados = useMemo(
    () => [...new Set([...(delEstudio ?? []), ...enEsteNavegador, ...tocadas])],
    [delEstudio, enEsteNavegador, tocadas],
  );

  const ruta = useMemo(() => {
    // Con la carga a medias una lista vacía no quiere decir «no lo tiene», y sin la
    // respuesta del servidor (`undefined`) mejor esperar que marcar mal.
    if (!habilitada || !studio || !dataLoaded || datosIncompletos.length > 0 || estado === undefined) return null;
    const datos = datosOnboardingDelEstudio({
      studio, instructores, tiposClase, sesiones, socios, reservas,
      salas, planesTarifa, suscripciones, automationRules, bannersPortal,
    });
    const hecho = new Map(calcularOnboarding(datos).categorias.flatMap(c => c.pasos).map(p => [p.id, p.done]));
    const e = estado;
    return rutaPuestaEnMarcha({
      // Hitos de arranque: existen de verdad si estás dentro con tu estudio y tiene nombre y dirección.
      cuenta: true,
      estudioCreado: !!studio.id,
      datosBasicos: !!studio.nombre?.trim() && !!studio.direccion?.trim(),
      // Los datos que ya sabe el panel: nada se marca por un clic.
      estudio: hecho.get('estudio') === true,
      salas: hecho.get('salas') === true,
      instructoras: hecho.get('instructor') === true,
      tipos: hecho.get('clase') === true,
      // «Hay clase reservable» es el sí del servidor; haber programado alguna basta para el paso.
      horario: hecho.get('horario') === true || e?.claseReservable === true,
      tarifas: hecho.get('bonos') === true,
      cobros: hecho.get('stripe') === true,
      alumnas: datos.numSocios > 0 || e?.alumnas === true,
      marca: hecho.get('marca') === true,
      primeraReserva: estudioActivado(datos) || e?.primeraReserva === true,
      saltados,
    });
  }, [habilitada, estado, studio, instructores, tiposClase, sesiones, socios, reservas, salas, planesTarifa,
    suscripciones, automationRules, bannersPortal, dataLoaded, datosIncompletos, saltados]);

  const ultimos = useRef<string[]>([]);
  useEffect(() => { ultimos.current = delEstudio ?? []; }, [delEstudio]);
  // Cada marca va a la copia del navegador (al momento) y al estudio (se confirma con el servidor).
  const saltar = useCallback((id: string) => {
    if (!studioId) return;
    saltarPaso(studioId, id);
    // Una × que marca dos pasos llama dos veces seguidas: la lista sale de la ref, no del render.
    const previos = ultimos.current;
    if (previos.includes(id)) return;
    ultimos.current = [...previos, id].slice(0, 20);
    void updateStudio({ guiaPasosSaltados: ultimos.current });
  }, [studioId, updateStudio]);
  return { ruta, ocultada: !!studio?.onboardingDescartadoEn, saltar };
}
