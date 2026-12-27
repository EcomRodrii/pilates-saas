'use client';

import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { PanelPayments } from '@/components/cobros/payments/panel-payments';
import { useStudio } from '@/lib/studio-context';
import { paymentsActivo } from '@/lib/payments/estudios';
import { MenuConfiguracionFuera } from '@/components/configuracion/shell/menu-configuracion-fuera';
import { useRol } from '@/lib/permisos';

// Tentare Payments vive en Configuración (16-dic-2026, fundador): aquí se conecta
// Stripe y se ven cobros, ingresos al banco y devoluciones. La API repite la
// comprobación de rol y de estudio (`contextoPayments`).
export default function PaymentsPage() {
  const { studio } = useStudio();
  return (
    <div className="space-y-5 pb-24">
      <MenuConfiguracionFuera />
      <Link href="/configuracion?tab=cobros" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft size={16} aria-hidden />Cobros y facturas
      </Link>
      {!studio ? null : paymentsActivo(studio.id)
        ? <PanelPayments key={studio.id} />
        : <SinPayments conectado={!!studio.stripeAccountId} />}
    </div>
  );
}

// Fuera del piloto: no hay pantalla de Payments, pero sí dónde conectar y ver el cobro con tarjeta de siempre.
// No dice si «acepta pagos»: desde aquí no se comprueba.
function SinPayments({ conectado }: { conectado: boolean }) {
  const propietario = useRol() === 'PROPIETARIO';
  return (
    <div data-testid="sin-payments" className="max-w-xl space-y-3 rounded-2xl border border-border bg-card p-5 text-sm">
      <p className="text-base font-semibold">{conectado ? 'Stripe conectado' : 'Stripe sin conectar'}</p>
      <p className="text-muted-foreground">
        Tentare Payments, la pantalla de cobros e ingresos, todavía está en pruebas y no está en tu estudio. El cobro con
        tarjeta no depende de ella.
      </p>
      {propietario ? (
        <Link href="/configuracion?tab=conexiones#integracion-stripe" className="inline-flex min-h-11 items-center rounded-full bg-foreground px-4 font-medium text-background">
          {conectado ? 'Ver la conexión con Stripe' : 'Conectar Stripe'}
        </Link>
      ) : (
        <p className="text-muted-foreground">El propietario gestiona la conexión con Stripe.</p>
      )}
    </div>
  );
}
