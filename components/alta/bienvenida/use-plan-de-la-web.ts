'use client';

// El plan de la bienvenida. Aquí NO se elige: el estudio nace en Founding Studio y se cambia dentro, en Configuración → Plan de Tentare (Marcos,
// 27-dic-2026). La excepción es quien ya eligió Estudio en «Precios»: se le enseña ese y, al terminar, va a confirmar el pago.
// Es solo una INTENCIÓN (lib/alta/intencion-plan.ts): en el alta no se cobra nada.

import { useCallback, useState } from 'react';
import { guardarIntencion, olvidarIntencion, rutaPago, type IntencionPlan } from '@/lib/alta/intencion-plan';
import { tarjetaDePlan } from '@/lib/alta/bienvenida';

/** `gratis`: nace en Founding gratis. Con días de prueba no se lleva a pagar a nadie. */
export function usePlanDeLaWeb(traido: IntencionPlan | null, gratis: boolean) {
  const [omitido, setOmitido] = useState(false);
  const suyo = gratis ? traido : null;
  /** «Vamos allá» lo mantiene; «Omitir», no: nadie que se lo salta acaba en la pantalla de pago. */
  const decidir = useCallback((loQuiere: boolean) => {
    setOmitido(!loQuiere);
    // Si cierra antes de terminar, el panel se lo vuelve a encontrar.
    if (loQuiere && suyo) guardarIntencion(suyo); else olvidarIntencion();
  }, [suyo]);
  return {
    tarjeta: tarjetaDePlan(suyo?.plan ?? 'BASE', { gratis, porPagar: true, intervalo: suyo?.intervalo }),
    pago: suyo && !omitido ? rutaPago(suyo) : null,
    decidir,
  };
}
