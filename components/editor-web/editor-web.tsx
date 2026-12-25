'use client';

// El editor de la página de reservas, con la disposición del editor de temas de
// Shopify: barra arriba, secciones a la izquierda, la página REAL en el centro
// (un iframe del mismo origen con `vista-previa=1`, así que no escribe nada) y
// los ajustes de lo seleccionado a la derecha.
//
// «Guardar» publica: lo que se ve en la vista previa es lo que verán las
// clientas. Se parte de lo PUBLICADO, no de borradores antiguos.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ExternalLink, Eye, EyeOff, GripVertical, LayoutList, PlusCircle, Settings, Trash2, X,
} from 'lucide-react';
import { CamposForm } from '@/components/theme/inspector-campos-form';
import { Interruptor } from '@/components/ui/interruptor';
import {
  fetchBloquesPublicado, fetchThemeParaEditar, guardarBloquesBorradorApi, publicarBloquesApi, publicarThemeApi,
} from '@/lib/api-client';
import {
  ajustesCambiados, ajustesDe, crearHistorial, deshacer, mover, registrar, rehacer, MENSAJE_BORRADOR, MENSAJE_LISTO,
  type AjustesPagina, type ClavePresentacion, type ClaveTexto, type Documento, type Historial,
} from '@/lib/editor-web/borrador';
import {
  DEFINICIONES_CATALOGO, definicionDe, esBloqueFijo, esBloqueOcultable, getBlockCatalogEntry,
  type BloqueHome, type BloqueSistemaId, type BloqueTipoCatalogo,
} from '@/lib/portal-home-bloques';
import {
  RESERVAR_AYUDA_MAX, RESERVAR_COMO_FUNCIONA_MAX, RESERVAR_CONFIRMACION_MAX, RESERVAR_CTA_MAX,
  RESERVAR_LISTA_ESPERA_MAX, RESERVAR_SOBRE_TEXTO_MAX, RESERVAR_SOBRE_TITULO_MAX, RESERVAR_SUBTITULO_MAX,
  RESERVAR_TITULAR_MAX, RESERVAR_VACIO_TEXTO_MAX, RESERVAR_VACIO_TITULO_MAX,
} from '@/lib/theme-schema';
import { mensajeSeguro, ERROR_RED } from '@/lib/errores';
import { uid, cn } from '@/lib/utils';
import { useStudio } from '@/lib/studio-context';
import { Marco, PAGINAS, campo, icono, type PaginaEditor, type PropsPagina } from './marco';
import { PaginaWidgets } from './pagina-widgets';
import { PaginaApp } from './pagina-app';
import { PortadaApp } from '@/components/apariencia/guardado-al-momento';

type CampoTexto = { clave: ClaveTexto; etiqueta: string; max: number; largo?: boolean };

/** Un interruptor con lo que hace de verdad: los mismos nombres que en Configuración. */
type Opcion = { clave: ClavePresentacion; etiqueta: string; ayuda: string };

