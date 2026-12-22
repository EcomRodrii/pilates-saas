'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ViewState } from '@/lib/student/tipos';
import { useOnline } from '@/lib/student/useOnline';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { memoriaVistas } from '@/lib/student/memoria-vistas';
import { personaEnElDispositivo } from '@/lib/student/persona-dispositivo';
import { sinPermiso } from '@/lib/student/cambio-de-persona';
import { useEpocaDePersona } from '@/lib/student/useEpocaDePersona';

// `hooks/useAsync.ts` del paquete: carga datos y deriva los cinco estados de
// vista (loading / ready / empty / error / offline) que usan TODAS las listas.
//
// Tres diferencias con el fichero del paquete:
//
// 1. Sin `useDemoState`. El paquete permite forzar el estado con `?state=…`
//    para revisar el diseño. El handoff (§K.8) dice que se elimine o se gatee
//    en producción, y aquí simplemente no existe: un parámetro de URL capaz de
//    fingir «error» o «vacío» en la app de una alumna es una vía para
//    confundirla, no una función.
//
// 2. `fn` va en las dependencias de verdad, no silenciada con un
//    `eslint-disable`. El del paquete depende solo de un contador, así que si
//    la función cambia —por ejemplo porque cambia el día seleccionado— NO
//    recarga. Aquí la pantalla envuelve su `fn` en `useCallback` y esto la
//    respeta; es lo que hace que cambiar de día en el horario traiga las clases
//    de ese día.
//
// 3. Sin `setState` dentro del efecto antes del `await`: el lint de este repo
//    (React Compiler) lo rechaza, y con razón — provoca un render en cascada.
//    El `loading` inicial ya es el estado de partida, y en las recargas se pone
//    justo antes de disparar la petición, fuera del cuerpo del efecto.
//
// Y una opcional, `clave` (15-sep-2026): con ella, lo último que se cargó para
// esa clave se pinta AL MOMENTO al volver a la pantalla y se refresca por detrás
// (stale-while-revalidate). Sin ella, todo como antes. Medido en producción:
// cambiar de pestaña en la app de la instructora volvía a enseñar el esqueleto
// y a pedirlo todo, 1-2 s por pantalla ya vista. Solo para pantallas de LECTURA:
// una que edita sobre sus datos no debe arrancar de una copia.
// ⚠️ Lo guardado vive en memoria (se va al recargar) y es POR PERSONA: la clave
// lleva la identidad de la sesión del dispositivo (lib/student/memoria-vistas.ts),
// así que otra cuenta en la misma pestaña no ve ni un instante lo de la
// anterior. Además se vacía al cerrar sesión y, por estudio, tras cualquier
// escritura (`invalidarCatalogo`).
//
// Desde el 4-oct-2026 la usan también las pestañas de la alumna (Inicio,
// Reservar, Mis clases, Bonos, Perfil, Avisos): cambiar de pestaña tiene que ser
// instantáneo, como en una app nativa.

let escuchandoSalida = false;

function guardarVista(clave: string, personaAlPedir: string | null, d: unknown): void {
  memoriaVistas.guardar(clave, personaAlPedir, personaEnElDispositivo(), d);
  if (escuchandoSalida) return;
  escuchandoSalida = true;
  supabasePortal.auth.onAuthStateChange((evento) => {
    if (evento === 'SIGNED_OUT') memoriaVistas.olvidarTodo();
  });
}

/** Lo último cargado con esa clave, sin pedir nada (p. ej. el nombre de una alumna ya visto en la bandeja). */
export function vistaGuardada<T>(clave: string): T | null {
  return memoriaVistas.leer<T>(clave, personaEnElDispositivo()) ?? null;
}

/** Para `logout` y los tests: nada de lo guardado vale ya. */
export function olvidarVistasGuardadas(): void {
  memoriaVistas.olvidarTodo();
}

export interface ResultadoAsync<T> {
  data: T | null;
  estado: ViewState;
  reintentar: () => void;
  /** Relanza `fn` SIN pasar por `loading`: si va bien sustituye los datos; si falla, conserva los que había. */
  refrescar: () => Promise<void>;
}

