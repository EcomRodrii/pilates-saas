import { Lock } from 'lucide-react';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { IconoDesenlace } from '@/components/publico/icono-desenlace';
import { hashToken, TOKEN_VINCULACION_VALIDO, yaPaso } from '@/lib/whatsapp-chat/enlaces';
import { rutaApp } from '@/lib/enlaces-estudio';
import { VincularForm } from './vincular-form';

export const dynamic = 'force-dynamic';

// Enlace de un solo uso del chat de WhatsApp: «confirma que eres tú». Aquí solo se enseña el estudio; vincular lo hace la ruta
// `/api/public/whatsapp/vincular` con la sesión de la alumna.
export default async function VincularPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = getSupabaseAdmin();
  const fila = admin && TOKEN_VINCULACION_VALIDO.test(token)
    ? (await admin.from('whatsapp_vinculaciones').select('studio_id, expira_en, usada_en').eq('token_hash', hashToken(token)).maybeSingle()).data
    : null;
  if (!admin || !fila || fila.usada_en || yaPaso(fila.expira_en as string)) {
    return (
      <main className="min-h-dvh flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-sm w-full rounded-2xl bg-white p-8 text-center shadow-sm">
          <IconoDesenlace icono={Lock} />
          <h1 className="text-lg font-semibold text-slate-900">Enlace no válido o caducado</h1>
          <p className="mt-2 text-sm text-slate-500">Pide uno nuevo escribiendo de nuevo al asistente de WhatsApp.</p>
        </div>
      </main>
    );
  }
  const { data: estudio } = await admin.from('studios').select('nombre, slug').eq('id', fila.studio_id as string).maybeSingle();
  const slug = (estudio?.slug as string | null | undefined) ?? null;
  return <VincularForm token={token} estudio={(estudio?.nombre as string | undefined) ?? 'tu estudio'} rutaApp={slug ? rutaApp(slug) : null} />;
}
