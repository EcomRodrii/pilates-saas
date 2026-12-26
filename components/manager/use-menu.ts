'use client';

// Lo que el menú «Más» y «Buscar» enseñan del panel: las secciones de este estudio (las que ha elegido en Módulos), los
// mensajes sin leer y si tiene «Pregúntale a Tentare».

import { useCallback, useMemo } from 'react';
import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { puedeUsarAsistente } from '@/lib/asistente/roles';
import { ErrorGestion, llamar } from '@/lib/gestion/cliente';
import { menuDelEquipo, MENU_DE_SERIE, type GrupoMenu, type MenuDelEstudio } from '@/lib/gestion/menu-panel';
import { useLectura } from '@/lib/gestion/use-lectura';
import { useManager } from './contexto';

async function leer<T>(ruta: string): Promise<T> {
  const res = await llamar(ruta);
  if (res.status === 401) throw new ErrorGestion('sin-sesion');
  if (!res.ok) throw new ErrorGestion('servidor');
  return await res.json() as T;
}
const lista = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Las secciones del panel para esta persona. Hasta que llega lo que ha elegido el estudio (o si no llega), las de serie. */
export function useMenuDelEquipo(): GrupoMenu[] {
  const { sesion, alCaducar } = useManager();
  const enApp = useAppManager();
  const { equipo } = sesion.capacidades;
  const cargar = useCallback(async (): Promise<MenuDelEstudio> => {
    if (!equipo) return MENU_DE_SERIE;
    const l = await leer<Partial<Record<keyof MenuDelEstudio, unknown>>>('/api/layout');
    return { ocultos: lista(l.ocultos), activados: lista(l.activados), orden: lista(l.orden) };
  }, [equipo]);
  const { datos } = useLectura<MenuDelEstudio>({ sesion, que: 'menu', cargar, guardar: true, alCaducar });
  return useMemo(() => (equipo ? menuDelEquipo({ rol: sesion.rol, estudio: datos ?? MENU_DE_SERIE, enApp }) : []), [equipo, sesion.rol, datos, enApp]);
}

/** Conversaciones con algo sin leer para el equipo: es el único aviso de que alguien ha escrito. */
export function useSinLeer(): number {
  const { sesion, alCaducar } = useManager();
  const { equipo } = sesion.capacidades;
  const cargar = useCallback(async () => {
    if (!equipo) return 0;
    const d = await leer<{ conversaciones?: Array<{ sin_leer?: boolean }> }>('/api/mensajeria/conversaciones');
    return (d.conversaciones ?? []).filter((c) => c.sin_leer).length;
  }, [equipo]);
  return useLectura({ sesion, que: 'sin-leer', cargar, alCaducar }).datos ?? 0;
}

/** «Pregúntale a Tentare»: propietaria y gerencia, si está encendido para este estudio. Mientras no se sabe, no se ofrece. */
export function useConAsistente(): boolean {
  const { sesion, alCaducar } = useManager();
  const puede = puedeUsarAsistente(sesion.rol);
  const cargar = useCallback(async () => puede && (await leer<{ disponible?: boolean }>('/api/asistente/saldo?solo=disponible')).disponible === true, [puede]);
  return useLectura({ sesion, que: 'asistente', cargar, guardar: true, alCaducar }).datos === true;
}