export function useAsync<T>(
  fn: () => Promise<T>,
  vacio: (d: T) => boolean = (d) => Array.isArray(d) && d.length === 0,
  clave?: string,
): ResultadoAsync<T> {
  // Lo guardado se lee UNA vez, al montar, y para la persona del dispositivo.
  // En el servidor no hay nada guardado (ni persona): mismo primer render que
  // al hidratar una carga en frío.
  const [inicial] = useState(() => {
    if (!clave || typeof window === 'undefined') return { hay: false as const };
    const persona = personaEnElDispositivo();
    return memoriaVistas.tiene(clave, persona)
      ? { hay: true as const, valor: memoriaVistas.leer<T>(clave, persona) as T }
      : { hay: false as const };
  });
  const [data, setData] = useState<T | null>(inicial.hay ? inicial.valor : null);
  const [estado, setEstado] = useState<ViewState>(() => {
    if (!inicial.hay) return 'loading';
    return vacio(inicial.valor) ? 'empty' : 'ready';
  });
  const [tick, setTick] = useState(0);
  // Lo cargado con otra cuenta delante no se enseña: se vuelve a pedir.
  const epoca = useEpocaDePersona();
  const [deEpoca, setDeEpoca] = useState(epoca);
  // De qué época son los datos que hay en pantalla.
  const epocaPintada = useRef(epoca);
  const { online } = useOnline();
  // Cada petición lleva su turno, y en pantalla queda la respuesta del turno más alto que ha
  // llegado: con varias en vuelo (el aviso en vivo, la vuelta a la app, el sondeo) una lenta y
  // antigua no pisa a otra más nueva. Un turno nuevo que falla no descarta nada.
  const turno = useRef(0);
  const enPantalla = useRef(0);

  useEffect(() => {
    let vivo = true;
    const persona = personaEnElDispositivo();
    const mio = ++turno.current;
    fn()
      .then((d) => {
        if (!vivo || mio < enPantalla.current || (persona && personaEnElDispositivo() !== persona)) return;
        enPantalla.current = mio;
        if (clave) guardarVista(clave, persona, d);
        epocaPintada.current = epoca;
        setDeEpoca(epoca);
        setData(d);
        setEstado(vacio(d) ? 'empty' : 'ready');
      })
      .catch((e: { status?: number } | null) => {
        if (!vivo || mio <= enPantalla.current || (persona && personaEnElDispositivo() !== persona)) return;
        setDeEpoca(epoca);
        // Lo que hay en pantalla es de otra cuenta: un fallo no puede volver a enseñarlo.
        const deOtra = epocaPintada.current !== epoca;
        epocaPintada.current = epoca;
        if (deOtra || sinPermiso(e?.status)) {
          if (clave && sinPermiso(e?.status)) memoriaVistas.olvidar(clave, persona);
          setData(null);
          setEstado('error');
          return;
        }
        // Con una copia en pantalla, un refresco fallido no la tapa con un error.
        setEstado((e) => (clave && memoriaVistas.tiene(clave, persona) && e !== 'loading' ? e : 'error'));
      });
    return () => { vivo = false; };
    // `vacio` fuera a propósito: casi siempre es una lambda en línea, así que
    // incluirla recargaría en cada render. `fn` sí entra: es lo que cambia
    // cuando cambia el día o el filtro, y es lo que tiene que recargar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fn, tick, epoca]);

  const reintentar = useCallback(() => {
    setEstado('loading');
    setTick((t) => t + 1);
  }, []);

  // Para «al volver a la pestaña»: nada de esqueleto ni de re-animación sobre
  // una lista que ya se ve. `vacio` fuera de las deps por el mismo motivo que
  // en el efecto.
  const refrescar = useCallback(async () => {
    const persona = personaEnElDispositivo();
    const mio = ++turno.current;
    try {
      const d = await fn();
      if (mio < enPantalla.current || (persona && personaEnElDispositivo() !== persona)) return;
      enPantalla.current = mio;
      if (clave) guardarVista(clave, persona, d);
      epocaPintada.current = epoca;
      setDeEpoca(epoca);
      setData(d);
      setEstado(vacio(d) ? 'empty' : 'ready');
    } catch (e) {
      // Se conserva lo que había: un refresco fallido no borra la pantalla. Que el servidor diga que no, sí.
      if (sinPermiso((e as { status?: number } | null)?.status)) {
        if (clave) memoriaVistas.olvidar(clave, persona);
        setData(null);
        setEstado('error');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fn, clave, epoca]);

  // ⚠️ El orden importa. Sin red pero CON datos ya cargados, el estado sigue
  // siendo 'ready' y quien avisa es el banner de la cabecera: el diseño (§H)
  // pide que offline se pueda CONSULTAR lo último visto. Solo cuando no hay
  // nada que enseñar se cae a la pantalla de offline.
  const vigente = deEpoca === epoca;
  const visto: ViewState = vigente ? estado : 'loading';
  const final: ViewState = !online && visto !== 'ready' ? 'offline' : visto;

  return { data: vigente ? data : null, estado: final, reintentar, refrescar };
}
