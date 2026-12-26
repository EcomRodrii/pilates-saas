'use client';

// En el navegador del móvil el panel es Manager: aquí también recupera sus avisos quien cerró sesión con ellos puestos.
// En la app de iOS los reanuda el marco, y de kiosco esto ni se monta (y `recuperarAvisosDelPanel` lo vuelve a mirar).

import { useEffect } from 'react';
import { recuperarAvisosDelPanel } from '@/lib/gestion/avisos-dispositivo';
import { useManager } from './contexto';

export function RecuperarAvisos() {
  const { sesion, sinRed } = useManager();
  const estudio = sinRed ? null : sesion.studioId;
  useEffect(() => { if (estudio) void recuperarAvisosDelPanel(estudio); }, [estudio]);
  return null;
}
