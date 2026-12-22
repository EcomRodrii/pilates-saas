'use client';

// «Rendimiento»: el antiguo Centro de Control, Autopilot, las Automatizaciones, las Campañas
// y la Atribución en una sola sección con cuatro pestañas (aprobado el 21-dic-2026).
//
// Quién ve qué (acceso mixto): Resumen y Campañas, propietaria y gerencia, sin depender del
// plan. Oportunidades y la parte de IA de Autopilot, solo la propietaria con su plan o
// complemento. Las Automatizaciones, solo la propietaria. De verdad lo deciden las rutas y
// la RLS; aquí no se ofrece lo que se va a negar.
//
// La pestaña vive en la dirección (`?tab=`): los enlaces de la propia sección, el menú y
// «atrás» funcionan sin volver a montar la pantalla.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Toast, useToast } from '@/components/ui/toast';
import { BotonVivo } from '@/components/dashboard/vivo';
import { BOTON_BORDE } from '@/components/dashboard/vivo-seccion';
import { BarraPreguntar } from '@/components/asistente/barra-preguntar';
import { ContratoDecisionOS } from '@/components/decision/contrato-decision-os';
import { CentroNoIncluido } from '@/components/decision/centro-no-incluido';
import { PantallaAutomatizaciones } from '@/components/automatizaciones/pantalla-automatizaciones';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { puedeGestionarAutomatizaciones, puedeGestionarPortalHome, puedeVerFinanzas } from '@/lib/permisos-reglas';
import { pagaAddonsAparte } from '@/lib/billing/entitlements';
import { SIN_PLAN_DECISIONES } from '@/lib/decision/plan-decisiones';
import { TEXTO_ANALISIS_TARDANDO } from '@/lib/decision/analisis-en-curso';
import { PERIODOS_RESUMEN, type DiasResumen } from '@/lib/crecimiento/resumen';
import type { ClasePorLlenar, OportunidadesResumen } from '@/lib/crecimiento/resumen-servidor';
import type { ListaRiesgo } from '@/lib/crecimiento/clientas-riesgo-servidor';
import { cn } from '@/lib/utils';
import { Esqueleto, NoSePudo, PestanasLinea, TARJETA, Tarjeta, useLectura, type Pestana } from './piezas';
import { useSituaciones } from './usar-situaciones';
import { Resumen } from './resumen';
import { HoyMereceTuAtencion } from './hoy';
import { Oportunidades, type Pedida } from './oportunidades';
import { Autopilot } from './autopilot';
import { CampanasYAtribucion, type Edicion } from './campanas';
import { DialogoInvitar } from './invitar';

export type PestanaRendimiento = 'resumen' | 'oportunidades' | 'autopilot' | 'campanas';
/** Cambia de pestaña; con `ancla` (el id de un título) baja hasta ese bloque. */
export type IrA = (p: PestanaRendimiento, ancla?: string) => void;
const PREFIJO = 'rendimiento';

/** La pestaña de la dirección, si quien mira la tiene; si no, el Resumen. */
function usePestana(permitidas: readonly PestanaRendimiento[]) {
  const params = useSearchParams();
  const pedida = params.get('tab') as PestanaRendimiento | null;
  const tab = pedida && permitidas.includes(pedida) ? pedida : 'resumen';
  const destino = useRef<{ tab: PestanaRendimiento; ancla?: string } | null>(null);
  const [vez, setVez] = useState(0);
  const ir = useCallback<IrA>((p, ancla) => {
    window.history.pushState(null, '', p === 'resumen' ? window.location.pathname : `${window.location.pathname}?tab=${p}`);
    destino.current = { tab: p, ancla };
    setVez(v => v + 1);
  }, []);
  // El botón pulsado desaparece con su pestaña: el foco va al título pedido o, si no se pide ninguno, a la pestaña.
  useEffect(() => {
    const d = destino.current;
    if (d?.tab !== tab) return;
    destino.current = null; // Una sola vez: «atrás» no vuelve a mover la página.
    const titulo = d.ancla ? document.getElementById(d.ancla) : null;
    if (titulo) {
      titulo.tabIndex = -1;
      titulo.scrollIntoView({ block: 'start' });
      titulo.focus({ preventScroll: true });
      return;
    }
    window.scrollTo({ top: 0 });
    document.getElementById(`${PREFIJO}-tab-${tab}`)?.focus({ preventScroll: true });
  }, [vez, tab]);
  return { tab, ir, params };
}

