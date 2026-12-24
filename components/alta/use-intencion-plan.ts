'use client';

import { useEffect, useState } from 'react';
import { guardarIntencion, leerIntencion, type IntencionPlan } from '@/lib/alta/intencion-plan';

/**
 * La intención que llega por la URL se recuerda; si la URL ya no la trae (vuelta del correo), se recupera.
 * Se lee en un efecto para no desajustar el HTML del servidor.
 */
export function useIntencionPlan(deLaUrl: IntencionPlan | null): IntencionPlan | null {
  const [guardada, setGuardada] = useState<IntencionPlan | null>(null);
  const plan = deLaUrl?.plan;
  const intervalo = deLaUrl?.intervalo;
  useEffect(() => {
    if (plan && intervalo) { guardarIntencion({ plan, intervalo }); return; }
    const t = setTimeout(() => setGuardada(leerIntencion()), 0);
    return () => clearTimeout(t);
  }, [plan, intervalo]);
  return deLaUrl ?? guardada;
}
