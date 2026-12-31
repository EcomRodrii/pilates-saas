'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que espera tu decisión, en la pantalla de su tema (Cobros, Calendario, Mensajería). Son las MISMAS tarjetas
// que la bandeja del Inicio anterior, con sus mismos permisos. En la pantalla solo hay un aviso pequeño,
// «N por decidir», y solo si hay algo: la agenda o las cifras van primero; las tarjetas se abren en un lateral. Solo con el Inicio adaptativo: con el anterior, la
// bandeja sigue en la home y aquí saldría dos veces.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ListChecks, X } from 'lucide-react';
import { DashboardDrawer } from '@/components/ui/dashboard-drawer';
import { useInicioAdaptativo } from '@/lib/estudio/panel-nuevo-cliente';
import { useRol, puedeGestionarCalendario, puedeGestionarClientas, puedeMoverDinero } from '@/lib/permisos';
import { puedeGestionarEquipo, puedeGestionarSede } from '@/lib/permisos-reglas';
import { ambitosQueRevisa } from '@/lib/moderacion/denuncias';
import { escucharAncla, useEstadoEstudio } from '@/lib/estado-estudio-cliente';
import { EVENTO_SALTAR_A_CLASE } from '@/lib/calendario/ventana-flotante';
import { PANTALLA_DE_DECIDIR, pantallaDeAncla, type LineaEstado, type PantallaDecidir } from '@/lib/estado-estudio';
import { Button } from '@/components/ui/button';
import { Hoja, Renglon, Tarjeta } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { Toast, useToast, type MostrarToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import { DenunciasPorRevisar } from './denuncias-por-revisar';
import { ReservasPorAprobar } from './reservas-por-aprobar';
import { ClasesSinInstructora } from './clases-sin-instructora';
import { FestivosPorDecidir } from './festivos-por-decidir';
import { SeriesPorRenovar } from './series-por-renovar';
import { PlazasFijasPorDecidir } from './plazas-fijas-por-decidir';
import { PenalizacionesPendientes } from './penalizaciones-pendientes';
import { DevolucionesPendientes } from './devoluciones-pendientes';
import { DoblesCobrosPorRevisar } from './dobles-cobros-por-revisar';
import { ReconciliacionesPendientes } from './reconciliaciones-pendientes';
import { CanjesPendientes } from './canjes-pendientes';
import { BajasPorRevisar } from './bajas-por-revisar';

/** Plazas libres con gente esperando donde se aprueba a mano. Se dan desde la clase, así que aquí solo se llega a ella. */
function PlazasPorDar({ linea, alIr }: { linea: LineaEstado | undefined; alIr: () => void }) {
  if (!linea) return null;
  const { sesionId } = linea;
  return (
    <div data-testid="plazas-por-dar" className="flex flex-col items-start gap-2">
      <p className="text-[13px] text-foreground">{linea.texto}.</p>
      {sesionId && (
        <Button size="sm" variant="outline" onClick={() => {
          alIr();
          // El Calendario ya está abierto debajo: se salta a la clase, no se navega.
          window.dispatchEvent(new CustomEvent<string>(EVENTO_SALTAR_A_CLASE, { detail: sesionId }));
        }}>
          {linea.n === 1 ? 'Ver la clase' : 'Ver la primera'}
        </Button>
      )}
    </div>
  );
}

export function DecisionesPendientes({ en, className }: { en: PantallaDecidir; className?: string }) {
  const adaptativo = useInicioAdaptativo();
  return adaptativo === true ? <Aviso en={en} className={className} /> : null;
}

function Aviso({ en, className }: { en: PantallaDecidir; className?: string }) {
  const rol = useRol();
  const estado = useEstadoEstudio();
  const claves: readonly string[] = PANTALLA_DE_DECIDIR[en];
  const n = estado?.decidir.filter(l => claves.includes(l.id)).reduce((t, l) => t + l.n, 0) ?? 0;
  const [abierto, setAbierto] = useState(false);
  const { message, variant, show, showError, dismiss } = useToast();
  const onToast: MostrarToast = useCallback((m, o) => (o?.variant === 'error' ? showError : show)(m), [show, showError]);

  // Un aviso o un enlace que apunta a una tarjeta de esta pantalla abre el lateral.
  useEffect(() => {
    const abrirSi = (ancla: string) => { if (pantallaDeAncla(ancla) === en) setAbierto(true); };
    abrirSi(window.location.hash.slice(1));
    return escucharAncla(abrirSi);
  }, [en]);

  const movil = usePanelMovil();
  const calendario = puedeGestionarCalendario(rol);
  const dinero = puedeMoverDinero(rol);
  const clientas = puedeGestionarClientas(rol);
  const tarjetas: ReactNode = en === '/cobros' ? <>
    {dinero && <PenalizacionesPendientes onToast={onToast} />}
    {dinero && <DevolucionesPendientes onToast={onToast} />}
    {dinero && <DoblesCobrosPorRevisar onToast={onToast} />}
    {dinero && <ReconciliacionesPendientes onToast={onToast} />}
    {clientas && <CanjesPendientes onToast={onToast} />}
  </> : en === '/calendario' ? <>
    {/* La primera: es la única que puede caducar sola (la clase empieza). */}
    {calendario && <ReservasPorAprobar onToast={onToast} />}
    {calendario && <PlazasPorDar linea={estado?.decidir.find(l => l.id === 'plazasPorDar')} alIr={() => setAbierto(false)} />}
    {calendario && <ClasesSinInstructora onToast={onToast} />}
    {puedeGestionarSede(rol) && <FestivosPorDecidir onToast={onToast} />}
    {calendario && <SeriesPorRenovar onToast={onToast} />}
    {clientas && calendario && <PlazasFijasPorDecidir onToast={onToast} />}
    {/* El motivo de una baja puede ser salud: propietaria y gerencia, nunca recepción. */}
    {puedeGestionarEquipo(rol) && <BajasPorRevisar onToast={onToast} />}
  </> : ambitosQueRevisa(rol).length > 0 ? <DenunciasPorRevisar onToast={onToast} /> : null;

  if (movil) return (
    <>
      {(n > 0 || abierto) && <div data-decisiones={en}><Tarjeta><Renglon Icono={ListChecks} texto="Por decidir" valor={n} fuerte alPulsar={() => setAbierto(true)} /></Tarjeta></div>}
      <Hoja grande abierta={abierto} titulo="Por decidir" alCerrar={() => setAbierto(false)}>
        <div data-decisiones-lista className="peer flex flex-col gap-5">{tarjetas}</div>
        <p className="mv-vacio hidden peer-empty:block">No queda nada por decidir aquí.</p>
      </Hoja>
      {message && <Toast message={message} variant={variant} onDismiss={dismiss} />}
    </>
  );
  return (
    <>
      {(n > 0 || abierto) && (
        <button type="button" onClick={() => setAbierto(true)} data-decisiones={en}
          className={cn('zona-tactil inline-flex min-h-8 shrink-0 items-center gap-1.5 self-start rounded-full border border-warning/35 bg-warning/10 px-3 text-[12.5px] font-medium text-foreground', className)}>
          <ListChecks size={13} aria-hidden />
          {n > 0 && <span className="font-semibold tabular-nums">{n}</span>} por decidir
        </button>
      )}
      <DashboardDrawer open={abierto} onClose={() => setAbierto(false)} label="Por decidir">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <h2 className="text-[15px] font-semibold text-foreground">Por decidir</h2>
          <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="zona-tactil inline-flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div data-decisiones-lista className="peer flex flex-col gap-5 overflow-y-auto p-5">{tarjetas}</div>
        <p className="hidden px-5 text-[13px] text-muted-foreground peer-empty:block">No queda nada por decidir aquí.</p>
      </DashboardDrawer>
      {message && <Toast message={message} variant={variant} onDismiss={dismiss} />}
    </>
  );
}
