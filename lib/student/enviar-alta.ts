// El alta de alumna: UNA petición, la de «Tus datos» y la de reservar por primera vez.
// Sin firma no hay ficha, y el origen de la aceptación lo fija el servidor.
import { supabasePortal } from '@/lib/db/supabase-portal';
import { invalidarCatalogo } from '@/lib/student/catalogo';
import { eligioEntrarComoAlumna } from '@/lib/student/sesion-instructora';
import { leerReferidor, olvidarReferidor } from '@/lib/student/referido-sesion';
import type { FirmaContrato } from '@/lib/student/consentimiento';

export type ResultadoAlta = { ok: true } | { ok: false; motivo: 'sin-sesion' | 'invitacion-instructora' | 'es-instructora' | 'servidor' };

export async function enviarAlta(studioId: string, slug: string, firma: FirmaContrato): Promise<ResultadoAlta> {
  const { data: { session } } = await supabasePortal.auth.getSession();
  if (!session?.access_token) return { ok: false, motivo: 'sin-sesion' };

  const res = await fetch('/api/public/socio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: JSON.stringify({
      accion: 'registrar',
      studioId,
      id: crypto.randomUUID(),
      nombre: firma.firma,
      telefono: firma.telefono ?? '',
      aceptacion: { fecha: firma.fecha, firma: firma.firma, versionTexto: firma.versionTexto },
      // Solo si marcó la casilla: no marcarla no retira nada.
      ...(firma.marketing === true ? { marketing: true } : {}),
      // Quien la invitó, si llegó por un enlace. El servidor lo comprueba y lo descarta si no cuadra.
      referidoPor: leerReferidor(slug),
      // Si el estudio la tiene como instructora, solo pasa habiendo elegido «alumna».
      eligioAlumna: eligioEntrarComoAlumna(slug, session.user.id),
    }),
  });
  if (!res.ok) {
    const cuerpo = await res.json().catch(() => null) as { code?: unknown } | null;
    if (cuerpo?.code === 'INVITACION_INSTRUCTORA') return { ok: false, motivo: 'invitacion-instructora' };
    if (cuerpo?.code === 'ES_INSTRUCTORA') return { ok: false, motivo: 'es-instructora' };
    return { ok: false, motivo: 'servidor' };
  }
  // El trámite terminó: otro alta en la misma pestaña no hereda quién invitó.
  olvidarReferidor(slug);
  invalidarCatalogo(slug);
  return { ok: true };
}
