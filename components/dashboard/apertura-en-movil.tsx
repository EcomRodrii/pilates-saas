'use client';

// La tarjeta de la apertura del Inicio, arriba de la puesta en marcha en el móvil: ahí el Inicio es el de Tentare Manager,
// que no la tiene. En el ordenador no se monta (ya está en el Inicio).

import { useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { esMovilDelEquipo } from '@/lib/gestion/direcciones';
import { puedeVerFinanzas, useRol } from '@/lib/permisos';
import { puedeGestionarApertura } from '@/lib/permisos-reglas';

const AperturaEstudio = dynamic(() => import('./apertura-estudio').then((m) => m.AperturaEstudio), { ssr: false });
const sinCambios = () => () => {};

export function AperturaEnMovil() {
  const rol = useRol();
  const enMovil = useSyncExternalStore(sinCambios, () => esMovilDelEquipo(navigator.userAgent), () => false);
  return enMovil && puedeGestionarApertura(rol) ? <AperturaEstudio verEconomia={puedeVerFinanzas(rol)} /> : null;
}
