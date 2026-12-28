'use client';

// El menú que este estudio ha dejado puesto en su panel (módulos ocultos, activados y orden), para que «Más» no ofrezca lo que
// se quitó. `null` mientras no llega: antes eso no se pinta nada, mejor que enseñar algo oculto y quitarlo.

import { useEffect, useState } from 'react';
import { fetchLayout } from '@/lib/api-client';
import { useInterruptorConEspera } from '@/lib/estudio/interruptores-cliente';
import { ocultosDeInicio } from '@/lib/modulos/menu-inicial';
import type { MenuDelEstudio } from '@/lib/modulos/items-del-menu';
import { guardarModoMenu, leerModoMenu, type ModoMenu } from '@/lib/nav-modo';
import type { LayoutConfig } from '@/lib/layout-schema';

export function useMenuDelEstudio(studioId: string): { menu: MenuDelEstudio | null; cambiarModo: (m: ModoMenu) => void } {
  const panelNuevo = useInterruptorConEspera('panelNuevo', studioId);
  const [layout, setLayout] = useState<Partial<LayoutConfig> | null>(null);
  const [modo, setModo] = useState<ModoMenu>(() => (typeof window === 'undefined' ? 'esencial' : leerModoMenu()));

  useEffect(() => {
    let vivo = true;
    // Si no se puede leer, el menú entero: mejor de más que dejar a alguien sin encontrar su trabajo (como el panel).
    fetchLayout().then((l) => { if (vivo) setLayout(l); }).catch(() => { if (vivo) setLayout({}); });
    return () => { vivo = false; };
  }, [studioId]);

  const menu = layout === null || panelNuevo === null ? null : {
    panelNuevo,
    ocultos: new Set(layout.ocultos ?? ocultosDeInicio(null)),
    activados: Array.isArray(layout.activados) ? layout.activados : [],
    modo,
    orden: Array.isArray(layout.orden) ? layout.orden : [],
  };
  return { menu, cambiarModo: (m) => { setModo(m); guardarModoMenu(m); } };
}
