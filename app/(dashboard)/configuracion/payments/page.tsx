'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { PanelPayments } from '@/components/cobros/payments/panel-payments';
import { useStudio } from '@/lib/studio-context';
import { paymentsActivo } from '@/lib/payments/estudios';
import { MenuConfiguracionFuera } from '@/components/configuracion/shell/menu-configuracion-fuera';
import { useRol } from '@/lib/permisos';
import { puedeVerFinanzas } from '@/lib/permisos-reglas';
import { authHeader } from '@/lib/api-client';
import type { VistaEstadoCuenta } from '@/lib/payments/estado-cuenta';

// Tentare Payments vive en Configuración (16-dic-2026, fundador): aquí se conecta
// Stripe y se ven cobros, ingresos al banco y devoluciones. La API repite la
// comprobación de rol y de estudio (`contextoPayments`).
export default function PaymentsPage() {
  const { studio } = useStudio();
  return (
    <div className="space-y-5 pb-24">
      <MenuConfiguracionFuera />
      <Link data-volver-a-cobros href="/configuracion?tab=cobros" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft size={16} aria-hidden />Cobros y facturas
      </Link>
      {!studio ? null : paymentsActivo(studio.id)
        ? <PanelPayments key={studio.id} />
        : <SinPayments key={studio.id} conectado={!!studio.stripeAccountId} />}
    </div>
  );
}

// Fuera del piloto: no hay pantalla de Payments, pero sí el estado real de la cuenta y dónde conectarla.
function SinPayments({ conectado }: { conectado: boolean }) {
  const rol = useRol();
  const propietario = rol === 'PROPIETARIO';
  const puedeVer = puedeVerFinanzas(rol);
  // `undefined`: comprobando. `null`: no se ha podido, y entonces no se afirma nada sobre los pagos.
  const [cuenta, setCuenta] = useState<VistaEstadoCuenta | null | undefined>(undefined);
  useEffect(() => {
    if (!conectado || !puedeVer) return;
    let vivo = true;
    (async () => {
      const r = await fetch('/api/integrations/stripe/cuenta-estado', { headers: await authHeader() }).catch(() => null);
      const d = r?.ok ? await r.json().catch(() => null) : null;
      if (vivo) setCuenta(typeof d?.titulo === 'string' ? (d as VistaEstadoCuenta) : null);
    })();
    return () => { vivo = false; };
  }, [conectado, puedeVer]);

  const vista = conectado && cuenta ? cuenta : null;
  const titulo = !conectado ? 'Stripe sin conectar'
    : vista ? vista.titulo
    : cuenta === undefined && puedeVer ? 'Stripe conectado · Comprobando si aceptas pagos…'
    : 'Stripe conectado · No se ha podido comprobar si aceptas pagos';
  const enStripe = vista?.accion === 'completar' || vista?.accion === 'stripe';
  const boton = 'inline-flex min-h-11 items-center rounded-full bg-foreground px-4 font-medium text-background';
  return (
    <div data-testid="sin-payments" className="max-w-xl space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
      <p className="text-base font-semibold">{titulo}</p>
      {vista?.detalle && <p>{vista.detalle}</p>}
      <p className="text-muted-foreground">
        Tentare Payments, la pantalla de cobros e ingresos, todavía no está disponible en tu estudio. El cobro con tarjeta no
        depende de ella.
      </p>
      {!propietario ? (
        <p className="text-muted-foreground">El propietario gestiona la conexión con Stripe.</p>
      ) : enStripe ? (
        <a href="https://dashboard.stripe.com/account" target="_blank" rel="noopener noreferrer" className={boton}>
          {vista?.accion === 'completar' ? 'Completar en Stripe' : 'Abrir Stripe'}
        </a>
      ) : (
        <Link href="/configuracion?tab=conexiones#integracion-stripe" className={boton}>
          {conectado ? 'Ver la conexión con Stripe' : 'Conectar Stripe'}
        </Link>
      )}
    </div>
  );
}
