'use client';

// «Continuar» en el paso de elegir estudios: se une a los que ha guardado y acepta sus condiciones, sin más pantallas
// (fundador, 16-dic-2026). Quiénes son y el enlace para leerlas van escritos encima del botón, antes de pulsarlo.
import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { AvatarEstudio } from '@/components/nativo/AvatarEstudio';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { catalogo } from '@/lib/student/catalogo';
import { enviarAlta } from '@/lib/student/enviar-alta';
import { textoLegalCompleto } from '@/lib/legal-textos';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { esAppNativa, permisoPushNativo } from '@/lib/nativo/puente';
import { activarPushStudent, avisosApagadosAposta } from '@/lib/student/push';

type Estudio = { slug: string; nombre: string; icono?: string | null; color?: string | null };
type Legal = { id: string; privacidad: string; terminos: string };

async function legalDe(slug: string): Promise<Legal | null> {
  const d = await catalogo(slug).catch(() => null);
  const s = d?.studio as { id?: string; politicaPrivacidad?: string; terminosServicio?: string } | null | undefined;
  return s?.id ? { id: s.id, privacidad: s.politicaPrivacidad ?? '', terminos: s.terminosServicio ?? '' } : null;
}

/** En los que ya tiene ficha no hay nada que firmar otra vez. Si no se puede saber, vacío: el alta es idempotente. */
async function yaSuyos(): Promise<ReadonlySet<string>> {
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
  if (!esAppNativa() || avisosApagadosAposta(slug) || (await permisoPushNativo()) !== 'granted') return;
  await Promise.race([activarPushStudent(id, slug).catch(() => null), new Promise((ok) => setTimeout(ok, 4000))]);
}

async function unirse(e: Estudio, firma: string): Promise<boolean> {
  const l = await legalDe(e.slug);
  if (!l) return false;
  const versionTexto = textoLegalCompleto({ politicaPrivacidad: l.privacidad, terminosServicio: l.terminos });
  if (!versionTexto) return false;
  const r = await enviarAlta(l.id, e.slug, { fecha: new Date().toISOString(), firma, versionTexto }).catch(() => null);
  // Si allí es instructora no hay alta de alumna que hacer: no es un fallo.
  if (r?.ok) await apuntarAvisos(l.id, e.slug);
  return !!r && (r.ok || r.motivo === 'es-instructora' || r.motivo === 'invitacion-instructora');
}

export function ContinuarYUnirse({ estudios }: { estudios: readonly Estudio[] }) {
  const [enviando, setEnviando] = useState(false);
  const [fallo, setFallo] = useState('');
  const [hecho, setHecho] = useState(false);
  const ultimo = estudios[estudios.length - 1];
  const [leer, setLeer] = useState<{ e: Estudio; l: Legal | null }[] | null>(null);

  const continuar = async () => {
    setEnviando(true); setFallo('');
    if (estudios.length) {
      const { data } = await supabasePortal.auth.getSession();
      const m = data.session?.user.user_metadata;
      const firma = nombreGuardado(m?.nombre) ?? nombreGuardado(m?.full_name);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Sale del flujo: se quiere la carga completa.
      if (!firma) { window.location.assign('/app/datos'); return; }
      const fallan: string[] = [];
      // De uno en uno: son pocos, y el alta tiene límite de peticiones.
      const suyos = await yaSuyos();
      for (const e of estudios) if (!suyos.has(e.slug) && !(await unirse(e, firma))) fallan.push(e.nombre);
      if (fallan.length) {
        setEnviando(false);
        setFallo(`No hemos podido unirte a ${fallan.join(', ')}. Inténtalo otra vez o quítalo de guardados.`);
        return;
      }
    }
    setHecho(true);
    await new Promise((ok) => setTimeout(ok, 1500));
    // Carga completa: la sesión de cada estudio se vuelve a leer ya con su ficha.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Ver la línea de arriba.
    window.location.assign('/app/inicio');
  };

  const abrir = async () => {
    setLeer(estudios.map((e) => ({ e, l: null })));
    const con = await Promise.all(estudios.map(async (e) => ({ e, l: await legalDe(e.slug) })));
    setLeer((v) => (v ? con : v));
  };

  return (
    <>
      {enviando && estudios.length > 0 && (
        <div className="gl-conectando" role="status">
          {/* El aro gira mientras espera; al acabar se cierra en verde y se dibuja el tic (vídeo del fundador). */}
          <svg className="gl-aro" data-hecho={hecho ? '' : undefined} viewBox="0 0 52 52" width="52" height="52" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle className="gl-aro__fondo" cx="26" cy="26" r="23" />
            <circle className="gl-aro__arco" cx="26" cy="26" r="23" pathLength="100" />
            <path className="gl-aro__tic" d="M16.5 27l6.5 6.5L36 20" pathLength="100" />
          </svg>
          <h2>{hecho ? '¡Ya está!' : 'Un momento…'}</h2>
          <p>{hecho ? `Ya puedes reservar en ${estudios.length === 1 ? estudios[0].nombre : 'tus estudios'}` : `Conectando con ${estudios.length === 1 ? 'tu estudio' : 'tus estudios'}`}</p>
        </div>
      )}
      <div className="gl-pie-elegir">
      {estudios.length > 0 && (
        <p className="gl-acepto">
          Al continuar te unes a {estudios.map((e) => e.nombre).join(', ')} y aceptas{' '}
          <button type="button" onClick={() => void abrir()}>{estudios.length === 1 ? 'sus condiciones y su política de privacidad' : 'sus condiciones y políticas de privacidad'}</button>.
        </p>
      )}
      {fallo && <p role="alert" className="gl-fallo">{fallo}</p>}
      <div className="gl-continuar">
        {ultimo && (
          <span className="gl-elegidos" role="img" aria-label={`${estudios.length} ${estudios.length === 1 ? 'elegido' : 'elegidos'}`}>
            <AvatarEstudio icono={ultimo.icono ?? ''} nombre={ultimo.nombre} color={ultimo.color} lado={46} radio={23} />
            {estudios.length > 1 && <b aria-hidden>+{estudios.length - 1}</b>}
          </span>
        )}
        <button type="button" className="gl-boton" disabled={enviando} aria-busy={enviando} onClick={() => void continuar()}>
          {enviando ? 'Un momento…' : <>Continuar <ArrowRight size={18} aria-hidden /></>}
        </button>
      </div>
      </div>
      {leer && (
        <div className="gl-velo" onClick={() => setLeer(null)}>
          <div className="gl-hoja" role="dialog" aria-modal="true" aria-label="Condiciones y privacidad" onClick={(ev) => ev.stopPropagation()}>
            <h2>Condiciones y privacidad</h2>
            {leer.map(({ e, l }) => (
              <details key={e.slug}>
                <summary>{e.nombre}</summary>
                <div>{l ? `${l.terminos}\n\n${l.privacidad}` : 'Cargando…'}</div>
              </details>
            ))}
            <button type="button" className="gl-boton gl-claro" onClick={() => setLeer(null)}>Cerrar</button>
          </div>
        </div>
      )}
    </>
  );
}