export function PantallaRendimiento() {
  const rol = useRol();
  const { studio } = useStudio();
  if (!studio || !puedeGestionarPortalHome(rol)) return null;
  return rol === 'PROPIETARIO' ? <DeLaPropietaria /> : <DeLaGerencia />;
}

function Marco({ tab, ir, pestanas, acciones, toast, children }: {
  tab: PestanaRendimiento; ir: IrA; pestanas: readonly Pestana<PestanaRendimiento>[];
  acciones: ReactNode; toast: ReturnType<typeof useToast>; children: ReactNode;
}) {
  return (
    <div data-tour="rendimiento-vista" className="flex flex-col gap-5 pb-10">
      {/* Alto fijo: cada pestaña lleva su botón (o ninguno) y sin esto las pestañas saltaban al cambiar. */}
      <PageHeader className="min-h-11! md:min-h-9!" title="Rendimiento" description="Qué merece tu atención, qué está en marcha y qué te trae clientes." actions={acciones} />
      <PestanasLinea prefijo={PREFIJO} etiqueta="Rendimiento" pestanas={pestanas} valor={tab} onCambio={p => ir(p)} />
      <div role="tabpanel" id={`${PREFIJO}-panel-${tab}`} aria-labelledby={`${PREFIJO}-tab-${tab}`} className="min-w-0">
        {children}
      </div>
      {toast.message && <Toast message={toast.message} onDismiss={toast.dismiss} variant={toast.variant} />}
    </div>
  );
}

function Periodo({ dias, onDias }: { dias: DiasResumen; onDias: (d: DiasResumen) => void }) {
  return (
    <label className="inline-flex">
      <span className="sr-only">Periodo de las cifras</span>
      <select value={dias} onChange={e => onDias(Number(e.target.value) as DiasResumen)} className={cn(BOTON_BORDE, 'pr-3')}>
        {PERIODOS_RESUMEN.map(d => <option key={d} value={d}>Últimos {d} días</option>)}
      </select>
    </label>
  );
}

/** El aviso de la pantalla con la forma que esperan las piezas de Configuración. */
function useMostrar(toast: ReturnType<typeof useToast>) {
  const { show, showError } = toast;
  return useCallback((m: string, o?: { variant?: string }) => (o?.variant === 'error' ? showError(m) : show(m)), [show, showError]);
}

/** El formulario de campaña que hay abierto. Al salir de su pestaña se cierra: volver no lo enseña abierto y vacío. */
function useEdicion(tab: PestanaRendimiento): [Edicion, (e: Edicion) => void] {
  const [edicion, setEdicion] = useState<Edicion>(null);
  if (edicion && tab !== 'campanas') setEdicion(null);
  return [edicion, setEdicion];
}

const TABS_GERENCIA: readonly PestanaRendimiento[] = ['resumen', 'campanas'];

function DeLaGerencia() {
  const { studio } = useStudio();
  const toast = useToast();
  const mostrar = useMostrar(toast);
  const { tab, ir } = usePestana(TABS_GERENCIA);
  const [dias, setDias] = useState<DiasResumen>(30);
  const [edicion, setEdicion] = useEdicion(tab);
  return (
    <Marco
      tab={tab}
      ir={ir}
      toast={toast}
      pestanas={[{ id: 'resumen', label: 'Resumen' }, { id: 'campanas', label: 'Campañas y atribución' }]}
      acciones={tab === 'resumen' ? <Periodo dias={dias} onDias={setDias} /> : <BotonVivo label="Crear campaña" Icono={Plus} onClick={() => setEdicion({ tipo: 'nueva' })} />}
    >
      {tab === 'resumen'
        ? <Resumen dias={dias} verDinero={false} onIr={ir} />
        : <CampanasYAtribucion slug={studio?.slug ?? ''} showToast={mostrar} edicion={edicion} onEdicion={setEdicion} />}
    </Marco>
  );
}

