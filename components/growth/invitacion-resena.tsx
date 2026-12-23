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
import {
  apuntarVista, cargarInvitacion, enviarAccion, EVENTO_RESENA_RESPONDIDA, olvidarInvitacion, type InvitacionResenaDatos,
} from '@/lib/growth/resena-cliente';
import { destinosActivos, type DestinoResena } from '@/lib/growth/resenas-plataformas';
import { vistaPreviaSolicitada } from '@/lib/growth/vista-previa';

const BOTON = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border border-border bg-background px-4 text-[13.5px] font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring';
const DISCRETO = 'min-h-11 rounded-full px-3 text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50';

export function InvitacionResena() {
  const { user } = useAuth();
  const rol = useRol();
  const tour = useTour();
  const raiz = useRef<HTMLElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  // Con su dueño: si en otra pestaña entra otra persona, la de antes no se queda pintada.
  const [datos, setDatos] = useState<{ usuario: string; inv: InvitacionResenaDatos | null } | null>(null);
  const [previa, setPrevia] = useState(false);
  const [abierta, setAbierta] = useState<{ destino: DestinoResena; guardada: boolean } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(false);
  const usuario = rol === 'PROPIETARIO' ? user?.id ?? null : null;

  useEffect(() => {
    if (!usuario) return;
    // `?vista-previa=review-boost`: se ve tal cual sale y no se apunta nada.
    if (vistaPreviaSolicitada(window.location.search) === 'review-boost') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- la dirección solo se puede leer en el navegador.
      setPrevia(true);
      setDatos({ usuario, inv: { fase: 'INVITACION', destinos: destinosActivos() } });
      return;
    }
    let vivo = true;
    const leer = (releer: boolean) => void cargarInvitacion(usuario, releer).then(inv => { if (vivo) setDatos({ usuario, inv }); });
    leer(false);
    const quitar = () => setDatos({ usuario, inv: null });
    window.addEventListener(EVENTO_RESENA_RESPONDIDA, quitar);
    return () => { vivo = false; window.removeEventListener(EVENTO_RESENA_RESPONDIDA, quitar); };
  }, [usuario]);

  const inv = datos && datos.usuario === usuario ? datos.inv : null;
  const visible = Boolean(usuario && (inv || abierta)) && !(tour.activo && !tour.pausada);
  const fase = inv?.fase;

  useEffect(() => {
    const el = raiz.current;
    if (!visible || !fase || previa || !el || !usuario) return;
    const o = new IntersectionObserver(entradas => {
      if (!entradas.some(e => e.isIntersecting)) return;
      o.disconnect();
      if (apuntarVista(usuario, fase)) capturarEvento('review_boost_shown', { fase });
    }, { threshold: 0.5 });
    o.observe(el);
    return () => o.disconnect();
  }, [visible, fase, previa, usuario]);

  // Al volver a la pestaña: si el clic no se guardó, se reintenta; si no ha respondido aquí, puede haberlo hecho en otra.
  const pendiente = abierta && !abierta.guardada ? abierta.destino : null;
  useEffect(() => {
    if (!visible || previa || !usuario || (abierta && !pendiente)) return;
    let vivo = true;
    const volver = () => {
      if (document.visibilityState !== 'visible') return;
      if (pendiente) {
        void enviarAccion('abrir', { plataforma: pendiente.id, origen: 'invitacion' }).then(ok => {
          if (!ok) return;
          olvidarInvitacion();
          if (vivo) setAbierta({ destino: pendiente, guardada: true });
        });
      } else {
        void cargarInvitacion(usuario, true).then(nueva => { if (vivo) setDatos({ usuario, inv: nueva }); });
      }
    };
    document.addEventListener('visibilitychange', volver);
    return () => { vivo = false; document.removeEventListener('visibilitychange', volver); };
  }, [visible, previa, usuario, abierta, pendiente]);

  // El enlace pulsado desaparece: el foco pasa al mensaje que lo sustituye, que así también se lee en voz alta.
  const sitioAbierto = abierta?.destino.id;
  useEffect(() => { if (sitioAbierto) titulo.current?.focus(); }, [sitioAbierto]);

  if (!visible) return null;

  async function abrir(d: DestinoResena) {
    setAbierta({ destino: d, guardada: previa });
    if (previa) return;
    capturarEvento('review_boost_platform_clicked', { plataforma: d.id, origen: 'invitacion' });
    if (!await enviarAccion('abrir', { plataforma: d.id, origen: 'invitacion' })) return;
    olvidarInvitacion();
    setAbierta({ destino: d, guardada: true });
  }

  function cerrarAviso() {
    setAbierta(null);
    if (usuario) setDatos({ usuario, inv: null });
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
    cerrarAviso();
  }

  return (
    <section
      ref={raiz}
      aria-labelledby="invitacion-resena"
      data-testid="invitacion-resena"
      data-fuera-manager
      className="mb-4 rounded-2xl border border-border bg-card px-4 py-4 text-left sm:px-5 print:hidden"
    >
      {abierta ? (
        <div>
          <h2 id="invitacion-resena" ref={titulo} tabIndex={-1} className="text-[15px] font-semibold text-foreground outline-none">Hemos abierto {abierta.destino.nombre} en otra pestaña</h2>
          <p className="mt-1 text-[13px] leading-snug text-muted-foreground text-pretty">
            Allí decides si la escribes.{abierta.guardada && ' No te lo volveremos a pedir.'}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <a href={abierta.destino.url} target="_blank" rel="noopener noreferrer" className={BOTON}>
              Abrir {abierta.destino.nombre} otra vez <ArrowUpRight size={14} aria-hidden />
            </a>
            <button type="button" className={DISCRETO} onClick={cerrarAviso}>Cerrar</button>
          </div>
        </div>
      ) : inv && (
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
              <a key={d.id} href={d.url} target="_blank" rel="noopener noreferrer" onClick={() => void abrir(d)} onAuxClick={e => { if (e.button === 1) void abrir(d); }} className={BOTON}>
                Escribir en {d.nombre}<span className="sr-only"> (se abre en otra pestaña)</span> <ArrowUpRight size={14} aria-hidden className="text-muted-foreground" />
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
