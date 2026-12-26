'use client';

import { useEffect, useMemo, useState } from 'react';
import { fetchLayout } from '@/lib/api-client';
import { useCore } from '@/lib/core-context';
import { useRol } from '@/lib/permisos';
import { usePanelNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { activoEnModulos } from '@/lib/modulos/menu';
import { ESPERAN_EN_MODULOS, empiezaConMenuCorto } from '@/lib/modulos/menu-inicial';

const NADA: readonly string[] = [];

/**
 * Los módulos que un estudio nuevo todavía no ha añadido a su menú, para ofrecérselos cuando toque
 * (lib/inicio/motor.ts). Vacío en los estudios de siempre, para quien no es la propietaria (no podría
 * añadirlos) y mientras no se sabe qué tiene en el menú.
 */
export function useModulosQueEsperan(): readonly string[] {
  const { studio } = useCore();
  const rol = useRol();
  const panelNuevo = usePanelNuevo();
  const toca = panelNuevo && rol === 'PROPIETARIO' && empiezaConMenuCorto(studio);
  const [eleccion, setEleccion] = useState<{ ocultos: string[]; activados: string[] } | null>(null);

  useEffect(() => {
    if (!toca) return;
    let vivo = true;
    const lista = (x: unknown) => (Array.isArray(x) ? x.filter((h): h is string => typeof h === 'string') : []);
    const leer = () => fetchLayout()
      .then(l => { if (vivo) setEleccion({ ocultos: lista(l.ocultos), activados: lista(l.activados) }); })
      .catch(() => {});
    void leer();
    window.addEventListener('tentare-layout-changed', leer);
    return () => { vivo = false; window.removeEventListener('tentare-layout-changed', leer); };
  }, [toca]);

  return useMemo(() => (!toca || !eleccion ? NADA
    : ESPERAN_EN_MODULOS.map(m => m.href).filter(h => !activoEnModulos(h, eleccion))), [toca, eleccion]);
}