/** Lo que se edita al seleccionar cada sección fija de la página. */
const DE_SECCION: Partial<Record<BloqueSistemaId, {
  textos?: CampoTexto[]; opciones?: Opcion[]; opcionesPrimero?: boolean; redes?: boolean; foto?: boolean;
  nota?: string; enlace?: { href: string; texto: string };
}>> = {
  reservarPortada: {
    foto: true,
    textos: [
      { clave: 'reservarTitular', etiqueta: 'Titular', max: RESERVAR_TITULAR_MAX },
      { clave: 'reservarSubtitulo', etiqueta: 'Subtítulo', max: RESERVAR_SUBTITULO_MAX, largo: true },
      { clave: 'reservarCta', etiqueta: 'Texto del botón', max: RESERVAR_CTA_MAX },
    ],
    opciones: [
      { clave: 'reservarLogoHorizontal', etiqueta: 'Tu logo a lo ancho', ayuda: 'En lugar de la inicial y el nombre. Solo cambia algo si tu logo es alargado.' },
    ],
  },
  reservarHorario: {
    opcionesPrimero: true,
    opciones: [
      { clave: 'reservarFotoAncha', etiqueta: 'Fotos de actividad grandes', ayuda: 'En la lista de clases. Solo en las actividades que tienen foto propia.' },
      { clave: 'reservarSinDescripcion', etiqueta: 'Descripción solo al elegir', ayuda: 'La lista queda más corta.' },
      { clave: 'reservarSinInstructor', etiqueta: 'Ocultar instructores', ayuda: 'Sin nombres ni filtro de instructor.' },
      { clave: 'reservarFiltroDesplegable', etiqueta: 'Filtro de actividad en un desplegable', ayuda: 'En lugar de la fila de botones.' },
    ],
    textos: [
      { clave: 'reservarComoFunciona', etiqueta: 'Rótulo de «Cómo funciona»', max: RESERVAR_COMO_FUNCIONA_MAX },
      { clave: 'reservarVacioTitulo', etiqueta: 'Sin clases: título', max: RESERVAR_VACIO_TITULO_MAX },
      { clave: 'reservarVacioTexto', etiqueta: 'Sin clases: texto', max: RESERVAR_VACIO_TEXTO_MAX },
      { clave: 'reservarConfirmacion', etiqueta: 'Reserva confirmada', max: RESERVAR_CONFIRMACION_MAX },
      { clave: 'reservarListaEspera', etiqueta: 'En lista de espera', max: RESERVAR_LISTA_ESPERA_MAX, largo: true },
    ],
  },
  reservarBonos: {
    nota: 'Aquí salen tus bonos y cuotas a la venta. Nombres y precios se cambian en su pantalla.',
    enlace: { href: '/productos', texto: 'Editar bonos y precios' },
  },
  reservarSobre: {
    nota: 'Sin texto, esta sección no se ve.',
    textos: [
      { clave: 'reservarSobreTitulo', etiqueta: 'Título', max: RESERVAR_SOBRE_TITULO_MAX },
      { clave: 'reservarSobreTexto', etiqueta: 'Texto', max: RESERVAR_SOBRE_TEXTO_MAX, largo: true },
    ],
  },
  reservarCifras: { nota: 'Se calculan solas con tus clases y tu equipo. Puedes moverla u ocultarla.' },
  reservarContacto: {
    textos: [{ clave: 'reservarAyuda', etiqueta: 'Ayuda del pie', max: RESERVAR_AYUDA_MAX }],
    redes: true,
    nota: 'El teléfono, el correo y la dirección son los de tu estudio.',
    enlace: { href: '/configuracion?tab=estudio', texto: 'Editar los datos del estudio' },
  },
};

const REDES = [
  ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['tiktok', 'TikTok'], ['whatsapp', 'WhatsApp'],
] as const;

/** Dónde se cambia lo que se publica al momento y no pasa por «Guardar». */
const EN_OTRA_PANTALLA = [
  { href: '/configuracion?tab=marca', texto: 'Logo y favicon' },
  { href: '/configuracion/apariencia', texto: 'Colores y tipografía' },
] as const;

/** La app solo deja mover o borrar secciones; las ancladas se quedan. */
const anclado = (b: BloqueHome) => esBloqueFijo(b) || (b.kind === 'sistema' && ['reservarPortada', 'reservarHorario', 'reservarContacto'].includes(b.sistemaId));
const nombreDe = (b: BloqueHome) => definicionDe(b)?.nombre ?? 'Sección';
const idEnPagina = (b: BloqueHome) => (b.kind === 'sistema' ? b.sistemaId.replace(/^reservar/, '').toLowerCase() : b.id);

// Los tres grupos del árbol, como en el editor de temas: lo que va arriba, el
// contenido (lo único donde se añade y se reordena) y el pie.
const GRUPOS = [
  { id: 'encabezado', nombre: 'Encabezado' },
  { id: 'plantilla', nombre: 'Plantilla' },
  { id: 'pie', nombre: 'Pie de página' },
] as const;
const grupoDe = (b: BloqueHome): (typeof GRUPOS)[number]['id'] => {
  if (b.kind !== 'sistema') return 'plantilla';
  return b.sistemaId === 'reservarPortada' ? 'encabezado' : b.sistemaId === 'reservarContacto' ? 'pie' : 'plantilla';
};

export function EditorWeb({ slug }: { slug: string }) {
  const [pagina, setPagina] = useState<PaginaEditor>(() => {
    const p = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('pagina');
    return PAGINAS.find((x) => x.id === p)?.id ?? 'reservas';
  });
  const Pagina = pagina === 'widgets' ? PaginaWidgets : pagina === 'app' ? PaginaApp : PaginaReservas;
  return <Pagina key={pagina} slug={slug} onPagina={setPagina} />;
}

