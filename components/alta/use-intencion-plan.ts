'use client';

import { useEffect, useState } from 'react';
import { guardarIntencion, leerIntencion, olvidarIntencion, type IntencionPlan } from '@/lib/alta/intencion-plan';
import { leerEmailOtpPendiente } from '@/lib/auth/otp-pendiente';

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
    // Sin parámetros solo se recupera si se está a medias del código del correo: quien vuelve
    // otro día y pulsa «Empezar gratis» ha elegido gratis.
    const eligeGratis = new URLSearchParams(window.location.search).get('plan') === 'BASE';
    if (eligeGratis || !leerEmailOtpPendiente()) { olvidarIntencion(); return; }
    const t = setTimeout(() => setGuardada(leerIntencion()), 0);
    return () => clearTimeout(t);
  }, [plan, intervalo]);
  return deLaUrl ?? guardada;
}
