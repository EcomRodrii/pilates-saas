'use client';

// COMUNIDAD — el feed del estudio, lado STAFF.
//
// Extraído de app/(dashboard)/comunidad/page.tsx para que la pestaña
// "Comunidad" dentro de /mensajeria muestre EL MISMO feed real (compositor,
// audiencia, likes/comentarios, lateral con datos reales) en vez de la vista
// de solo lectura que tenía antes — la misma clase de bug que motivó extraer
// ConversacionesTab: dos superficies para lo mismo divergían en cuanto una se
// rediseñaba y la otra no.
//
// Esta pieza tiene los DATOS; la pintura (compositor, tarjeta de post,
// esqueleto, vacío) vive en `components/comunidad/feed-panel.tsx`.
//
// Nada de backend cambia aquí: se publica por `addPost` (que pasa por
// `/api/comunidad/posts`, la única vía que dispara el fan-out de notificación)
// y la imagen se sube al bucket `comunidad-media` que ya existía —
// `/api/comunidad/posts` descarta cualquier `imagenUrl` de otro origen.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import { useAuth } from '@/lib/auth-context';
import { useRol } from '@/lib/permisos';
import { puedeModerarComunidad } from '@/lib/permisos-reglas';
import { dbListComentariosComunidad, dbAddComentarioComunidad } from '@/lib/supabase-data';
import { resolverDestinatariasCampana, SEGMENTOS_AUDIENCIA } from '@/lib/marketing/segmentos';
import { useEstadosClientas } from '@/lib/clientas/use-estados-clientas';
import { subirImagenPostComunidad } from '@/lib/portal-storage';
import type { DestinatariosCampana } from '@/lib/types';
import { cn } from '@/lib/utils';
import { CalendarDays, Megaphone, Star, Target, Trophy, Users } from 'lucide-react';
import { usePanelNuevo } from '@/lib/estudio/panel-nuevo-cliente';
import { Baldosa, PantallaVacia, TONOS, type Tono } from '@/components/dashboard/vivo';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Button } from '@/components/ui/button';
import { ComunidadNueva } from '@/components/comunidad/comunidad-nueva';
import { Toast, useToast } from '@/components/ui/toast';
import type { PonerCabecera } from '@/components/mensajeria/mensajeria-movil';
import { Boton, Mosaico, Vacio } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { retirarComentarioComunidad } from '@/lib/api-client';
import {
  AVATAR_COLORS, Avatar, CompositorPost, FeedVacio, PostCardPanel, SkeletonPostPanel,
  getInitials, timeAgo, type OpcionesPublicar,
} from '@/components/comunidad/feed-panel';

// `ocultoEn`: retirado por el estudio (moderación). Las alumnas no lo ven; aquí se ve marcado.
type Comment = { id: string; autorNombre: string; texto: string; creadoEn: string; ocultoEn?: string | null };

// Cuántos posts se pintan de una y cuántos se añaden al llegar al final. El
// feed del panel ya viene entero en memoria (el contexto lo carga con el resto
// del estudio), así que el scroll infinito no pide nada al servidor: evita
// montar 300 tarjetas de golpe en un estudio con historial.
const PAGINA = 8;

// Panel nuevo: cada tarjeta del lateral con su baldosa, y los logros con un icono
// del juego de siempre en vez del emoji (cero emojis como icono en el panel).
const LATERAL: Record<string, { Icono: React.ElementType; tono: Tono }> = {
  'Destacadas este mes': { Icono: Trophy, tono: 'magenta' },
  'Próximas clases': { Icono: CalendarDays, tono: 'azul' },
  'Clientas activas': { Icono: Users, tono: 'verde' },
  'Logros del mes': { Icono: Target, tono: 'indigo' },
};
const ICONO_LOGRO: Record<string, { Icono: React.ElementType; tono: Tono }> = {
  '🏆': { Icono: Trophy, tono: 'magenta' },
  '🎯': { Icono: Target, tono: 'azul' },
  '⭐': { Icono: Star, tono: 'indigo' },
};

