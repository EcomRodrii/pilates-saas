'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DashboardSheet } from '@/components/ui/dashboard-sheet';
import { puedeVer } from '@/lib/permisos-reglas';
import { nadaParaSinMarco } from '@/lib/widget/estilo-nativa';
import { usaBotonPropio } from '@/lib/widgets/recetas';
import { FOCO, Plegable, TACTIL } from '../piezas';
import { llevarAlTitulo } from '../lleva-al-titulo';
import { QueEnsena, QueQuieres, DondeLoQuieres } from '../paso-que';
import { ColoresPropios, PasoComo } from '../paso-como';
import { PasoPonlo } from '../paso-ponlo';
import { GestionDominios } from '../dominios';
import { VistaPrevia, type Dispositivo } from '../vista-previa';
import type { ConstructorWidgets } from '../usar-constructor';
import { TuWebHechaCon } from './tu-web-hecha-con';

// «Tu web» v2 en UNA pantalla (maqueta aprobada el 30-dic-2026): qué enseñas,
// cómo y «Copiar código», con la vista previa al lado. Lo que casi nadie toca
// (qué sale, el estilo, el código y los pasos para pegarlo) va plegado. Son las
// mismas piezas de siempre; aquí solo se ordenan.

export type PasoV2 = 'que' | 'donde' | 'como' | 'ponlo';

