'use client';

// Tentare Manager: una lectura del servidor que se ve al instante con lo último guardado y se pone al día
// en cuanto hay red. Guardar en el dispositivo se PIDE (`guardar: true`), y solo para lo que lo permite
// `cache-lectura.ts`: la agenda sí, nada con nombres de clientas. Por defecto no se guarda: olvidarse del
// flag deja una pantalla sin copia offline, nunca nombres de clientas en un móvil compartido.
//
// - Al abrir: lo leído hace un momento (en memoria, solo con la app abierta) o la copia guardada, y a la vez la lectura de verdad.
// - Sin red: se queda la copia y `error: 'sin-red'`, para decir desde cuándo es.
// - Vuelve a leer al volver a la app y al recuperar la red. Nunca pinta una respuesta vieja encima de una nueva.

import { useCallback, useEffect, useRef, useState } from 'react';
import { claveCache, guardarCache, leerCache, reciente, recordar } from '@/lib/gestion/cache-lectura';
import { ErrorGestion, type SesionGestion } from '@/lib/gestion/cliente';

function almacen(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}

export interface Lectura<T> {
  datos: T | null;
  /** Cuándo se leyó lo que se ve (para «sin conexión · datos de las 10:42»). */
  leidoEn: number | null;
  cargando: boolean;
  error: 'sin-red' | 'servidor' | null;
  refrescar: () => Promise<void>;
}

export function useLectura<T>({ sesion, que, cargar, guardar = false, alCaducar }: {
  sesion: SesionGestion;
  /** Qué se lee: parte de la clave de la copia (`agenda:2026-12-21`). */
  que: string;
  cargar: () => Promise<T>;
  /** Solo lecturas sin datos de clientas (ver `cache-lectura.ts`). */
  guardar?: boolean;
  alCaducar: () => void;
}): Lectura<T> {
  // Con el rol: quien pasa de gerencia a instructora no ve, sin red, la agenda de todo el estudio.
  const clave = claveCache(sesion.userId, sesion.studioId, `${sesion.rol}:${que}`);
  // La caducidad de la copia se mide en días: con la hora a la que se abrió la pantalla basta.
  const [abiertaEn] = useState(() => Date.now());
  const desdeCopia = (k: string) => {
    const copia = reciente<T>(k, abiertaEn) ?? (guardar ? leerCache<T>(almacen(), k, abiertaEn) : null);
    return { clave: k, datos: copia?.datos ?? null, leidoEn: copia?.en ?? null, cargando: true, error: null };
  };
  const [estado, setEstado] = useState<Omit<Lectura<T>, 'refrescar'> & { clave: string }>(() => desdeCopia(clave));
  // Al cambiar de día o de semana, lo de antes no vale ni un instante.
  if (estado.clave !== clave) setEstado(desdeCopia(clave));

  const turno = useRef(0);
  const refrescar = useCallback(async () => {
    // Sin «cargando» al refrescar: lo que hay se queda a la vista hasta que llega lo nuevo.
    const mio = ++turno.current;
    try {
      const datos = await cargar();
      if (mio !== turno.current) return;
      const ahora = Date.now();
      recordar(clave, datos, ahora);
      if (guardar) guardarCache(almacen(), clave, datos, ahora);
      setEstado({ clave, datos, leidoEn: ahora, cargando: false, error: null });
    } catch (e) {
      if (mio !== turno.current) return;
      if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
      const error = e instanceof ErrorGestion && e.tipo === 'sin-red' ? 'sin-red' : 'servidor';
      setEstado((s) => ({ ...s, cargando: false, error }));
    }
  }, [cargar, clave, guardar, alCaducar]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Lectura de la red: el estado llega después del `await`.
    void refrescar();
    const alVolver = () => { if (document.visibilityState === 'visible') void refrescar(); };
    const conRed = () => { void refrescar(); };
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener('online', conRed);
    return () => {
      // Lo que quede por llegar ya no es de nadie: al salir o cambiar de sede no puede volver a guardarse.
      turno.current += 1;
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener('online', conRed);
    };
  }, [refrescar]);

  const { clave: _clave, ...resto } = estado;
  return { ...resto, refrescar };
}
