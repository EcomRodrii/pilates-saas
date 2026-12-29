'use client';

// La app de la alumna dentro del editor: estilo, color y tipografía sobre la app
// real, con las mismas piezas que «Apariencia de tu app». Fotos y título de
// entrada se editan aquí y conservan su guardado inmediato.

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useEditorComun } from './contexto-editor';
import type { ContenidoEnBorrador } from '@/lib/student/borrador-contenido';
import { hrefEditor, seccionDe, origenDe, estadoSinNext, type SeccionApp } from '@/lib/editor-web/navegacion';
import dynamic from 'next/dynamic';
import { useRol } from '@/lib/permisos';
import { Check, ExternalLink } from 'lucide-react';
import {
  CampoColor, ColorPropio, Segmentado, VistaPrevia, borradorDe, mismaApp,
  type Borrador, type PantallaId,
} from '@/components/apariencia/editor-apariencia-app';
import { MuestraEstilo } from '@/components/apariencia/muestra-estilo';
import { PortadaApp, TituloEntrada } from '@/components/apariencia/guardado-al-momento';
import { AppEnElMovil } from '@/components/apariencia/app-en-el-movil';
import { MiAppDeTienda } from '@/components/apariencia/mi-app-de-tienda';
import { useInterruptor } from '@/lib/estudio/interruptores-cliente';
import { useStudio } from '@/lib/studio-context';
import { tieneFeature } from '@/lib/billing/entitlements';
import { fetchThemeParaEditar, publicarThemeApi } from '@/lib/api-client';
import { activacionPendiente } from '@/lib/theme-publicar-campos';
import { leerPaginaPublica } from '@/lib/pagina-publica-cliente';
import { ESTILOS, TIPOGRAFIAS, estiloPorId, temaAppCssText, type AparienciaApp } from '@/lib/student/apariencia';
import { TEXTO_RESERVAS_Y_WIDGET, TEXTO_SECUNDARIO } from '@/lib/student/textos-apariencia';
import { PALETAS } from '@/lib/apariencia/paletas';
import { crearHistorial, deshacer, registrar, rehacer, type Historial } from '@/lib/editor-web/borrador';
import { mensajeSeguro, ERROR_RED } from '@/lib/errores';
import { cn } from '@/lib/utils';
import type { ThemeConfig } from '@/lib/theme-schema';
import { camposApp } from '@/lib/editor-web/apariencia';
import { mismoBanner } from '@/lib/banner-app';
import { PanelBanner } from './panel-banner';
import { Marco, type PropsPagina } from './marco';

const ContenidoDeTuApp = dynamic(() => import('@/components/configuracion/contenido-app/contenido-de-tu-app').then(m => m.ContenidoDeTuApp));
const SeccionesDelInicio = dynamic(() => import('@/components/configuracion/contenido-app/secciones-del-inicio').then(m => m.SeccionesDelInicio));
const TabDescubre = dynamic(() => import('@/components/configuracion/tab-descubre').then(m => m.TabDescubre));

const HEX = /^#[0-9a-fA-F]{6}$/;
const rotulo = 'text-[13px] font-semibold';
const ARBOL: Array<{ grupo: string; secciones: Array<[SeccionApp, string]> }> = [
  { grupo: 'Inicio', secciones: [['banner', 'Banner'], ['inicio', 'Contenido del inicio']] },
  { grupo: 'Diseño', secciones: [['estilo', 'Estilo'], ['color', 'Colores'], ['letra', 'Tipografía']] },
  { grupo: 'Más', secciones: [['entrada', 'Entrada'], ['fotos', 'Fotos'], ['instalar', 'Instalar']] },
];
const OTRAS_FOTOS = [
  { href: '/configuracion?tab=marca#logo-y-favicon', titulo: 'Logo' },
  { href: '/configuracion?tab=clases', titulo: 'Fotos de tus clases' },
  { href: '/equipo', titulo: 'Fotos de tu equipo' },
];

