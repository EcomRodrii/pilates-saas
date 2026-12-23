'use client';

import { useAppManager } from '@/components/app-manager/RaizAppManager';
import { SuscripcionVista } from '@/components/billing/suscripcion-vista';

// Plan de Tentare, dentro de Configuración (como «Plan» en la Configuración de Shopify). La vista es
// la misma de /suscripcion, pero embebida: sin marco propio ni título, que ya los pone el shell.
export function SeccionPlan() {
  // La app Tentare Manager no puede enseñar precios ni vender (lib/app-manager/reglas.ts).
  const enAppManager = useAppManager();
  return (
    <section id="plan-de-tentare" aria-label="Plan de Tentare" data-seccion-plan>
      {enAppManager
        ? <p className="text-[14px] text-muted-foreground">Esta parte no se gestiona desde la app.</p>
        : <SuscripcionVista embebida />}
    </section>
  );
}
