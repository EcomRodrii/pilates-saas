'use client';

// El menú que este estudio ha dejado puesto en su panel (módulos ocultos, activados y orden), para que «Más» no ofrezca lo que
// se quitó. `null` mientras no llega: antes eso no se pinta nada, mejor que enseñar algo oculto y quitarlo.

import { useEffect, useState } from 'react';
import { fetchLayout, olvidarLayout } from '@/lib/api-client';
import { useInterruptorConEspera } from '@/lib/estudio/interruptores-cliente';
import { ocultosDeInicio } from '@/lib/modulos/menu-inicial';
import type { MenuDelEstudio } from '@/lib/modulos/items-del-menu';
import { guardarModoMenu, leerModoMenu, type ModoMenu } from '@/lib/nav-modo';
import { delaSede, lectorDeMenu, type MenuGuardado } from '@/lib/gestion/menu-de-sede';

const leerMenu = lectorDeMenu();
function almacen(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function useMenuDelEstudio(studioId: string): { menu: MenuDelEstudio | null; cambiarModo: (m: ModoMenu) => void } {
  const panelNuevo = useInterruptorConEspera('panelNuevo', studioId);
  const [leido, setLeido] = useState<{ studioId: string; layout: MenuGuardado } | null>(null);
  const [modo, setModo] = useState<ModoMenu>(() => (typeof window === 'undefined' ? 'esencial' : leerModoMenu()));

  useEffect(() => {
    let vivo = true;
    void leerMenu(studioId, { pedir: fetchLayout, olvidar: olvidarLayout, almacen: almacen() })
      .then((l) => { if (vivo) setLeido({ studioId, layout: l }); });
    return () => { vivo = false; };
  }, [studioId]);

  const layout = delaSede(leido, studioId);
  const menu = layout === null || panelNuevo === null ? null : {
    panelNuevo,
    ocultos: new Set(layout.ocultos ?? ocultosDeInicio(null)),
    activados: Array.isArray(layout.activados) ? layout.activados : [],
    modo,
    orden: Array.isArray(layout.orden) ? layout.orden : [],
  };
  return { menu, cambiarModo: (m) => { setModo(m); guardarModoMenu(m); } };
}
