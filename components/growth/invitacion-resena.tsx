'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Invitación a publicar una reseña de Tentare: una tarjeta dentro de la página, no
// un modal. Sale en pantallas de mirar (Resumen, Clientes, Informes), nunca en el
// Calendario ni cobrando.
//
// Reglas (las fija `lib/growth/resena-publica-contrato.test.ts`):
//   · Mismo texto y mismos sitios para todos. No se pide ni se lee la opinión privada.
//   · Una plataforma basta: al abrir una, no se piden las demás.
//   · Sin premio, y se dice. Abrir el sitio no es publicar: nunca «gracias por tu reseña».
//   · «Vista» se apunta cuando de verdad entra en pantalla, no al montarse.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Star } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useRol } from '@/lib/permisos';
import { useTour } from '@/lib/tour-context';
import { capturarEvento } from '@/lib/posthog-cliente';
import { apuntarVista, cargarInvitacion, enviarAccion, olvidarInvitacion, type InvitacionResenaDatos } from '@/lib/growth/resena-cliente';
import { destinosActivos, type DestinoResena } from '@/lib/growth/resenas-plataformas';
import { vistaPreviaSolicitada } from '@/lib/growth/vista-previa';

const BOTON = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-background px-4 text-[13.5px] font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring';
const DISCRETO = 'min-h-11 rounded-full px-3 text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50';

export function InvitacionResena() {
  const { user } = useAuth();
  const rol = useRol();
  const tour = useTour();
  const raiz = useRef<HTMLElement>(null);
  const [inv, setInv] = useState<InvitacionResenaDatos | null>(null);
  const [previa, setPrevia] = useState(false);
  const [abierta, setAbierta] = useState<DestinoResena | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(false);
  const usuario = rol === 'PROPIETARIO' ? user?.id ?? null : null;

  useEffect(() => {
    if (!usuario) return;
    // `?vista-previa=review-boost`: se ve tal cual sale y no se apunta nada.
    if (vistaPreviaSolicitada(window.location.search) === 'review-boost') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- la dirección solo se puede leer en el navegador.
      setPrevia(true);
      setInv({ fase: 'INVITACION', destinos: destinosActivos() });
      return;
    }
    let vivo = true;
    void cargarInvitacion(usuario).then(r => { if (vivo) setInv(r); });
    return () => { vivo = false; };
  }, [usuario]);

  const visible = Boolean(inv) && !tour.activo;
  useEffect(() => {
    const el = raiz.current;
    if (!visible || !inv || previa || !el || !usuario) return;
    const o = new IntersectionObserver(entradas => {
      if (!entradas.some(e => e.isIntersecting)) return;
      o.disconnect();
      if (apuntarVista(usuario)) capturarEvento('review_boost_shown', { fase: inv.fase });
    }, { threshold: 0.5 });
    o.observe(el);
    return () => o.disconnect();
  }, [visible, inv, previa, usuario]);

  if (!visible || !inv) return null;

  function abrir(d: DestinoResena) {
    if (!previa) {
      capturarEvento('review_boost_platform_clicked', { plataforma: d.id, origen: 'invitacion' });
      void enviarAccion('abrir', { plataforma: d.id, origen: 'invitacion' });
      olvidarInvitacion();
    }
    setAbierta(d);
  }

  async function cerrar(accion: 'ahora-no' | 'no-volver') {
    if (!previa) {
      setGuardando(true);
      setError(false);
      const ok = await enviarAccion(accion);
      setGuardando(false);
      // Quitarla sin haberlo guardado sería prometer algo falso: volvería a salir.
      if (!ok) { setError(true); return; }
      capturarEvento('review_boost_dismissed', { respuesta: accion });
      olvidarInvitacion();
    }
    setInv(null);
  }

  return (
    <section
      ref={raiz}
      aria-labelledby="invitacion-resena"
      data-testid="invitacion-resena"
      className="mb-4 rounded-2xl border border-border bg-card px-4 py-4 text-left sm:px-5"
    >
      {abierta ? (
        <div role="status">
          <h2 id="invitacion-resena" className="text-[15px] font-semibold text-foreground">Hemos abierto {abierta.nombre} en otra pestaña</h2>
          <p className="mt-1 text-[13px] leading-snug text-muted-foreground text-pretty">
            Allí decides si la escribes. No te lo volveremos a pedir.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <a href={abierta.url} target="_blank" rel="noopener noreferrer" className={BOTON}>
              Abrir {abierta.nombre} otra vez <ArrowUpRight size={14} aria-hidden />
            </a>
            <button type="button" className={DISCRETO} onClick={() => setInv(null)}>Cerrar</button>
          </div>
        </div>
      ) : (
        <>
          <h2 id="invitacion-resena" className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
            <Star size={16} aria-hidden className="shrink-0" /> ¿Cuentas a otros estudios cómo te va con Tentare?
          </h2>
          <p className="mt-1 max-w-[62ch] text-[13px] leading-snug text-muted-foreground text-pretty">
            Ya llevas un tiempo usándolo, y a quien está eligiendo programa le sirve tu experiencia, sea buena o mala.
            Elige un solo sitio. Es voluntario y no damos nada a cambio.
          </p>
          <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Sitios donde publicar la reseña">
            {inv.destinos.map(d => (
              <a key={d.id} href={d.url} target="_blank" rel="noopener noreferrer" onClick={() => abrir(d)} className={BOTON}>
                Escribir en {d.nombre} <ArrowUpRight size={14} aria-hidden className="text-muted-foreground" />
              </a>
            ))}
          </div>
          <div className="-ml-3 mt-1.5 flex flex-wrap items-center">
            <button type="button" disabled={guardando} className={DISCRETO} onClick={() => void cerrar('ahora-no')}>Ahora no</button>
            <button type="button" disabled={guardando} className={DISCRETO} onClick={() => void cerrar('no-volver')}>No volver a preguntar</button>
          </div>
          {error && <p role="alert" className="mt-1 text-[12.5px] text-destructive">No se ha podido guardar. Inténtalo de nuevo.</p>}
        </>
      )}
    </section>
  );
}
