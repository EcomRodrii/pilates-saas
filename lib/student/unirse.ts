// «Unirse» a un estudio desde la app Tentare: su ficha se crea con los datos de la cuenta y la aceptación de sus
// condiciones, que van escritas en pantalla antes de pulsar. Lo usan elegir estudios y «Seguir» en la ficha.
import { supabasePortal } from '@/lib/db/supabase-portal';
import { catalogo } from '@/lib/student/catalogo';
import { enviarAlta } from '@/lib/student/enviar-alta';
import { textoLegalCompleto } from '@/lib/legal-textos';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { esAppNativa, permisoPushNativo } from '@/lib/nativo/puente';
import { activarPushStudent, avisosApagadosAposta } from '@/lib/student/push';
import { avisosNativosApagados } from '@/lib/student/push-nativo';

export type Legal = { id: string; privacidad: string; terminos: string };

export async function legalDe(slug: string): Promise<Legal | null> {
  const d = await catalogo(slug).catch(() => null);
  const s = d?.studio as { id?: string; politicaPrivacidad?: string; terminosServicio?: string } | null | undefined;
  return s?.id ? { id: s.id, privacidad: s.politicaPrivacidad ?? '', terminos: s.terminosServicio ?? '' } : null;
}

/** En los que ya tiene ficha no hay nada que firmar otra vez. Si no se puede saber, vacío: el alta es idempotente. */
export async function yaSuyos(): Promise<ReadonlySet<string>> {
  try {
    const r = await fetch('/api/app/mis-estudios', { headers: await portalAuthHeader(), cache: 'no-store' });
    const d = r.ok ? (await r.json()) as { estudios?: { slug: string }[] } : null;
    return new Set(d?.estudios?.map((e) => e.slug));
  } catch {
    return new Set();
  }
}

/** Si ya dijo que sí al aviso de iOS, este iPhone queda apuntado a los avisos del estudio. Nunca pregunta ni retiene. */
async function apuntarAvisos(id: string, slug: string): Promise<void> {
  if (!esAppNativa() || avisosApagadosAposta(slug) || avisosNativosApagados() || (await permisoPushNativo()) !== 'granted') return;
  await Promise.race([activarPushStudent(id, slug).catch(() => null), new Promise((ok) => setTimeout(ok, 4000))]);
}

/** Su nombre en la cuenta; `null` = aún no lo ha dado (`/app/datos`). */
export async function firmaDeLaCuenta(): Promise<string | null> {
  const { data } = await supabasePortal.auth.getSession();
  const m = data.session?.user.user_metadata;
  return nombreGuardado(m?.nombre) ?? nombreGuardado(m?.full_name) ?? null;
}

/** Su ficha en el estudio, con la aceptación firmada. Idempotente: con ficha, el servidor devuelve la suya. */
export async function unirse(e: { slug: string }, firma: string): Promise<boolean> {
  const l = await legalDe(e.slug);
  if (!l) return false;
  const versionTexto = textoLegalCompleto({ politicaPrivacidad: l.privacidad, terminosServicio: l.terminos });
  if (!versionTexto) return false;
  const { data } = await supabasePortal.auth.getSession();
  const movil = (data.session?.user.user_metadata as { telefono?: unknown } | undefined)?.telefono;
  const r = await enviarAlta(l.id, e.slug, {
    fecha: new Date().toISOString(), firma, versionTexto, ...(typeof movil === 'string' && movil ? { telefono: movil } : {}),
  }).catch(() => null);
  // Si allí es instructora no hay alta de alumna que hacer: no es un fallo.
  if (r?.ok) await apuntarAvisos(l.id, e.slug);
  // «preguntar»/«pendiente»: aún no hay ficha que crear. Al entrar en el estudio se le pregunta si ya es cliente.
  return !!r && (r.ok || r.motivo === 'es-instructora' || r.motivo === 'invitacion-instructora'
    || r.motivo === 'preguntar' || r.motivo === 'pendiente');
}
