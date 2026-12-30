'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { authHeader } from '@/lib/api-client';
import { paymentsActivo } from '@/lib/payments/estudios';

export const EVENTO_MODO_PRUEBA = 'tentare:modo-prueba';

// Aviso fijo del panel mientras el estudio está en modo de prueba. No se puede cerrar: hay alumnas que no pueden pagar.
export function BannerModoPrueba({ studioId }: { studioId: string | undefined }) {
  const [activo, setActivo] = useState(false);

  useEffect(() => {
    if (!studioId || !paymentsActivo(studioId)) return;
    let vivo = true;
    // Sin poder leerlo se queda lo último que se supo: un fallo de red no esconde el aviso.
    const leer = async () => {
      const r = await fetch('/api/payments/modo-prueba?aviso=1', { headers: await authHeader() }).catch(() => null);
      const d = r?.ok ? await r.json().catch(() => null) : null;
      if (vivo && d) setActivo(d.activo === true);
    };
    const alCambiar = () => void leer();
    alCambiar();
    window.addEventListener(EVENTO_MODO_PRUEBA, alCambiar);
    window.addEventListener('focus', alCambiar);
    return () => {
      vivo = false;
      window.removeEventListener(EVENTO_MODO_PRUEBA, alCambiar);
      window.removeEventListener('focus', alCambiar);
    };
  }, [studioId]);

  if (!activo || !paymentsActivo(studioId)) return null;
  return (
    <div role="status" data-modo-prueba className="sticky top-14 z-30 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-card px-4 py-3 text-sm shadow-sm lg:top-[var(--panel-top)]">
      <p><strong className="font-semibold">Modo de prueba.</strong> No se hace ningún cobro real y tus alumnas no pueden pagar.</p>
      <Link href="/configuracion/payments" className="underline underline-offset-2">Desactivar en Tentare Payments</Link>
    </div>
  );
}
