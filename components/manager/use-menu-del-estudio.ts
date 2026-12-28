'use client';

// El menú que este estudio ha dejado puesto en su panel (módulos ocultos, activados y orden), para que «Más» no ofrezca lo que
// se quitó. `null` mientras no llega: antes eso no se pinta nada, mejor que enseñar algo oculto y quitarlo.

import { useEffect, useState } from 'react';
import { fetchLayout, olvidarLayout } from '@/lib/api-client';
import { useInterruptorConEspera } from '@/lib/estudio/interruptores-cliente';
import { ocultosDeInicio } from '@/lib/modulos/menu-inicial';
import type { MenuDelEstudio } from '@/lib/modulos/items-del-menu';
import { guardarModoMenu, leerModoMenu, type ModoMenu } from '@/lib/nav-modo';
import type { LayoutConfig } from '@/lib/layout-schema';

// De qué sede es el menú que `fetchLayout` guarda en memoria: Manager puede pasar a otra sin recargar la página.
let cacheDe: string | null = null;

// El último menú leído de cada sede, para que un fallo de red no haga reaparecer lo que el estudio ocultó.
const clave = (studioId: string) => `gm-menu:${studioId}`;
function recordar(studioId: string, l: LayoutConfig): void {
  try { localStorage.setItem(clave(studioId), JSON.stringify({ ocultos: l.ocultos, activados: l.activados, orden: l.orden })); } catch { /* sin sitio: se vuelve a pedir */ }
}
function recordado(studioId: string): Partial<LayoutConfig> | null {
  try { return JSON.parse(localStorage.getItem(clave(studioId)) ?? 'null') as Partial<LayoutConfig> | null; } catch { return null; }
}

export function useMenuDelEstudio(studioId: string): { menu: MenuDelEstudio | null; cambiarModo: (m: ModoMenu) => void } {
  const panelNuevo = useInterruptorConEspera('panelNuevo', studioId);
  const [leido, setLeido] = useState<{ studioId: string; layout: Partial<LayoutConfig> } | null>(null);
  const [modo, setModo] = useState<ModoMenu>(() => (typeof window === 'undefined' ? 'esencial' : leerModoMenu()));

  useEffect(() => {
    let vivo = true;
    if (cacheDe !== studioId) { olvidarLayout(); cacheDe = studioId; }
    fetchLayout()
      .then((l) => { if (!vivo) return; recordar(studioId, l); setLeido({ studioId, layout: l }); })
      // Sin lectura: lo último de esta sede; si no hay nada, el menú entero (mejor de más, como el panel).
      .catch(() => { if (vivo) setLeido({ studioId, layout: recordado(studioId) ?? {} }); });
    return () => { vivo = false; };
  }, [studioId]);

  // Lo leído de otra sede no vale mientras llega el de esta.
  const layout = leido?.studioId === studioId ? leido.layout : null;
  const menu = layout === null || panelNuevo === null ? null : {
    panelNuevo,
    ocultos: new Set(layout.ocultos ?? ocultosDeInicio(null)),
    activados: Array.isArray(layout.activados) ? layout.activados : [],
    modo,
    orden: Array.isArray(layout.orden) ? layout.orden : [],
  };
  return { menu, cambiarModo: (m) => { setModo(m); guardarModoMenu(m); } };
}