function PaginaReservas({ slug, onPagina }: PropsPagina) {
  const { studio } = useStudio();
  const enCadena = !!studio?.cadenaId;
  const foto = studio ? studio.imagenBienvenidaUrl ?? null : undefined;
  const [avisoFoto, setAvisoFoto] = useState<{ texto: string; error: boolean } | null>(null);
  const [hist, setHist] = useState<Historial<Documento> | null>(null);
  const [publicado, setPublicado] = useState<Documento | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [modo, setModo] = useState<'secciones' | 'ajustes'>('secciones');
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [movil, setMovil] = useState(false);
  const [catalogo, setCatalogo] = useState(false);
  const marco = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let vivo = true;
    Promise.all([fetchBloquesPublicado('reservar', true), fetchThemeParaEditar()])
      .then(([bloques, tema]) => {
        if (!vivo) return;
        const doc: Documento = { bloques, ajustes: ajustesDe(tema) };
        setPublicado(doc);
        setHist(crearHistorial(doc));
      })
      .catch(() => { if (vivo) setError('No se ha podido abrir el editor. Recarga la página.'); });
    return () => { vivo = false; };
  }, []);

  const doc = hist?.presente ?? null;
  const cambios = useMemo(() => (doc && publicado ? {
    bloques: JSON.stringify(doc.bloques) !== JSON.stringify(publicado.bloques),
    ajustes: ajustesCambiados(publicado.ajustes, doc.ajustes),
  } : null), [doc, publicado]);
  const hayCambios = !!cambios && (cambios.bloques || Object.keys(cambios.ajustes).length > 0);

  const editar = useCallback((cambio: (d: Documento) => Documento, clave?: string) => {
    setGuardado(false);
    setError(null);
    setAvisoFoto(null);
    setHist((h) => (h ? registrar(h, cambio(h.presente), clave) : h));
  }, []);
  const editarBloques = (cambio: (b: BloqueHome[]) => BloqueHome[], clave?: string) =>
    editar((d) => ({ ...d, bloques: cambio(d.bloques) }), clave);
  const editarAjuste = <K extends keyof AjustesPagina>(k: K, v: AjustesPagina[K], clave?: string) =>
    editar((d) => ({ ...d, ajustes: { ...d.ajustes, [k]: v } }), clave);

  /** Cada vez que la página de dentro está lista se vuelve a enganchar a ella. */
  const [cargas, setCargas] = useState(0);

  // ── Vista previa ─────────────────────────────────────────────────────────
  const enviar = useCallback(() => {
    if (!doc) return;
    marco.current?.contentWindow?.postMessage({ type: MENSAJE_BORRADOR, ...doc, foto }, window.location.origin);
  }, [doc, foto]);
  useEffect(() => { enviar(); }, [enviar]);
  useEffect(() => {
    function onMsg(e: MessageEvent) {
      if (e.origin !== window.location.origin || e.source !== marco.current?.contentWindow || e.data?.type !== MENSAJE_LISTO) return;
      // La página ya responde (aunque sus fotos sigan cargando): se le manda el
      // borrador y se escuchan sus clics sin esperar al `load`.
      setCargas((n) => n + 1);
      enviar();
    }
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [enviar]);

  // Clic en la vista previa → se selecciona la sección. Mismo origen: se escucha
  // en su documento, sin que la página tenga que saber nada del editor.
  const bloquesRef = useRef<BloqueHome[]>([]);
  useEffect(() => { bloquesRef.current = doc?.bloques ?? []; }, [doc]);
  useEffect(() => {
    const d = marco.current?.contentDocument;
    if (!d) return;
    function onClick(e: Event) {
      const el = (e.target as Element | null)?.closest?.('[data-editor-seccion]');
      if (!el) return;
      const marca = el.getAttribute('data-editor-seccion');
      const b = bloquesRef.current.find((x) => idEnPagina(x) === marca);
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      setModo('secciones');
      setSeleccion(b.id);
    }
    d.addEventListener('click', onClick, true);
    return () => d.removeEventListener('click', onClick, true);
  }, [cargas]);

  // El contorno azul de la sección seleccionada, como un <style> en la página.
  const elegido = doc?.bloques.find((b) => b.id === seleccion) ?? null;
  const marcaElegida = elegido ? idEnPagina(elegido) : null;
  useEffect(() => {
    const d = marco.current?.contentDocument;
    if (!d?.head) return;
    let estilo = d.getElementById('editor-seleccion');
    if (!estilo) {
      estilo = d.createElement('style');
      estilo.id = 'editor-seleccion';
      d.head.appendChild(estilo);
    }
    const sel = marcaElegida ? `[data-editor-seccion="${CSS_ID(marcaElegida)}"]` : null;
    estilo.textContent = `[data-editor-seccion]{cursor:pointer}${sel ? `${sel}{outline:2px solid #005bd3;outline-offset:-2px}` : ''}`;
    if (sel) d.querySelector(sel)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [marcaElegida, cargas]);

  // ── Guardar ──────────────────────────────────────────────────────────────
  async function guardar() {
    if (!doc || !cambios || guardando) return;
    setGuardando(true);
    setError(null);
    const enviado = doc;
    try {
      // Primero los textos: es lo que el servidor puede rechazar (plan, contraste), y así no queda publicado a medias.
      if (Object.keys(cambios.ajustes).length > 0) {
        const r = await publicarThemeApi(cambios.ajustes);
        if (!r.ok) throw new Error(r.errores[0]?.mensaje ?? 'No se ha podido publicar.');
        setPublicado((p) => (p ? { ...p, ajustes: enviado.ajustes } : p));
      }
      if (cambios.bloques) {
        await guardarBloquesBorradorApi('reservar', enviado.bloques);
        await publicarBloquesApi('reservar');
        setPublicado((p) => (p ? { ...p, bloques: enviado.bloques } : p));
      }
      setGuardado(true);
    } catch (e) {
      setError(mensajeSeguro((e as Error).message, ERROR_RED));
    } finally {
      setGuardando(false);
    }
  }

  // ── Secciones ────────────────────────────────────────────────────────────
  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  function alSoltar({ active, over }: DragEndEvent) {
    if (over) editarBloques((b) => mover(b, String(active.id), String(over.id), anclado));
  }
  function anadir(kind: BloqueTipoCatalogo, preset?: Record<string, unknown>) {
    const entrada = getBlockCatalogEntry(kind);
    if (!entrada) return;
    const nuevo = { id: uid(), kind, config: { ...entrada.defaultConfig, ...(preset ?? {}) } } as BloqueHome;
    // Antes del pie, que es donde se espera una sección nueva.
    editarBloques((b) => {
      const pie = b.findIndex((x) => x.kind === 'sistema' && x.sistemaId === 'reservarContacto');
      return pie < 0 ? [...b, nuevo] : [...b.slice(0, pie), nuevo, ...b.slice(pie)];
    });
    setCatalogo(false);
    setSeleccion(nuevo.id);
  }
  const cambiarBloque = (nuevo: BloqueHome, clave: string) =>
    editarBloques((b) => b.map((x) => (x.id === nuevo.id ? nuevo : x)), `${nuevo.id}:${clave}`);

  const definicion = elegido ? definicionDe(elegido) : undefined;
  const deSeccion = elegido?.kind === 'sistema' ? DE_SECCION[elegido.sistemaId] : undefined;

  return (
    <Marco
      pagina="reservas" onPagina={onPagina}
      modos={(
        <>
          <button type="button" onClick={() => setModo('secciones')} className={cn(icono, modo === 'secciones' && 'bg-muted text-primary')} aria-label="Secciones" aria-pressed={modo === 'secciones'}><LayoutList size={18} /></button>
          <button type="button" onClick={() => setModo('ajustes')} className={cn(icono, modo === 'ajustes' && 'bg-muted text-primary')} aria-label="Ajustes de la página" aria-pressed={modo === 'ajustes'}><Settings size={18} /></button>
        </>
      )}
      historia={{
        puedeDeshacer: !!hist?.pasado.length, puedeRehacer: !!hist?.futuro.length,
        deshacer: () => setHist((h) => h && deshacer(h)), rehacer: () => setHist((h) => h && rehacer(h)),
      }}
      movil={{ activo: movil, alternar: () => setMovil((m) => !m) }}
      verHref={`/reservar/${slug}`}
      guardar={{ onClick: guardar, disabled: !hayCambios || guardando, guardando }}
      hayCambios={hayCambios}
      aviso={error ? { texto: error, error: true } : guardado ? { texto: 'Guardado. Tus clientas ya lo ven.', error: false } : avisoFoto}
      izquierda={(
        <>
          {!doc ? (
            <p className="p-4 text-sm text-muted-foreground">Cargando…</p>
          ) : modo === 'secciones' ? (
            <div className="p-2">
              <h2 className="px-2 py-2 text-[13px] font-semibold">Página de reservas</h2>
              {enCadena && (
                <p className="mx-2 mb-2 rounded-lg bg-muted p-2 text-[12px] text-muted-foreground">
                  El orden y las secciones que añades son de todas las sedes de tu cadena. La foto, los textos y las opciones de las secciones fijas, solo de esta.
                </p>
              )}
              <DndContext sensors={sensores} collisionDetection={closestCenter} onDragEnd={alSoltar}>
                <SortableContext items={doc.bloques.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                  {GRUPOS.map((g) => (
                    <section key={g.id} aria-label={g.nombre} className="border-t border-border py-2 first:border-t-0">
                      <h3 className="px-2 py-1 text-[13px] font-semibold">{g.nombre}</h3>
                      <ul>
                        {doc.bloques.filter((b) => grupoDe(b) === g.id).map((b) => (
                          <Fila
                            key={b.id} bloque={b} elegido={b.id === seleccion}
                            onElegir={() => setSeleccion(b.id)}
                            onOcultar={() => editarBloques((l) => l.map((x) => (x.id === b.id ? { ...x, oculto: !x.oculto } : x)))}
                            onBorrar={() => {
                              editarBloques((l) => l.filter((x) => x.id !== b.id));
                              if (seleccion === b.id) setSeleccion(null);
                            }}
                          />
                        ))}
                      </ul>
                      {g.id === 'plantilla' && (
                        <>
                          <button type="button" onClick={() => setCatalogo((c) => !c)} aria-expanded={catalogo} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-medium text-[#005bd3] hover:bg-muted">
                            <PlusCircle size={16} /> Agregar sección
                          </button>
                          {catalogo && (
                            <ul className="mt-1 rounded-lg border border-border p-1">
                              {DEFINICIONES_CATALOGO.filter((d) => d.id !== 'contenedor').flatMap((d) =>
                                (d.presets?.length ? d.presets : [{ nombre: d.nombre, config: undefined }]).map((p) => (
                                  <li key={`${d.id}:${p.nombre}`}>
                                    <button type="button" onClick={() => anadir(d.id as BloqueTipoCatalogo, p.config)} className="w-full rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-muted">
                                      {p.nombre}
                                    </button>
                                  </li>
                                )))}
                            </ul>
                          )}
                        </>
                      )}
                    </section>
                  ))}
                </SortableContext>
              </DndContext>
            </div>
          ) : (
            <div className="space-y-5 p-4">
              <h2 className="text-[13px] font-semibold">Ajustes de la página</h2>
              <p className="text-[12.5px] text-muted-foreground">
                Los textos, la foto y las opciones de cada parte se editan al pinchar su sección, en la lista o en la vista previa.
              </p>
              <div className="space-y-1 border-t border-border pt-3">
                <p className="text-[12px] text-muted-foreground">Se cambian en su propia pantalla y se publican al momento:</p>
                {EN_OTRA_PANTALLA.map((e) => (
                  <a key={e.href} href={e.href} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-[13px] font-medium text-[#005bd3]">
                    {e.texto} <ExternalLink size={13} />
                  </a>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      derecha={modo === 'secciones' && elegido && (
          <aside className="max-h-[40%] shrink-0 overflow-y-auto rounded-xl border border-border bg-background md:max-h-none md:w-[300px]" aria-label={`Ajustes de ${nombreDe(elegido)}`}>
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
              <h2 className="truncate text-[13px] font-semibold">{nombreDe(elegido)}</h2>
              <button type="button" onClick={() => setSeleccion(null)} className={icono} aria-label="Cerrar los ajustes"><X size={16} /></button>
            </div>
            <div className="space-y-4 p-4">
              {deSeccion?.foto && (
                <PortadaApp
                  nota="Es también la portada de tu app. Se guarda al subirla, sin esperar a «Guardar»."
                  onAviso={(x) => setAvisoFoto({ texto: x.texto, error: x.tipo === 'error' })}
                  onCambiada={() => setGuardado(false)}
                />
              )}
              {/* En el horario mandan los interruptores; en el resto, los textos. */}
              <div className={cn('flex gap-4', deSeccion?.opcionesPrimero ? 'flex-col-reverse' : 'flex-col')}>
                <div className="space-y-4 empty:hidden">
              {deSeccion?.textos?.map((c) => {
                const Control = c.largo ? 'textarea' : 'input';
                return (
                  <label key={c.clave} className="block text-[12.5px]">
                    <span className="mb-1 block">{c.etiqueta}</span>
                    <Control
                      className={campo} maxLength={c.max} value={doc!.ajustes[c.clave]} placeholder="El de siempre"
                      onChange={(e) => editarAjuste(c.clave, e.target.value, c.clave)}
                    />
                  </label>
                );
              })}
                </div>
                <div className="space-y-4 empty:hidden">
              {deSeccion?.opciones?.map((p) => (
                <div key={p.clave} className="flex items-start justify-between gap-3 text-[13px]">
                  <span>
                    {p.etiqueta}
                    <span className="block text-[12px] text-muted-foreground">{p.ayuda}</span>
                  </span>
                  <Interruptor on={doc!.ajustes[p.clave]} onChange={(v) => editarAjuste(p.clave, v)} ariaLabel={p.etiqueta} />
                </div>
              ))}
                </div>
              </div>
              {deSeccion?.redes && REDES.map(([red, etiqueta]) => (
                <label key={red} className="block text-[12.5px]">
                  <span className="mb-1 block">{etiqueta}</span>
                  <input
                    className={campo} value={doc!.ajustes.redesSociales[red]}
                    onChange={(e) => editarAjuste('redesSociales', { ...doc!.ajustes.redesSociales, [red]: e.target.value }, red)}
                  />
                </label>
              ))}
              {definicion && definicion.campos.length > 0 && (
                <CamposForm
                  key={elegido.id}
                  campos={definicion.campos}
                  valores={(elegido.config ?? {}) as Record<string, unknown>}
                  prefijoSubida={elegido.id}
                  onChange={(config, id) => cambiarBloque({ ...elegido, config } as BloqueHome, id)}
                />
              )}
              {deSeccion?.nota && <p className="text-[12.5px] text-muted-foreground">{deSeccion.nota}</p>}
              {deSeccion?.enlace && (
                <a href={deSeccion.enlace.href} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-[13px] font-medium text-[#005bd3]">
                  {deSeccion.enlace.texto} <ExternalLink size={13} />
                </a>
              )}
              {!anclado(elegido) && elegido.kind !== 'sistema' && (
                <button
                  type="button" className="flex items-center gap-2 text-[13px] font-semibold text-destructive"
                  onClick={() => { editarBloques((l) => l.filter((x) => x.id !== elegido.id)); setSeleccion(null); }}
                >
                  <Trash2 size={15} /> Eliminar sección
                </button>
              )}
            </div>
          </aside>
        )}
    >
          <iframe
            ref={marco}
            src={`/reservar/${encodeURIComponent(slug)}?vista-previa=1`}
            title="Vista previa de la página de reservas"
            onLoad={() => { setCargas((n) => n + 1); enviar(); }}
            className={cn('h-full rounded-xl border border-border bg-background', movil ? 'w-[390px] max-w-full' : 'w-full')}
          />
    </Marco>
  );
}

/** Un id dentro de un selector de atributo: sin comillas ni barras. */
const CSS_ID = (id: string) => id.replace(/["\\]/g, '');

function Fila({ bloque, elegido, onElegir, onOcultar, onBorrar }: {
  bloque: BloqueHome; elegido: boolean; onElegir: () => void; onOcultar: () => void; onBorrar: () => void;
}): ReactNode {
  const fijo = anclado(bloque);
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: bloque.id, disabled: fijo });
  const nombre = nombreDe(bloque);
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('group flex items-center gap-1 rounded-lg pr-1', elegido ? 'bg-[#005bd3] text-white' : 'hover:bg-muted')}
    >
      {fijo ? <span className="w-6" /> : (
        <button type="button" className="w-6 cursor-grab touch-none opacity-60" aria-label={`Mover ${nombre}`} {...attributes} {...listeners}>
          <GripVertical size={14} className="mx-auto" />
        </button>
      )}
      <button type="button" onClick={onElegir} className={cn('min-w-0 flex-1 truncate py-2 text-left text-[13px]', bloque.oculto && 'opacity-50')}>
        {nombre}
      </button>
      {bloque.kind !== 'sistema' && (
        <button type="button" onClick={onBorrar} className="grid size-7 place-items-center rounded-md" aria-label={`Eliminar ${nombre}`}><Trash2 size={14} /></button>
      )}
      {esBloqueOcultable(bloque) && (
        <button type="button" onClick={onOcultar} className="grid size-7 place-items-center rounded-md" aria-label={bloque.oculto ? `Mostrar ${nombre}` : `Ocultar ${nombre}`}>
          {bloque.oculto ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      )}
    </li>
  );
}