export function PaginaApp({ slug, onPagina }: PropsPagina) {
  const editor = useEditorComun();
  const params = useSearchParams();
  const rol = useRol();
  const soloContenido = rol !== 'PROPIETARIO';
  const [seccion, setSeccion] = useState(() => soloContenido ? 'inicio' : seccionDe(params.get('seccion')));
  const [inicioVisitado, setInicioVisitado] = useState(seccion === 'inicio');
  const { studio, bannersPortal, contenidoPortal } = useStudio();
  const pedirApp = useInterruptor('pedirApp', studio?.id);
  const contenidoNuevo = useInterruptor('miWebNueva', studio?.id);
  const [publicado, setPublicado] = useState<ThemeConfig | null>(null);
  const [hist, setHist] = useState<Historial<Borrador> | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; error: boolean } | null>(null);
  const [publicando, setPublicando] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [pantalla, setPantalla] = useState<PantallaId>('inicio');
  const [paginaOculta, setPaginaOculta] = useState(false);
  const [tituloPendiente, setTituloPendiente] = useState(false);
  const [contenidoPendiente, setContenidoPendiente] = useState(false);

  useEffect(() => {
    let vivo = true;
    fetchThemeParaEditar()
      .then((t) => { if (vivo) { setPublicado(t); setHist(crearHistorial(borradorDe(t))); } })
      .catch(() => { if (vivo) setAviso({ texto: 'No hemos podido leer la apariencia de tu app.', error: true }); }); // toast-no-es-error: se pinta en rojo por `error`
    void leerPaginaPublica().then((e) => { if (vivo) setPaginaOculta(e?.oculta === true); });
    return () => { vivo = false; };
  }, []);

  const b = hist?.presente ?? null;
  const hayBorrador = b !== null;
  const inicial = useMemo(() => (publicado ? borradorDe(publicado) : null), [publicado]);
  const hayCambios = !!b && !!inicial && !!publicado && (b.primary !== inicial.primary || b.secondary !== inicial.secondary || !mismaApp(b.app, inicial.app) || !mismoBanner(b.banner, inicial.banner) || activacionPendiente(publicado));
  const coloresValidos = !!b && [b.primary, b.secondary, b.app.acento, b.app.botonColor].every((c) => c === undefined || HEX.test(c));
  const incluidoEnPlan = !!studio && tieneFeature(studio, 'marca');
  const css = useMemo(
    () => (b ? temaAppCssText(HEX.test(b.primary) ? b.primary : publicado?.primary, b.app, '.student-app.student-app', { completo: true }) : ''),
    [b, publicado],
  );
  // Lo de «Contenido del inicio» se guarda al momento: la app del marco se vuelve a pedir para enseñarlo.
  // Con el editor nuevo, tarjetas y mensaje llegan al marco como borrador y no hace falta recargarlo.
  const [contenidoVista, setContenidoVista] = useState<ContenidoEnBorrador>();
  // Fuera de «Contenido del inicio» el borrador se sigue viendo, pero la app no baja hasta él.
  const contenidoEnApp = useMemo(() => (contenidoVista && seccion !== 'inicio' ? { ...contenidoVista, foco: undefined } : contenidoVista), [contenidoVista, seccion]);
  const huellaContenido = JSON.stringify([contenidoNuevo ? null : [bannersPortal, contenidoPortal], studio?.appMuestraProgreso, studio?.appPideValoracion]);
  const huellaVista = useRef<string | null>(null);
  const [versionContenido, setVersionContenido] = useState(0);
  useEffect(() => {
    if (!inicioVisitado) return;
    if (huellaVista.current === null) { huellaVista.current = huellaContenido; return; }
    if (huellaVista.current === huellaContenido) return;
    const t = setTimeout(() => { huellaVista.current = huellaContenido; setVersionContenido((n) => n + 1); }, 1200);
    return () => clearTimeout(t);
  }, [huellaContenido, inicioVisitado]);

  useEffect(() => {
    if (editor.activa !== 'app') return;
    const s = soloContenido ? 'inicio' : seccionDe(params.get('seccion'));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSeccion(s);
    if (s === 'inicio') setInicioVisitado(true);
    setPantalla(s === 'entrada' ? 'datos' : s === 'fotos' ? 'entrada' : 'inicio');
  }, [editor.activa, params, hayBorrador, soloContenido]);

  function cambiar(cambio: (x: Borrador) => Borrador, clave?: string) {
    setAviso(null);
    setHist((h) => (h ? registrar(h, cambio(h.presente), clave) : h));
  }
  const setApp = (c: Partial<AparienciaApp>, clave?: string) => cambiar((x) => ({ ...x, app: { ...x.app, ...c } }), clave);

  async function publicar() {
    if (!b || !publicado || !inicial || rol !== 'PROPIETARIO') return;
    setPublicando(true);
    setAviso(null);
    try {
      const res = await publicarThemeApi(camposApp(publicado, b));
      if (!res.ok) throw new Error(res.errores[0]?.mensaje ?? 'Ese color no tiene contraste suficiente para leerse encima.');
      setPublicado(res.theme);
      setHist(crearHistorial(borradorDe(res.theme)));
      window.dispatchEvent(new CustomEvent('tentare-theme-changed'));
      setRecarga((n) => n + 1);
      editor.publicado();
      setAviso({ texto: 'Guardado. Tus clientes ya ven tu app así.', error: false });
    } catch (e) {
      setAviso({ texto: mensajeSeguro((e as Error).message, ERROR_RED), error: true });
    } finally {
      setPublicando(false);
    }
  }

  return (
    <Marco
      pagina="app" onPagina={onPagina}
      historia={{
        puedeDeshacer: !!hist?.pasado.length, puedeRehacer: !!hist?.futuro.length,
        deshacer: () => setHist((h) => h && deshacer(h)), rehacer: () => setHist((h) => h && rehacer(h)),
      }}
      verHref={`/portal/${slug}`}
      guardar={{ onClick: publicar, disabled: !hayCambios || !coloresValidos || !incluidoEnPlan || rol !== 'PROPIETARIO' || publicando, guardando: publicando }}
      hayCambios={hayCambios || tituloPendiente || contenidoPendiente}
      aviso={aviso}
      izquierda={soloContenido ? <p className="p-4 text-sm">Contenido del inicio de tu app. La apariencia y la publicación de marca las gestiona la persona propietaria.</p> : !b ? <p className="p-4 text-sm text-muted-foreground">Cargando…</p> : (
        <div className="space-y-4 p-3">
          <nav aria-label="Secciones de tu app" className="space-y-3">
            {ARBOL.map((g) => (
              <div key={g.grupo}>
                <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g.grupo}</p>
                <div className="flex flex-wrap gap-1 md:flex-col">
                  {g.secciones.map(([s, nombre]) => <button key={s} type="button" aria-current={seccion === s ? 'page' : undefined}
                    className={cn('rounded-lg px-2 py-2 text-left text-[13px] hover:bg-muted', seccion === s && 'bg-muted font-semibold')}
                    onClick={() => window.history.replaceState(estadoSinNext(window.history.state), '', hrefEditor('app', s, origenDe(params.get('volver'), 'app')))}>
                    {nombre}
                  </button>)}
                </div>
              </div>
            ))}
          </nav>
          <div className="space-y-3 border-t border-border pt-3">
            <p className="text-[12.5px] text-muted-foreground">Guardar publica la apariencia de tu app. El titular y las fotos se guardan con sus propios controles, al momento.</p>
            <p className="text-[12.5px] text-muted-foreground">{TEXTO_RESERVAS_Y_WIDGET}</p>
            <button type="button" className="text-[13px] underline" disabled={!hayCambios || publicando}
              onClick={() => { if (publicado) { setHist(crearHistorial(borradorDe(publicado))); setAviso(null); } }}>
              Descartar apariencia
            </button>
            {!incluidoEnPlan && (
              <p className="rounded-lg border border-border bg-muted p-3 text-[12.5px]">
                Puedes probarlo todo. Para guardarlo necesitas una suscripción activa: la app con tu marca va incluida en todos los planes.
              </p>
            )}
          </div>
        </div>
      )}
      derecha={!b && !soloContenido ? undefined : (
        <aside aria-label="Ajustes de la sección"
          className="order-2 max-h-[55%] shrink-0 overflow-y-auto rounded-xl border border-border bg-background p-4 md:order-none md:max-h-none md:w-[340px]">
          {/* Límite propio: estos ajustes se cargan cuando el editor ya se ve. Sin él, la espera sube hasta el de la
              página, que esconde el editor entero y le quita el foco a «Página que editas». */}
          <Suspense fallback={seccion === 'inicio' ? <p className="text-sm text-muted-foreground">Cargando…</p> : null}>
            {inicioVisitado && (
              <div hidden={seccion !== 'inicio'} className="@container/config space-y-5">
                <SeccionesDelInicio />
                {contenidoNuevo ? <ContenidoDeTuApp enEditor onPendiente={setContenidoPendiente} onVista={setContenidoVista} /> : <TabDescubre />}
              </div>
            )}
          </Suspense>
          {!soloContenido && b && <>
          <section data-seccion-app="banner" hidden={seccion !== 'banner'} className="space-y-3">
            <h2 className={rotulo}>Banner</h2>
            <PanelBanner banner={b.banner} studioId={studio?.id} onCambiar={(banner, clave) => cambiar((x) => ({ ...x, banner }), clave)} />
          </section>
          <section data-seccion-app="estilo" hidden={seccion !== 'estilo'} className="space-y-2">
            <h2 className={rotulo}>Estilo</h2>
            <div role="radiogroup" aria-label="Estilo de la app" className="grid grid-cols-2 gap-3">
              {ESTILOS.map((e) => (
                <MuestraEstilo key={e.id} app={{ ...b.app, estilo: e.id }} primary={b.primary} activo={b.app.estilo === e.id} onElegir={() => setApp({ estilo: e.id })} />
              ))}
            </div>
          </section>
          <section data-seccion-app="color" hidden={seccion !== 'color'} className="space-y-3">
            <h2 className={rotulo}>Colores</h2>
            <div role="radiogroup" aria-label="Paletas" className="flex flex-wrap gap-2">
              {PALETAS.map((p) => (
                <button
                  key={p.nombre} type="button" role="radio" aria-label={p.nombre} title={p.nombre}
                  aria-checked={b.primary.toLowerCase() === p.color.toLowerCase()}
                  onClick={() => cambiar((x) => ({ ...x, primary: p.color }))}
                  className="grid size-8 place-items-center rounded-full border border-black/10 text-white" style={{ background: p.color }}
                >
                  {b.primary.toLowerCase() === p.color.toLowerCase() && <Check size={14} aria-hidden />}
                </button>
              ))}
            </div>
            <CampoColor etiqueta="Color de tu marca" valor={b.primary} onChange={(v) => cambiar((x) => ({ ...x, primary: v }), 'primary')} />
            {b.app.acento !== undefined && b.app.boton !== 'marca' && (
              <div role="note" className="space-y-2 rounded-lg border border-border bg-muted p-3 text-[12.5px]">
                <p>Ahora mismo este color no se ve en tu app: el botón principal y los detalles van aparte.</p>
                <button type="button" className="min-h-9 rounded-lg border border-input bg-card px-3 font-medium" onClick={() => setApp({ boton: 'marca', botonColor: undefined, botonContraste: undefined, acento: undefined })}>
                  Usar este color en toda la app
                </button>
              </div>
            )}
            <p className="text-[12.5px]">Intensidad</p>
            <Segmentado etiqueta="Intensidad del color" valor={b.app.marca} opciones={[{ valor: 'suave', texto: 'Suave' }, { valor: 'fiel', texto: 'Tal cual' }]} onChange={(marca) => setApp({ marca })} />
            <p className="text-[12.5px]">Botón principal</p>
            <Segmentado
              etiqueta="Color del botón principal" valor={b.app.boton}
              opciones={[{ valor: 'tinta', texto: 'Oscuro' }, { valor: 'marca', texto: 'En tu color' }, { valor: 'propio', texto: 'Otro' }]}
              onChange={(boton) => boton !== b.app.boton && setApp(boton === 'propio' ? { boton, botonColor: b.app.botonColor ?? b.primary, botonContraste: 'texto' } : { boton, botonColor: undefined, botonContraste: undefined })}
            />
            {b.app.boton === 'propio' && b.app.botonColor !== undefined && (
              <ColorPropio boton etiqueta="Color de los botones" valor={b.app.botonColor} app={b.app} onChange={(botonColor) => setApp({ botonColor, botonContraste: 'texto' }, 'botonColor')} onTalCual={() => setApp({ botonContraste: 'texto' })} />
            )}
            <p className="text-[12.5px]">Detalles de tu app</p>
            <Segmentado
              etiqueta="Color de los detalles" valor={b.app.acento === undefined ? 'marca' : 'propio'}
              opciones={[{ valor: 'marca', texto: 'En tu color' }, { valor: 'propio', texto: 'Otro' }]}
              onChange={(v) => setApp({ acento: v === 'propio' ? b.app.acento ?? b.primary : undefined })}
            />
            {b.app.acento !== undefined && (
              <ColorPropio etiqueta="Color de los detalles de tu app" valor={b.app.acento} app={b.app} onChange={(acento) => setApp({ acento }, 'acento')} />
            )}
            <div className="space-y-2 border-t border-border pt-3">
              <p className="text-[12.5px] text-muted-foreground">{TEXTO_SECUNDARIO}</p>
              <CampoColor etiqueta="Color secundario" valor={b.secondary} onChange={(v) => cambiar((x) => ({ ...x, secondary: v }), 'secondary')} />
            </div>
          </section>
          <section data-seccion-app="letra" hidden={seccion !== 'letra'} className="space-y-2">
            <h2 className={rotulo}>Tipografía</h2>
            <div role="radiogroup" aria-label="Tipografía de la app" className="grid gap-2">
              {TIPOGRAFIAS.map((t) => (
                <button
                  key={t.id} type="button" role="radio" aria-checked={b.app.tipografia === t.id} onClick={() => setApp({ tipografia: t.id })}
                  className={cn('rounded-lg border px-3 py-2 text-left', b.app.tipografia === t.id ? 'border-[#005bd3] ring-1 ring-[#005bd3]' : 'border-border')}
                >
                  <span className="block text-[16px]" style={{ fontFamily: t.titulos, fontWeight: t.pesoTitulo }}>{t.nombre}</span>
                  <span className="block text-[12px] text-muted-foreground" style={{ fontFamily: t.texto }}>{t.familias}</span>
                </button>
              ))}
            </div>
          </section>
          <section data-seccion-app="fotos" hidden={seccion !== 'fotos'} className="space-y-4">
            <h2 className={rotulo}>Fotos</h2>
            <PortadaApp
              encuadre={b.app.encuadre}
              onEncuadre={(encuadre) => setApp({ encuadre })}
              onAviso={(a) => setAviso({ texto: a.texto, error: a.tipo === 'error' })}
              onCambiada={() => setRecarga((n) => n + 1)}
            />
            <ul className="divide-y divide-border rounded-lg border border-border">
              {OTRAS_FOTOS.map((f) => (
                <li key={f.href}>
                  <a href={f.href} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-2 px-3 py-2 text-[13px] hover:bg-muted">
                    {f.titulo} <ExternalLink size={13} aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </section>
          <section data-seccion-app="entrada" hidden={seccion !== 'entrada'} className="space-y-3">
            <h2 className={rotulo}>Pantalla de entrada</h2>
            <p className="text-[12.5px] text-muted-foreground">La primera vez en tu estudio ven «Tus datos», con tu portada y tu logo. El titular de abajo sale antes, al pedir el correo («Entrada»).</p>
            <TituloEntrada
              onEditar={() => setAviso(null)}
              onPendiente={setTituloPendiente}
              onGuardado={(r) => {
                setAviso(r.ok ? { texto: 'Titular guardado. Ya se lee en tu entrada.', error: false } : { texto: r.error, error: true }); // toast-no-es-error: se pinta en rojo por `error`
                if (r.ok) { setPantalla('entrada'); setRecarga((n) => n + 1); }
              }}
            />
          </section>
          {studio && publicado && (
            <section data-seccion-app="instalar" hidden={seccion !== 'instalar'} className="space-y-3 border-t border-border pt-4">
              <h2 className={rotulo}>Instalar en el móvil</h2>
              <AppEnElMovil
                studioId={studio.id} nombre={studio.nombre} slug={slug}
                colorPrimario={publicado.primary ?? studio.colorPrimario}
                faviconUrl={publicado.faviconUrl ?? null} logoUrl={studio.logoUrl}
              />
            </section>
          )}
          {pedirApp && studio?.id && seccion === 'instalar' && (
            <section className="space-y-3 border-t border-border pt-4">
              <h2 className={rotulo}>Tu app en la App Store</h2>
              <MiAppDeTienda studioId={studio.id} />
            </section>
          )}
          </>}
        </aside>
      )}
    >
      <div className="w-full overflow-y-auto p-3">
        <div className="flex justify-center">
          {b ? <VistaPrevia slug={slug} css={css} recarga={recarga + editor.version + versionContenido} pantalla={pantalla} onPantalla={setPantalla} paginaOculta={paginaOculta} banner={b.banner} contenido={contenidoEnApp} fondo={estiloPorId(b.app.estilo).background} />
            : soloContenido && <VistaPrevia slug={slug} css="" recarga={versionContenido} pantalla={pantalla} onPantalla={setPantalla} contenido={contenidoEnApp} />}
        </div>
      </div>
    </Marco>
  );
}
