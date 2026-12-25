import type { Metadata } from 'next';
import Link from 'next/link';
import { OtraCuenta } from '@/components/app-manager/OtraCuenta';
import { INICIO_MANAGER } from '@/lib/gestion/rutas';

export const metadata: Metadata = { title: 'No disponible en la app', robots: { index: false } };

// Adonde va la app Tentare Manager en lugar de una pantalla de compra (lib/app-manager/reglas.ts).
// ⚠️ Sin precios, planes ni invitación a hacerlo en la web: Apple no lo permite.
export default function NoEnLaApp() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background px-8 text-center">
      <h1 className="text-[20px] font-semibold text-foreground">No disponible en la app</h1>
      <p className="max-w-xs text-[15px] text-muted-foreground">Esta parte de Tentare no se gestiona desde la app.</p>
      <Link href={INICIO_MANAGER} className="mt-3 rounded-full bg-foreground px-5 py-3 text-[14px] font-semibold text-background">
        Volver a Inicio
      </Link>
      <OtraCuenta />
    </main>
  );
}
