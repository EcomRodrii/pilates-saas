import { CalendarX, Lock, type LucideIcon } from 'lucide-react';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { IconoDesenlace } from '@/components/publico/icono-desenlace';
import { resolverEnlacePago } from '@/lib/whatsapp-chat/enlace-pago-servidor';
import { euros, yaPaso } from '@/lib/whatsapp-chat/enlaces';
import { exigeAceptacionExplicita } from '@/lib/legal-aceptacion';
import { fechaLargaEstudio, horaEstudio } from '@/lib/utils';
import { PagarForm } from './pagar-form';

export const dynamic = 'force-dynamic';

// Página PÚBLICA (sin login) a la que se llega desde un enlace de WhatsApp para pagar UNA clase. El token ata el pago a una
// alumna, una clase y una tarifa; aquí solo se ENSEÑA lo que va a pasar (clase, precio, caducidad). No muestra el nombre de la
// alumna ni nada de su ficha: quien tenga el enlace solo puede pagar esa clase, no ver datos. El pago lo hace Stripe y la reserva
// la confirma el webhook; esta página nunca dice «reservada».
export default async function PagarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = getSupabaseAdmin();
  if (!admin) return <Aviso icono={Lock} titulo="No disponible ahora mismo" texto="Inténtalo de nuevo en unos minutos. No se te ha cobrado nada." />;
  const r = await resolverEnlacePago(admin, token);
  if (!r.ok) {
    return r.motivo === 'caducado'
      ? <Aviso icono={CalendarX} titulo="Este enlace ha caducado" texto="Pídele la clase de nuevo al asistente de WhatsApp. No se te ha cobrado nada." />
      : <Aviso icono={Lock} titulo="Enlace no válido" texto="Pídele la clase de nuevo al asistente de WhatsApp. No se te ha cobrado nada." />;
  }
  const e = r.enlace;
  const [{ data: ses }, { data: estudio }] = await Promise.all([
    admin.from('sesiones').select('inicio, tipo_clase_id, cancelada').eq('id', e.sesionId).eq('studio_id', e.studioId).maybeSingle(),
    admin.from('studios').select('nombre, slug').eq('id', e.studioId).maybeSingle(),
  ]);
  if (!ses || ses.cancelada || yaPaso(ses.inicio as string)) {
    return <Aviso icono={CalendarX} titulo="Esta clase ya no está disponible" texto="No se te ha cobrado nada. Elige otra clase en WhatsApp." />;
  }
  const { data: tipo } = ses.tipo_clase_id
    ? await admin.from('tipos_clase').select('nombre').eq('id', ses.tipo_clase_id as string).eq('studio_id', e.studioId).maybeSingle()
    : { data: null };
  const fecha = fechaLargaEstudio(ses.inicio as string);
  return (
    <PagarForm
      token={token}
      slug={(estudio?.slug as string | null | undefined) ?? null}
      estudio={(estudio?.nombre as string | undefined) ?? 'tu estudio'}
      clase={(tipo?.nombre as string | undefined) ?? 'Clase'}
      cuando={`${fecha.charAt(0).toUpperCase()}${fecha.slice(1)} · ${horaEstudio(ses.inicio as string)}`}
      precio={euros(e.importeCentimos)}
      caduca={horaEstudio(e.expiraEn)}
      pideAceptar={await exigeAceptacionExplicita(admin, e.studioId)}
    />
  );
}

function Aviso({ icono, titulo, texto }: { icono: LucideIcon; titulo: string; texto: string }) {
  return (
    <main className="min-h-dvh flex items-center justify-center bg-slate-50 p-6">
      <div className="max-w-sm w-full rounded-2xl bg-white p-8 text-center shadow-sm">
        <IconoDesenlace icono={icono} />
        <h1 className="text-lg font-semibold text-slate-900">{titulo}</h1>
        <p className="mt-2 text-sm text-slate-500">{texto}</p>
      </div>
    </main>
  );
}
