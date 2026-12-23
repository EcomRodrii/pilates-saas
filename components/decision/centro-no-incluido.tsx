'use client';

import { useAppManager } from '@/components/app-manager/RaizAppManager';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { ADDONS, PLAN_INFO, planMinimoPara } from '@/lib/billing/entitlements';
import { useAsistente, usePuertaAsistente } from '@/lib/asistente-context';

// Lo que ve en Oportunidades y Autopilot (Rendimiento) quien no los tiene en su plan
// (o su prueba). Antes salía «No hemos podido cargar el Centro de Control» con un
// «Reintentar» que nunca iba a funcionar: se leía como un fallo de Tentare, y
// los estudios decían que «no les dejaba entrar». No es un error: es una
// puerta con un motivo y una salida.
//
// El asistente sí va en todos los planes (feature `asistente`): se ofrece aquí
// como lo que SÍ pueden usar hoy.
// Founding con complementos aparte (`complemento`): no hace falta cambiar de plan,
// se activa como complemento desde Suscripción.
export function CentroNoIncluido({ pruebaVencida, complemento = false }: { pruebaVencida: boolean; complemento?: boolean }) {
  // El plan más barato que lo incluye, del entitlement: escrito a mano decía «Estudio»
  // también cuando Founding Studio pasó a incluirlo (15-oct-2026).
  const plan = PLAN_INFO[planMinimoPara('decisiones') ?? 'ESTUDIO'].nombre;
  const puertaAsistente = usePuertaAsistente();
  const { abrir } = useAsistente();
  const enAppManager = useAppManager();
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-5 py-16 text-center" data-testid="centro-no-incluido">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Lock size={20} aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-2">
        <h2 className="font-heading text-[22px] font-semibold tracking-tight text-foreground">
          {enAppManager ? 'Esta función no está incluida' : pruebaVencida ? 'Tu prueba gratuita ha terminado' : complemento ? 'Las oportunidades y Autopilot son un complemento' : `Las oportunidades y Autopilot son del plan ${plan}`}
        </h2>
        <p className="text-[14.5px] leading-relaxed text-muted-foreground text-pretty">
          {enAppManager ? 'Tus datos siguen guardados tal como los dejaste.' : pruebaVencida
            ? 'Elige un plan para volver a entrar. Tus datos siguen guardados tal como los dejaste.'
            : 'Cada día te dice lo único que merece tu atención —un impago, una clase que no se llena, un cliente que se te va— y, si quieres, escribe por ti con los límites que tú pongas.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {complemento && !pruebaVencida ? (
          <Link href="/suscripcion#complementos" className={buttonVariants()}>Activarlo por {ADDONS.decisiones.precioMes}€/mes</Link>
        ) : (
          <Link href="/suscripcion" className={buttonVariants()}>{pruebaVencida ? 'Elegir mi plan' : 'Ver planes y precios'}</Link>
        )}
        {puertaAsistente && (
          <Button variant="outline" onClick={() => abrir()}>Pregúntale a Tentare</Button>
        )}
      </div>
    </div>
  );
}