const TABS: readonly PestanaRendimiento[] = ['resumen', 'oportunidades', 'autopilot', 'campanas'];

function DeLaPropietaria() {
  const { studio } = useStudio();
  const rol = useRol();
  const toast = useToast();
  const mostrar = useMostrar(toast);
  const { tab, ir, params } = usePestana(TABS);
  const [dias, setDias] = useState<DiasResumen>(30);
  const [edicion, setEdicion] = useEdicion(tab);
  const [invitando, setInvitando] = useState<ClasePorLlenar | null>(null);
  const [pedida, setPedida] = useState<Pedida | null>(null);
  const s = useSituaciones(toast);

  const conPlan = !!s.data;
  const oportunidades = useLectura<OportunidadesResumen>(conPlan ? '/api/rendimiento/resumen/oportunidades' : null, 'clasesPorLlenar');
  const riesgo = useLectura<ListaRiesgo>(conPlan ? '/api/rendimiento/clientas-riesgo' : null, 'clientas');
  const clases = useLectura<OportunidadesResumen['clasesPorLlenar']>(conPlan && tab === 'oportunidades' ? '/api/rendimiento/llenar-clases' : null, 'clases');

  // Llegar a por algo concreto: `?rec=<id>` («Ver en Rendimiento» de la ficha de un cliente) o
  // `?detalle=1` («Ver y decidir» del Resumen del panel). Se lee una vez y se quita de la
  // dirección, para que volver o recargar no lo repita.
  const rec = params.get('rec');
  const detalle = params.get('detalle') === '1';
  useEffect(() => {
    if (!rec && !detalle) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- La dirección es externa: se recoge lo pedido y se limpia en el mismo paso.
    setPedida({ rec, vez: Date.now() });
    window.history.replaceState(null, '', `${window.location.pathname}?tab=oportunidades`);
  }, [rec, detalle]);

  const pedir = useCallback((id: string | null) => {
    ir('oportunidades');
    setPedida({ rec: id, vez: Date.now() });
  }, [ir]);
  const pedidaVista = useCallback(() => setPedida(null), []);

  const pestanas = useMemo<Pestana<PestanaRendimiento>[]>(() => [
    { id: 'resumen', label: 'Resumen' },
    { id: 'oportunidades', label: 'Oportunidades', n: s.totalPendiente },
    { id: 'autopilot', label: 'Autopilot', n: s.propuestas.length },
    { id: 'campanas', label: 'Campañas y atribución' },
  ], [s.totalPendiente, s.propuestas.length]);

  const sinPlan = s.error === SIN_PLAN_DECISIONES;
  const puerta = <div className={TARJETA}><CentroNoIncluido pruebaVencida={studio?.subscriptionStatus === 'trial_expirado'} complemento={!!studio && pagaAddonsAparte(studio)} /></div>;
  /** Lo que no es la parte de IA se ve igual aunque esta no esté o falle. */
  const ia = (contenido: () => ReactNode): ReactNode => {
    if (s.cargando) return <div className="flex flex-col gap-4"><Esqueleto etiqueta="Cargando" /><Esqueleto etiqueta="Cargando" /></div>;
    if (sinPlan) return puerta;
    if (s.error || !s.data) {
      return (
        <div className={cn(TARJETA, 'flex flex-col items-center gap-3 px-5 py-14 text-center')}>
          <p className="text-[15px] font-semibold text-foreground">No hemos podido cargar tus oportunidades</p>
          <p role="alert" className="text-[13px] text-muted-foreground">{s.error}</p>
          <button type="button" className={BOTON_BORDE} onClick={s.recargar}>Reintentar</button>
        </div>
      );
    }
    return contenido();
  };
  // En Oportunidades va en la cabecera; en Resumen, ahí está el periodo y va en la tarjeta de hoy.
  const analizarAhora = (
    <div className={cn('flex flex-col gap-1', tab === 'resumen' ? 'items-center text-center' : 'items-end text-right')}>
      <button type="button" onClick={s.analizar} disabled={s.analizando} aria-busy={s.analizando || undefined} className={cn(BOTON_BORDE, 'disabled:opacity-60')}>
        <RefreshCw size={14} className={s.analizando ? 'animate-spin' : ''} aria-hidden />
        {s.analizando ? 'Analizando…' : 'Analizar ahora'}
      </button>
      {s.analisis === 'tardando' && <p role="status" className="max-w-[16rem] text-[12px] text-muted-foreground">{TEXTO_ANALISIS_TARDANDO}</p>}
    </div>
  );
  const hoy = <HoyMereceTuAtencion s={s} onVerPendiente={() => pedir(null)} analizar={tab === 'resumen' ? analizarAhora : undefined} />;

  return (
    <Marco
      tab={tab}
      ir={ir}
      pestanas={pestanas}
      toast={toast}
      acciones={tab === 'resumen' ? <Periodo dias={dias} onDias={setDias} />
        : tab === 'oportunidades' ? s.data && analizarAhora
          : tab === 'campanas' ? <BotonVivo label="Crear campaña" Icono={Plus} onClick={() => setEdicion({ tipo: 'nueva' })} /> : null}
    >
      {tab === 'resumen' && (
        <div className="flex flex-col gap-6">
          <ContratoDecisionOS hayAnalisis={!!s.data?.resumen} />
          <Resumen
            dias={dias}
            verDinero={puedeVerFinanzas(rol)}
            onIr={ir}
            hoy={s.cargando ? <Esqueleto etiqueta="Cargando lo de hoy" /> : !s.data ? !sinPlan && (
              <Tarjeta sinRelleno titulo="Hoy merece tu atención" id="hoy-titulo"><NoSePudo texto="No hemos podido cargar tus oportunidades." onReintentar={s.recargar} /></Tarjeta>
            ) : (
              <div className="flex flex-col gap-2">
                {hoy}
                {s.totalPendiente > 1 && (
                  <button type="button" className="zona-tactil self-end rounded text-[13px] font-semibold text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50" onClick={() => pedir(null)}>
                    Ver las {s.totalPendiente} oportunidades
                  </button>
                )}
              </div>
            )}
            ia={s.data ? { config: s.autonomia.config, oportunidades, riesgo, onInvitar: setInvitando, onVerPropuesta: pedir } : undefined}
          />
        </div>
      )}

      {tab === 'oportunidades' && ia(() => (
        <div className="flex flex-col gap-6">
          <BarraPreguntar />
          <ContratoDecisionOS hayAnalisis={!!s.data?.resumen} />
          <Oportunidades s={s} hoy={hoy} clases={clases} riesgo={riesgo} pedida={pedida} onPedidaVista={pedidaVista} onPedir={pedir} onInvitar={setInvitando} onIr={ir} toast={toast} />
        </div>
      ))}

      {tab === 'autopilot' && (
        <div className="flex flex-col gap-10">
          {ia(() => <Autopilot s={s} lectura={oportunidades} onIr={ir} toast={toast} />)}
          {puedeGestionarAutomatizaciones(rol) && <PantallaAutomatizaciones />}
        </div>
      )}

      {tab === 'campanas' && <CampanasYAtribucion slug={studio?.slug ?? ''} showToast={mostrar} edicion={edicion} onEdicion={setEdicion} />}

      <DialogoInvitar
        clase={invitando}
        onCerrar={() => setInvitando(null)}
        onEnviadas={texto => { toast.show(texto); oportunidades.recargar(); clases.recargar(); }}
      />
    </Marco>
  );
}