const EJEMPLOS_VACIO = [
  { accion: 'Un aviso', cuando: 'como «el lunes 3 la sala abre a las 8».' },
  { accion: 'Una foto', cuando: 'de la sala nueva o del último taller.' },
  { accion: 'Un evento', cuando: 'como el taller del sábado, con su fecha.' },
];

export function ComunidadFeed({ cabecera = false, cabeceraMovil }: {
  cabecera?: boolean;
  /** Dentro de Mensajería, en el teléfono: la cabecera es la suya, con el «+» de aquí. */
  cabeceraMovil?: PonerCabecera;
}) {
  const {
    postsComunidad: posts, addPost, toggleLikePost, updatePost, deletePost, ocultarFueraPost, likedPostIds,
    socios, suscripciones, recibos, sesiones, reservas, tiposClase, dataLoaded, studio,
  } = useStudio();
  const { user } = useAuth();
  // El estado de cada clienta (el mismo que enseña Clientas) para contar las
  // audiencias «activas», «se enfriaron» y «con plan o bono».
  const { porSocio: estadosClientas, conteos: conteosClientas } = useEstadosClientas();
  const authUserId = user?.id ?? null;
  const rol = useRol();
  const panelNuevo = usePanelNuevo();
  const movil = usePanelMovil();
  // F-18: editar/borrar es solo del autor o de quien modera — la RLS
  // (migr 20260902104439) ya lo exige de verdad; esto es solo no ENSEÑAR un
  // botón que la base de datos va a rechazar.
  const puedeModerar = puedeModerarComunidad(rol);
  const [borrarId, setBorrarId] = useState<string | null>(null);
  const { message: toastMsg, variant: toastVariant, show: showToast, showError: showToastError, dismiss: dismissToast } = useToast();

  const [commentsMap, setCommentsMap] = useState<Record<string, Comment[]>>({});
  const [expandedPosts, setExpandedPosts] = useState<Set<string>>(new Set());
  const [visibles, setVisibles] = useState(PAGINA);
  const [imagenUrl, setImagenUrl] = useState<string | null>(null);
  const [subiendoImagen, setSubiendoImagen] = useState(false);
  const [errorImagen, setErrorImagen] = useState<string | null>(null);
  const centinela = useRef<HTMLDivElement | null>(null);
  const compositorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dataLoaded) return;
    let vivo = true;
    dbListComentariosComunidad().then(comentarios => {
      if (!vivo) return;
      const mapa: Record<string, Comment[]> = {};
      for (const c of comentarios) {
        (mapa[c.postId] ??= []).push({ id: c.id, autorNombre: c.autorNombre, texto: c.texto, creadoEn: c.creadoEn, ocultoEn: c.ocultoEn ?? null });
      }
      setCommentsMap(mapa);
    });
    return () => { vivo = false; };
  }, [dataLoaded]);

  // Fijados primero, después por fecha.
  const sortedPosts = useMemo(() => [...posts].sort((a, b) => {
    if (a.fijado !== b.fijado) return a.fijado ? -1 : 1;
    return new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime();
  }), [posts]);

  // Scroll infinito sobre la lista ya cargada. Mismo patrón que el feed de la
  // socia (IntersectionObserver + `rootMargin`), aunque aquí lo que se "pide"
  // es solo pintar más.
  useEffect(() => {
    const nodo = centinela.current;
    if (!nodo || visibles >= sortedPosts.length) return;
    const io = new IntersectionObserver(
      e => { if (e.some(x => x.isIntersecting)) setVisibles(v => v + PAGINA); },
      { rootMargin: '500px 0px' },
    );
    io.observe(nodo);
    return () => io.disconnect();
  }, [visibles, sortedPosts.length]);

  // Cuántas clientas hay en cada audiencia — con los datos reales que la
  // pantalla ya tiene. Sin esto, elegir "Se les caduca el bono" era elegir a
  // ciegas: puede que no haya ninguna.
  const recuentoAudiencia = useMemo(() => {
    if (!dataLoaded) return {};
    const mapa: Partial<Record<DestinatariosCampana, number>> = {};
    for (const seg of SEGMENTOS_AUDIENCIA) {
      mapa[seg.id] = resolverDestinatariasCampana(seg.id, { socios, suscripciones, recibos, estados: estadosClientas }).length;
    }
    return mapa;
  }, [dataLoaded, socios, suscripciones, recibos, estadosClientas]);

  // Las del chip «Activa» de Clientas (no «las que no están de baja»).
  const activeSocias = socios.filter(s => estadosClientas.get(s.id)?.estado === 'ACTIVA').slice(0, 8);
  const inicialesEstudio = studio?.nombre ? getInitials(studio.nombre) : 'TE';

  // ── Próximos eventos (derivados de sesiones reales) ────────────────────────
  const ahora = useMemo(() => new Date(), []);
  const proximosEventos = useMemo(() => sesiones
    .filter(s => !s.cancelada && new Date(s.inicio) > ahora)
    .sort((a, b) => a.inicio.localeCompare(b.inicio))
    .slice(0, 4)
    .map(s => ({
      id: s.id,
      titulo: tiposClase.find(t => t.id === s.tipoClaseId)?.nombre ?? 'Clase',
      cuando: new Date(s.inicio).toLocaleDateString('es-ES', { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
    })), [sesiones, tiposClase, ahora]);

  // ── Logros del mes (derivados de datos reales; se ocultan si no hay dato) ──
  const logrosMes = useMemo(() => {
    const out: { emoji: string; titulo: string; subtitulo: string }[] = [];
    const mes = ahora.getMonth(), anio = ahora.getFullYear();
    const conteo = new Map<string, number>();
    for (const r of reservas) {
      if (r.estado !== 'ASISTIDA') continue;
      const s = sesiones.find(x => x.id === r.sesionId);
      if (!s) continue;
      const d = new Date(s.inicio);
      if (d.getMonth() !== mes || d.getFullYear() !== anio) continue;
      conteo.set(s.tipoClaseId, (conteo.get(s.tipoClaseId) ?? 0) + 1);
    }
    const top = [...conteo.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) {
      const tipo = tiposClase.find(t => t.id === top[0]);
      out.push({ emoji: '🏆', titulo: 'Clase más popular', subtitulo: `${tipo?.nombre ?? 'Clase'} · ${top[1]} asistencia${top[1] !== 1 ? 's' : ''}` });
    }
    if (socios.length > 0 && conteosClientas) {
      const activas = conteosClientas.ACTIVA;
      out.push({ emoji: '🎯', titulo: 'Tasa de clientes activos', subtitulo: `${Math.round((activas / socios.length) * 100)}% (${activas} de ${socios.length})` });
    }
    const nueva = [...socios].sort((a, b) => (b.fechaAlta ?? '').localeCompare(a.fechaAlta ?? ''))[0];
    if (nueva) out.push({ emoji: '⭐', titulo: 'Última alta', subtitulo: `${nueva.nombre} ${nueva.apellidos}` });
    return out;
  }, [reservas, sesiones, tiposClase, socios, ahora, conteosClientas]);

  const topMiembros = useMemo(() => [...posts]
    .filter(p => p.autorId !== null)
    .sort((a, b) => (b.likes + b.comentariosCount) - (a.likes + a.comentariosCount))
    .slice(0, 3), [posts]);

  // ── Acciones ───────────────────────────────────────────────────────────────

  async function handleElegirImagen(file: File) {
    if (!studio?.id) return;
    setErrorImagen(null);
    setSubiendoImagen(true);
    // El id del fichero no es el del post (todavía no existe): basta con que
    // sea único dentro de la carpeta del estudio.
    const r = await subirImagenPostComunidad(studio.id, `post-${Date.now()}`, file);
    setSubiendoImagen(false);
    if ('error' in r) { setErrorImagen(r.error); return; }
    setImagenUrl(r.url);
  }

  function handlePublicar(texto: string, opts: OpcionesPublicar) {
    addPost(texto, opts);
    setImagenUrl(null);
    setVisibles(v => Math.max(v, PAGINA));
  }

  function handleToggleComments(postId: string) {
    setExpandedPosts(prev => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId); else next.add(postId);
      return next;
    });
  }

  async function handleAddComment(postId: string, texto: string) {
    // Optimista: se pinta al momento con un id temporal y se persiste; al volver
    // del servidor se sustituye por la fila real (o se revierte si falla).
    const tempId = `temp-${Date.now()}`;
    const optimista: Comment = { id: tempId, autorNombre: 'Tú', texto, creadoEn: new Date().toISOString() };
    setCommentsMap(prev => ({ ...prev, [postId]: [...(prev[postId] ?? []), optimista] }));

    const guardado = await dbAddComentarioComunidad(postId, texto);
    setCommentsMap(prev => {
      const lista = prev[postId] ?? [];
      const reconciliada = guardado
        ? lista.map(c => (c.id === tempId ? { id: guardado.id, autorNombre: guardado.autorNombre, texto: guardado.texto, creadoEn: guardado.creadoEn } : c))
        : lista.filter(c => c.id !== tempId); // falló → se revierte
      return { ...prev, [postId]: reconciliada };
    });
  }

  // Retirar un comentario (o volver a mostrarlo) sin esperar a una denuncia. Se
  // pinta cuando lo confirma el servidor: el aviso a quien lo escribió ya ha salido.
  async function handleRetirar(postId: string, comentarioId: string, retirar: boolean) {
    const r = await retirarComentarioComunidad(comentarioId, retirar);
    if ('error' in r) { showToastError(r.error); return; }
    setCommentsMap(prev => ({
      ...prev,
      [postId]: (prev[postId] ?? []).map(c => (c.id === comentarioId ? { ...c, ocultoEn: retirar ? new Date().toISOString() : null } : c)),
    }));
    showToast(retirar ? 'Comentario retirado. Ya no lo ve nadie más que quien lo escribió.' : 'Comentario visible otra vez.');
  }

  const aPintar = sortedPosts.slice(0, visibles);

  const avisos = (
    <>
    <ConfirmDialog
      open={borrarId !== null}
      onOpenChange={v => { if (!v) setBorrarId(null); }}
      titulo="¿Borrar esta publicación?"
      descripcion="Desaparece del tablón y del portal de tus clientes. No se puede deshacer."
      textoConfirmar="Borrar"
      destructivo
      onConfirm={() => { if (borrarId) deletePost(borrarId); setBorrarId(null); }}
    />
    {toastMsg && <Toast message={toastMsg} variant={toastVariant} onDismiss={dismissToast} />}
    </>
  );

  if (panelNuevo) {
    return (
      <>
        <ComunidadNueva
          cabecera={cabecera}
          cabeceraMovil={cabeceraMovil}
          posts={sortedPosts}
          cargado={dataLoaded}
          nombreEstudio={studio?.nombre ?? 'Tu estudio'}
          iniciales={inicialesEstudio}
          logo={studio?.logoUrl}
          slug={studio?.slug}
          recuento={recuentoAudiencia}
          comentariosDe={(post) => commentsMap[post.id]?.length || (post.comentariosCount ?? 0)}
          liked={likedPostIds}
          puedeTocar={(post) => puedeModerar || post.autorId === authUserId}
          imagenUrl={imagenUrl}
          subiendoImagen={subiendoImagen}
          errorImagen={errorImagen}
          onElegirImagen={file => void handleElegirImagen(file)}
          onQuitarImagen={() => { setImagenUrl(null); setErrorImagen(null); }}
          onPublicar={handlePublicar}
          onEditar={updatePost}
          onFijar={post => updatePost(post.id, post.texto, { fijado: !post.fijado })}
          onBorrar={setBorrarId}
          onDejarFuera={id => void ocultarFueraPost(id).then(ok => { if (ok) showToast('Ya no se ve fuera. Sigue en la app de tus clientes.'); else showToastError('No se ha podido quitar de fuera. Inténtalo otra vez.'); })}
          onLike={toggleLikePost}
          hilo={post => (
            <HiloComentarios
              postId={post.id}
              comments={commentsMap[post.id] ?? []}
              inicialesEstudio={inicialesEstudio}
              logoEstudio={studio?.logoUrl}
              onAddComment={handleAddComment}
              onRetirar={puedeModerar ? (comentarioId, retirar) => void handleRetirar(post.id, comentarioId, retirar) : undefined}
            />
          )}
          vacio={escribir => movil ? (
            <Vacio titulo="Tu tablón está en silencio" accion={<Boton tono="negro" onClick={escribir}>Escribir la primera</Boton>}>
              Lo que publiques aquí lo verán tus clientes en su portal, sin tener que abrir el correo.
              {EJEMPLOS_VACIO.map(e => <span key={e.accion} className="mv-hueco block"><strong>{e.accion}</strong> {e.cuando}</span>)}
            </Vacio>
          ) : (
            <PantallaVacia
              imagen="mensajeria"
              tono="magenta"
              Icono={Megaphone}
              titulo="Tu tablón está en silencio"
              texto="Lo que publiques aquí lo verán tus clientes en su portal, sin tener que abrir el correo."
              ejemplos={EJEMPLOS_VACIO}
              accion={{ label: 'Escribir la primera', onClick: escribir }}
            />
          )}
        />
        {avisos}
      </>
    );
  }

  return (
    <>
    <div className="flex flex-col gap-5 lg:flex-row">
      {/* ── Feed ──────────────────────────────────────────────────────────── */}
      <div className="space-y-4 lg:w-[65%]">
        <div ref={compositorRef}>
          <CompositorPost
            inicialesEstudio={inicialesEstudio}
            logoEstudio={studio?.logoUrl}
            recuentoAudiencia={recuentoAudiencia}
            subiendoImagen={subiendoImagen}
            imagenUrl={imagenUrl}
            errorImagen={errorImagen}
            onElegirImagen={file => void handleElegirImagen(file)}
            onQuitarImagen={() => { setImagenUrl(null); setErrorImagen(null); }}
            onPublicar={handlePublicar}
            publicando={false}
          />
        </div>

        {!dataLoaded && (
          <div className="space-y-4">
            <SkeletonPostPanel conImagen />
            <SkeletonPostPanel />
            <SkeletonPostPanel />
          </div>
        )}

        {dataLoaded && sortedPosts.length === 0 && (
          <FeedVacio
            onEmpezar={() => {
              compositorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              compositorRef.current?.querySelector('textarea')?.focus();
            }}
          />
        )}

        {dataLoaded && aPintar.map((post, i) => {
          const comentarios = commentsMap[post.id] ?? [];
          // Si hay comentarios cargados, ese es el recuento honesto; si no,
          // se respeta el contador sembrado (posts de demo antiguos). Sumar
          // ambos duplicaría al recargar.
          const total = comentarios.length > 0 ? comentarios.length : (post.comentariosCount ?? 0);
          // F-18: el post lo puede editar/borrar su autor, o quien modera —
          // nadie más, aunque antes el panel enseñaba el botón a cualquiera.
          const puedeTocarEstePost = puedeModerar || post.autorId === authUserId;
          return (
            <PostCardPanel
              key={post.id}
              post={post}
              indice={i % PAGINA}
              colorClass={AVATAR_COLORS[i % AVATAR_COLORS.length]}
              liked={likedPostIds.has(post.id)}
              comentarios={total}
              expandido={expandedPosts.has(post.id)}
              recuentoAudiencia={recuentoAudiencia}
              logoEstudio={studio?.logoUrl}
              nombreEstudio={studio?.nombre}
              onLike={toggleLikePost}
              onToggleComentarios={handleToggleComments}
              onEditar={puedeTocarEstePost ? updatePost : undefined}
              onBorrar={puedeTocarEstePost ? setBorrarId : undefined}
              onFijar={puedeTocarEstePost ? (id) => updatePost(id, post.texto, { fijado: !post.fijado }) : undefined}
            >
              <HiloComentarios
                postId={post.id}
                comments={comentarios}
                inicialesEstudio={inicialesEstudio}
                logoEstudio={studio?.logoUrl}
                onAddComment={handleAddComment}
                onRetirar={puedeModerar ? (comentarioId, retirar) => void handleRetirar(post.id, comentarioId, retirar) : undefined}
              />
            </PostCardPanel>
          );
        })}

        {dataLoaded && visibles < sortedPosts.length && (
          <div ref={centinela} className="space-y-4" aria-live="polite">
            <SkeletonPostPanel />
          </div>
        )}
      </div>

      {/* ── Lateral ───────────────────────────────────────────────────────── */}
      <div className="space-y-4 lg:w-[35%]">
        <TarjetaLateral titulo="Destacadas este mes">
          {topMiembros.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">Sin actividad todavía</p>
          ) : (
            <div className="space-y-3">
              {topMiembros.map((p, i) => (
                <div key={p.id} className="flex items-center gap-3">
                  <span className="w-4 text-[13px] font-bold tabular-nums text-muted-foreground">{i + 1}</span>
                  <Avatar initials={getInitials(p.autorNombre)} colorClass={AVATAR_COLORS[i % AVATAR_COLORS.length]} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-foreground">{p.autorNombre}</p>
                    <p className="text-[11.5px] text-muted-foreground">{p.likes + p.comentariosCount} interacciones</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TarjetaLateral>

        <TarjetaLateral titulo="Próximas clases">
          {proximosEventos.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No hay clases programadas próximamente</p>
          ) : (
            <div className="divide-y divide-border">
              {proximosEventos.map(ev => (
                <div key={ev.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-brand-medio" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-foreground">{ev.titulo}</p>
                    <p className="text-[12px] capitalize text-muted-foreground">{ev.cuando}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TarjetaLateral>

        <TarjetaLateral titulo="Clientes activos">
          {activeSocias.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">Sin clientes activos</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {activeSocias.map((socio, i) => (
                <span
                  key={socio.id}
                  title={`${socio.nombre} ${socio.apellidos}`.trim()}
                  className={cn(
                    'flex size-10 items-center justify-center rounded-full text-[12px] font-bold',
                    AVATAR_COLORS[i % AVATAR_COLORS.length],
                  )}
                >
                  {getInitials(socio.nombre)}
                </span>
              ))}
            </div>
          )}
        </TarjetaLateral>

        <TarjetaLateral titulo="Logros del mes">
          {logrosMes.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">Aún no hay datos suficientes este mes</p>
          ) : (
            <div className="space-y-3">
              {logrosMes.map(logro => (
                <div key={logro.titulo} className="flex items-start gap-3">
                  {panelNuevo && ICONO_LOGRO[logro.emoji]
                    ? <Baldosa tono={ICONO_LOGRO[logro.emoji].tono} Icono={ICONO_LOGRO[logro.emoji].Icono} tamano="sm" />
                    : <span aria-hidden className="mt-0.5 text-[20px] leading-none">{logro.emoji}</span>}
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-foreground">{logro.titulo}</p>
                    <p className="text-[12px] text-muted-foreground">{logro.subtitulo}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TarjetaLateral>
      </div>
    </div>
    {avisos}
    </>
  );
}

// ─── Lateral ────────────────────────────────────────────────────────────────

function TarjetaLateral({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  const panelNuevo = usePanelNuevo();
  const cabeza = LATERAL[titulo];
  if (panelNuevo && cabeza) {
    return (
      <section className="rounded-t-card border border-border bg-card p-4 shadow-t-card sm:p-5">
        <div className="mb-3.5 flex items-center gap-2.5">
          <span aria-hidden className="flex size-7 items-center justify-center rounded-[9px]" style={{ backgroundColor: TONOS[cabeza.tono], color: 'var(--card)' }}>
            <cabeza.Icono size={15} strokeWidth={2.2} />
          </span>
          <h2 className="text-[15px] font-semibold text-foreground">{titulo}</h2>
        </div>
        {children}
      </section>
    );
  }
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
      <h2 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{titulo}</h2>
      {children}
    </section>
  );
}

// ─── Hilo de comentarios ────────────────────────────────────────────────────

function HiloComentarios({
  postId,
  comments,
  inicialesEstudio,
  logoEstudio,
  onAddComment,
  onRetirar,
}: {
  postId: string;
  comments: Comment[];
  inicialesEstudio: string;
  logoEstudio?: string | null;
  onAddComment: (postId: string, texto: string) => void;
  /** Quien modera el tablón: retirar o volver a mostrar un comentario. */
  onRetirar?: (comentarioId: string, retirar: boolean) => void;
}) {
  const [draft, setDraft] = useState('');
  const movil = usePanelMovil();
  const panelNuevo = usePanelNuevo();

  function enviar() {
    const limpio = draft.trim();
    if (!limpio) return;
    onAddComment(postId, limpio);
    setDraft('');
  }

  if (movil) {
    return (
      <>
        {comments.length === 0 && <p className="mv-nota mv-hueco">Todavía no hay comentarios.</p>}
        {comments.map(c => (
          <div key={c.id} className="mv-fila" data-testid="comentario-panel" data-apagado={c.ocultoEn ? '' : undefined}>
            <Mosaico nombre={c.autorNombre} />
            <span className="mv-texto">
              <span className="mv-linea"><b>{c.autorNombre}</b><span className="mv-cuando">{timeAgo(c.creadoEn)}{c.ocultoEn && ' · Retirado'}</span></span>
              <span className="block break-words">{c.texto}</span>
              {onRetirar && !c.id.startsWith('temp-') && <button type="button" className="mv-enlace" onClick={() => onRetirar(c.id, !c.ocultoEn)}>{c.ocultoEn ? 'Volver a mostrar' : 'Retirar'}</button>}
            </span>
          </div>
        ))}
        <div className="mv-comentar">
          <textarea value={draft} onChange={e => setDraft(e.target.value)} placeholder="Escribe un comentario…" aria-label="Escribe un comentario" rows={1} className="mv-control" />
          <button type="button" className="mv-pastilla" data-negra disabled={!draft.trim()} onClick={enviar}>Comentar</button>
        </div>
      </>
    );
  }

  return (
    <div className="contenido-anim mt-3 space-y-3 border-t border-border pt-4">
      {comments.length === 0 && (
        <p className="text-[12.5px] text-muted-foreground">Todavía no hay comentarios.</p>
      )}
      {comments.map((c, i) => (
        <div key={c.id} className="flex items-start gap-2.5">
          <Avatar
            initials={getInitials(c.autorNombre)}
            colorClass={AVATAR_COLORS[i % AVATAR_COLORS.length]}
            size="sm"
          />
          <div data-testid="comentario-panel" className={cn('min-w-0 flex-1 rounded-xl rounded-tl-sm bg-muted px-3.5 py-2.5', c.ocultoEn && 'opacity-60')}>
            <div className="mb-0.5 flex items-baseline gap-2">
              <span className="text-[12.5px] font-bold text-foreground">{c.autorNombre}</span>
              <span className="text-[11px] text-muted-foreground">{timeAgo(c.creadoEn)}</span>
              {c.ocultoEn && <span className="text-[11px] font-semibold text-muted-foreground">· Retirado</span>}
              {onRetirar && !c.id.startsWith('temp-') && (
                <button
                  type="button"
                  onClick={() => onRetirar(c.id, !c.ocultoEn)}
                  className="ml-auto text-[11px] font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  {c.ocultoEn ? 'Volver a mostrar' : 'Retirar'}
                </button>
              )}
            </div>
            <p className="break-words text-[13px] leading-relaxed text-foreground">{c.texto}</p>
          </div>
        </div>
      ))}

      <div className="flex items-end gap-2.5 pt-1">
        <Avatar initials={inicialesEstudio} studio size="sm" logoUrl={logoEstudio} />
        <textarea
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); }
          }}
          placeholder="Escribe un comentario…"
          aria-label="Escribe un comentario"
          rows={1}
          className="flex-1 resize-none rounded-xl border border-border bg-card px-3.5 py-2.5 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-brand/60"
        />
        {panelNuevo ? <Button size="sm" disabled={!draft.trim()} onClick={enviar}>Comentar</Button> : (
        <button
          type="button"
          onClick={enviar}
          disabled={!draft.trim()}
          className={cn(
            'shrink-0 rounded-xl px-3.5 py-2.5 text-[12.5px] font-bold transition-all duration-200',
            'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
            draft.trim()
              ? 'bg-brand text-brand-foreground hover:brightness-95 active:scale-[.98]'
              : 'cursor-not-allowed bg-muted text-muted-foreground',
          )}
        >
          Comentar
        </button>
        )}
      </div>
    </div>
  );
}
