import { CheckCircle2, Undo2 } from 'lucide-react';
import { IconoDesenlace } from '@/components/publico/icono-desenlace';

export const dynamic = 'force-dynamic';

// A dónde vuelve Stripe tras el pago abierto desde WhatsApp. ⚠️ `resultado=pagado` NO significa «reservada»: significa «Stripe
// dice que el pago salió». La reserva la confirma el webhook y se cuenta en el chat, así que esta pantalla no afirma nada más.
export default async function PagoWhatsappPage({ searchParams }: { searchParams: Promise<{ resultado?: string }> }) {
  const { resultado } = await searchParams;
  const pagado = resultado === 'pagado';
  return (
    <main className="min-h-dvh flex items-center justify-center bg-slate-50 p-6">
      <div className="max-w-sm w-full rounded-2xl bg-white p-8 text-center shadow-sm">
        <IconoDesenlace icono={pagado ? CheckCircle2 : Undo2} tono={pagado ? 'exito' : 'neutro'} />
        <h1 className="text-lg font-semibold text-slate-900">{pagado ? 'Pago recibido' : 'No se ha hecho ningún cobro'}</h1>
        <p className="mt-2 text-sm text-slate-500 text-pretty">
          {pagado
            ? 'Vuelve a WhatsApp: en unos segundos te confirmamos allí si tu plaza está reservada.'
            : 'Has cancelado el pago y no se te ha cobrado nada. Vuelve a WhatsApp si quieres elegir otra clase.'}
        </p>
      </div>
    </main>
  );
}