export function AsistenteWidgets({ s, paso, onSalir, verDominios, onDominiosVistos, enEditor = false, alEntrar = false }: {
  s: ConstructorWidgets;
  enEditor?: boolean;
  /** Es la pantalla con la que se abre «Widget»: sin mover el foco ni el scroll. */
  alEntrar?: boolean;
  /** A qué se venía desde la portada: decide qué sección se abre y se enseña. */
  paso: PasoV2;
  /** «Volver a tus widgets», sin descartar nada. */
  onSalir: () => void;
  /** Viene de «Ir a las webs autorizadas»: se abre el pliegue de la lista y se lleva allí el foco. */
  verDominios: boolean;
  onDominiosVistos: () => void;
}) {
  const { w, configEfectiva, metodo, plataforma, studio, rol, estiloWeb, datos } = s;
  const titulo = useRef<HTMLDivElement | null>(null);
  const estiloRef = useRef<HTMLDivElement | null>(null);
  const copiarRef = useRef<HTMLDivElement | null>(null);
  const dominiosRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (verDominios) {
        const lista = dominiosRef.current;
        if (lista) {
          lista.focus({ preventScroll: true });
          lista.scrollIntoView({ block: 'center' });
        }
        // Se suelta: la próxima vez que lo pida, vuelve a abrirlo aunque lo cerrara.
        onDominiosVistos();
        return;
      }
      if (alEntrar) return;
      const destino = paso === 'como' ? estiloRef.current : paso === 'ponlo' ? copiarRef.current : titulo.current;
      destino?.focus({ preventScroll: true });
      if (destino) llevarAlTitulo(destino);
    });
    return () => cancelAnimationFrame(id);
    // Solo al entrar (o al pedir la lista): no en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paso, verDominios]);

  // Abrir la pantalla o cambiar de tarjeta no escribe nada: el código por id se
  // crea con «Crear mi código». Si ya existe, se reutiliza el suyo.
  const estadoPublicacion = s.publicacion.estado;
  const falta = !!w.contenido.includes('sesion') && !configEfectiva.sesion;
  const porCrear = !falta && s.puedeCrearCodigo(w.id);
  const preparando = s.creando === w.id || (rol === 'PROPIETARIO' && estadoPublicacion === 'cargando');

  // ── Vista previa ── (decisión 6): en el MÓVIL por defecto, siempre —es donde la
  // mira casi siempre su alumna—, y a tamaño real (lo mide `VistaPrevia variante="v2"`).
  const [dispositivo, setDispositivo] = useState<Dispositivo>('movil');
  // Por debajo de las dos columnas (iPad en vertical, móvil del panel) la vista
  // previa no va encima del paso: «Ver cómo queda» la abre en una hoja. Se decide
  // midiendo el contenedor de la configuración (el mismo `@4xl/config` de la
  // rejilla), no con CSS: un iframe escondido con CSS carga igual, y cargaría la
  // página de reservas en cada cambio sin que nadie la viera.
  const raiz = useRef<HTMLDivElement | null>(null);
  const [columnas, setColumnas] = useState<boolean | null>(null);
  const [hoja, setHoja] = useState(false);
  useLayoutEffect(() => {
    const el = raiz.current;
    const contenedor = el?.closest<HTMLElement>('[class~="@container/config"]') ?? el;
    if (!contenedor) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const medir = () => {
      const dos = contenedor.clientWidth >= 56 * rem;
      setColumnas(dos);
      // Con las dos columnas la vista previa ya está a la vista: la hoja sobra.
      if (dos) setHoja(false);
    };
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(contenedor);
    return () => obs.disconnect();
  }, []);

  const [ranuraCopiar, setRanuraCopiar] = useState<HTMLDivElement | null>(null);

  const vistaPrevia = (enHoja: boolean) => (
    <VistaPrevia
      enHoja={enHoja}
      altoEncima={enHoja ? 0 : 90}
      // Tras publicar o deshacer, otra vez desde cero: lo publicado cambió en el servidor.
      key={`${w.id}-${metodo}-${estiloWeb.version}`}
      variante="v2"
      contenido={s.contenido}
      falta={s.faltaPrevia}
      forma={s.forma}
      web={s.suWeb}
      paginaDeReservas={`${new URL(s.origen).host}/reservar/${s.slug}`}
      anchoWidget={s.anchoWidget}
      // La dirección de verdad, sin `vista-previa` ni el borrador: lo que verá su alumna (01b).
      abrirEn={s.urlReal}
      dispositivo={dispositivo}
      onDispositivo={setDispositivo}
      noSigueElEstilo={s.noSigueElEstilo}
      alSeguirElEstilo={!s.paginaCompleta && s.noSigueElEstilo ? () => s.cambiar({ identidad: 'estudio' }) : null}
      nota={s.letraDeSuWeb ? 'Sin marco, tu widget toma la letra de tu web: aquí, la del dibujo.' : null}
    />
  );

  return (
    <div ref={raiz} className="space-y-5">
      <button
        type="button"
        onClick={onSalir}
        className={cn(TACTIL, 'gap-1.5 rounded-full px-1 text-[14px] font-semibold text-foreground hover:underline', FOCO)}
      >
        <ArrowLeft size={15} aria-hidden />Volver a tus widgets
      </button>

      <div className="grid items-start gap-6 @4xl/config:grid-cols-[minmax(0,1fr)_minmax(0,0.92fr)]">
        <div className="min-w-0 space-y-4">
          <div ref={titulo} tabIndex={-1} className="outline-none">
            <h3 className="text-[22px] font-bold leading-tight text-foreground">Pon tus reservas en tu web</h3>
            {columnas === false && (
              <button
                type="button"
                onClick={() => setHoja(true)}
                aria-haspopup="dialog"
                className={cn(TACTIL, 'mt-3 gap-2 rounded-full border border-border px-4 py-2 text-[13.5px] font-semibold text-foreground hover:bg-muted', FOCO)}
              >
                <Eye size={15} aria-hidden />Ver cómo queda
              </button>
            )}
          </div>

          <QueQuieres activo={w} avisos={s.avisos} copias={s.copias} onElegir={s.setActivoId} />
          <Plegable titulo="Ajustar qué sale">
            <QueEnsena key={w.id} w={w} c={configEfectiva} metodo={metodo} cambiar={s.cambiar} datos={datos} porId={s.porId} tituloHorario="Qué sale en tu horario" />
          </Plegable>

          <DondeLoQuieres w={w} c={configEfectiva} metodo={metodo} plataforma={plataforma ?? 'otra'} receta={s.receta} cambiar={s.cambiar} onMetodo={s.elegirMetodo} conPie />

          <div ref={copiarRef} tabIndex={-1} className="outline-none">
            <PasoPonlo
              key={w.id}
              entrada={s.entrada}
              metodo={metodo}
              plataforma={plataforma}
              receta={s.receta}
              estudio={studio?.nombre ?? 'mi estudio'}
              origen={s.origen}
              copiado={s.copia}
              desfase={s.desfase}
              estiloSinAplicar={estiloWeb.pendiente}
              // Solo lo lee la nativa: publicado es que le llega algo (quitar solo el pie, no).
              estiloAplicado={estiloWeb.fase === 'listo' ? !nadaParaSinMarco(estiloWeb.publicado) : null}
              onCopiado={s.registrarCopia}
              preparando={preparando}
              onMetodo={s.elegirMetodo}
              cambiar={s.cambiar}
              proximasClases={datos.proximasClases}
              dominiosAutorizados={s.dominiosAutorizados}
              verDominios={verDominios}
              dominios={(
                <div ref={dominiosRef} tabIndex={-1} className="outline-none">
                  <GestionDominios
                    dominios={s.dominiosAutorizados}
                    onGuardar={s.guardarDominios}
                    showToast={s.showToast}
                    puedeCambiar={rol === 'PROPIETARIO'}
                    sugerido={s.direccionWeb}
                  />
                </div>
              )}
              showToast={s.showToast}
              variante="v2"
              soloCopiar
              ranuraCopiar={columnas ? ranuraCopiar : null}
              onCrear={porCrear ? () => s.prepararCodigo(w.id) : undefined}
              antesDeLosPasos={<TuWebHechaCon web={s.web} sitioWeb={studio?.sitioWeb ?? null} direccion={s.direccionWeb} onContestar={s.guardarWeb} />}
              avisoSolo={s.filasTienes.find(f => f.id === w.id)?.soloHorario ?? null}
              onActivarSolo={() => s.activarSoloHorario(w.id)}
              // Sin diseño que poner con un enlace ni con el botón de su propia web.
              colores={metodo !== 'enlace' && !(metodo === 'boton' && usaBotonPropio(plataforma)) ? (
                <ColoresPropios
                  w={w}
                  c={configEfectiva}
                  metodo={metodo}
                  plataforma={plataforma}
                  cambiar={s.cambiar}
                  colorEstudio={datos.colorEstudio}
                  porId={s.porId}
                />
              ) : undefined}
            />
          </div>

          <div ref={estiloRef} tabIndex={-1} className="outline-none">
            <Plegable titulo="Cómo se ve" abierto={paso === 'como'}>
              <PasoComo
                key={w.id}
                w={w}
                c={configEfectiva}
                metodo={metodo}
                plataforma={plataforma}
                cambiar={s.cambiar}
                colorEstudio={datos.colorEstudio}
                estilo={estiloWeb}
                // Lo publica solo la propietaria, igual que decide el servidor
                // (`/api/estudio/widget-estilo`): el resto lo ve sin poder tocarlo.
                soloLectura={rol !== 'PROPIETARIO'}
                verApariencia={puedeVer(rol, '/configuracion/apariencia')}
                piezas={s.piezas}
                porId={s.porId}
                sinBarraAplicar
                variante="v2"
              />
            </Plegable>
          </div>
        </div>

        {columnas && (
          <div className={cn('min-w-0 @4xl/config:sticky', enEditor ? '@4xl/config:top-4 @4xl/config:max-h-[calc(var(--editor-alto-contenido,100dvh)-2rem)] @4xl/config:overflow-y-auto' : '@4xl/config:top-[calc(var(--panel-sticky-top,0px)+4rem)]')}>
            {/* Como Apariencia (Bonsai b-30…): el widget real, directamente sobre un panel de color, pegado debajo de la barra de arriba. */}
            <div ref={setRanuraCopiar} className="mb-3 empty:hidden" />
            <PanelDeColor>{vistaPrevia(false)}</PanelDeColor>
          </div>
        )}
      </div>

      {columnas === false && (
        <DashboardSheet
          open={hoja}
          onClose={() => setHoja(false)}
          label="Cómo queda en tu web"
          backdropClassName="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
          sheetClassName="flex max-h-[94dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-t-3xl bg-card text-card-foreground shadow-2xl sm:rounded-3xl"
        >
          <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3">
            <p className="text-[15px] font-semibold text-foreground">Cómo queda en tu web</p>
            <button
              type="button"
              onClick={() => setHoja(false)}
              aria-label="Cerrar la vista previa"
              className={cn('inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground', FOCO)}
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
            {hoja && <PanelDeColor>{vistaPrevia(true)}</PanelDeColor>}
          </div>
        </DashboardSheet>
      )}
    </div>
  );
}

/** El panel de color de Apariencia (Bonsai b-30…), con la vista previa encima, sin tarjeta blanca entre los dos. */
function PanelDeColor({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-[28px] bg-[linear-gradient(140deg,color-mix(in_srgb,var(--t-blue-500)_88%,white),color-mix(in_srgb,var(--t-magenta-500)_72%,white))] p-3 sm:p-5 dark:bg-[linear-gradient(140deg,color-mix(in_srgb,var(--t-blue-500)_55%,var(--background)),color-mix(in_srgb,var(--t-magenta-500)_45%,var(--background)))]">
      {children}
    </div>
  );
}
