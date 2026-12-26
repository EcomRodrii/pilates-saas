'use client';

import { useEffect, useState } from 'react';
import { useManager } from './contexto';
import { Vacio } from './piezas';
import { ErrorGestion } from '@/lib/gestion/cliente';
import { claveCache, reciente, recordar } from '@/lib/gestion/cache-lectura';

/** La clave de lo que se recuerda mientras la app sigue abierta: de esta persona, en esta sede y con este rol. */
function useClave(que: string): string {
  const { sesion } = useManager();
  return claveCache(sesion.userId, sesion.studioId, `${sesion.rol}:${que}`);
}

/**
 * Lee del servidor y repite al pulsar «Reintentar». Una respuesta atrasada no pisa a la nueva.
 * Con `que`, al volver a la pantalla se ve al momento lo último leído mientras llega lo nuevo. Solo en memoria (nunca en
 * el dispositivo): por eso vale para nombres. Un fallo se dice igual: lo de antes no se da por bueno.
 */
export function useServidor<T>(cargar: () => Promise<T>, que = '') {
  const { alCaducar } = useManager();
  const clave = useClave(que);
  const [estado, setEstado] = useState<{ de: () => Promise<T>; datos?: T; error?: 'sin-red' | 'servidor' } | null>(() => {
    const copia = que ? reciente<T>(clave, Date.now()) : null;
    return copia && { de: cargar, datos: copia.datos };
  });
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    let vivo = true;
    cargar().then(
      (datos) => {
        if (!vivo) return;
        if (que) recordar(clave, datos, Date.now());
        setEstado({ de: cargar, datos });
      },
      (e) => {
        if (!vivo) return;
        if (e instanceof ErrorGestion && e.tipo === 'sin-sesion') { alCaducar(); return; }
        setEstado({ de: cargar, error: e instanceof ErrorGestion && e.tipo === 'sin-red' ? 'sin-red' : 'servidor' });
      },
    );
    return () => { vivo = false; };
  }, [cargar, vuelta, alCaducar, clave, que]);
  return {
    datos: estado?.datos, error: estado?.de === cargar ? estado.error : undefined,
    reintentar: () => { setEstado(null); setVuelta((v) => v + 1); },
    /** Tras guardar: vuelve a leer sin vaciar lo que se ve. */
    recargar: () => setVuelta((v) => v + 1),
  };
}

/** Lo buscado o el filtro puesto sigue ahí al volver de una ficha. Solo en memoria. */
export function useRecordado<T>(que: string, inicial: T): [T, (v: T) => void] {
  const clave = useClave(`filtro:${que}`);
  const [valor, setValor] = useState<T>(() => reciente<T>(clave, Date.now())?.datos ?? inicial);
  return [valor, (v) => { recordar(clave, v, Date.now()); setValor(v); }];
}

export function Fallo({ error, reintentar }: { error: 'sin-red' | 'servidor'; reintentar: () => void }) {
  return (
    <Vacio titulo={error === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargarlo'}>
      <button type="button" className="gm-boton" onClick={reintentar}>Reintentar</button>
    </Vacio>
  );
}
