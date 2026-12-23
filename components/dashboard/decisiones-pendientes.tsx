'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que espera tu decisión, en la pantalla de su tema (Cobros, Calendario, Mensajería). Son las MISMAS tarjetas
// que la bandeja del Inicio anterior, con sus mismos permisos; cada una carga lo suyo y devuelve null si no tiene
// nada, así que sin nada pendiente el bloque no ocupa sitio. Solo con el Inicio adaptativo: con el anterior, la
// bandeja sigue en la home y aquí saldría dos veces.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useInicioAdaptativo } from '@/lib/estudio/panel-nuevo-cliente';
import { useRol, puedeGestionarCalendario, puedeGestionarClientas, puedeMoverDinero } from '@/lib/permisos';
import { puedeGestionarEquipo, puedeGestionarSede } from '@/lib/permisos-reglas';
import { ambitosQueRevisa } from '@/lib/moderacion/denuncias';
import { escucharAncla, useEstadoEstudio } from '@/lib/estado-estudio-cliente';
import { PANTALLA_DE_DECIDIR, pantallaDeAncla, type PantallaDecidir } from '@/lib/estado-estudio';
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

export function DecisionesPendientes({ en, plegado = false, className }: { en: PantallaDecidir; plegado?: boolean; className?: string }) {
  const adaptativo = useInicioAdaptativo();
  return adaptativo === true ? <Bloque en={en} plegado={plegado} className={className} /> : null;
}

function Bloque({ en, plegado, className }: { en: PantallaDecidir; plegado: boolean; className?: string }) {
  const rol = useRol();
  const estado = useEstadoEstudio();
  const claves: readonly string[] = PANTALLA_DE_DECIDIR[en];
  const n = estado?.decidir.filter(l => claves.includes(l.id)).reduce((t, l) => t + l.n, 0) ?? 0;
  const caja = useRef<HTMLDetailsElement>(null);
  const { message, variant, show, showError, dismiss } = useToast();
  const onToast: MostrarToast = useCallback((m, o) => (o?.variant === 'error' ? showError : show)(m), [show, showError]);

  // Plegado (Calendario), un aviso que apunta a una tarjeta lo abre antes de que la tarjeta intente llegar.
  useEffect(() => {
    const abrirSi = (ancla: string) => { if (caja.current && pantallaDeAncla(ancla) === en) caja.current.open = true; };
    abrirSi(window.location.hash.slice(1));
    return escucharAncla(abrirSi);
  }, [en]);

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
    {calendario && <ClasesSinInstructora onToast={onToast} />}
    {puedeGestionarSede(rol) && <FestivosPorDecidir onToast={onToast} />}
    {calendario && <SeriesPorRenovar onToast={onToast} />}
    {clientas && calendario && <PlazasFijasPorDecidir onToast={onToast} />}
    {/* El motivo de una baja puede ser salud: propietaria y gerencia, nunca recepción. */}
    {puedeGestionarEquipo(rol) && <BajasPorRevisar onToast={onToast} />}
  </> : ambitosQueRevisa(rol).length > 0 ? <DenunciasPorRevisar onToast={onToast} /> : null;

  return (
    <>
      <details ref={caja} open={!plegado} data-decisiones={en}
        className={cn('group rounded-[20px] border border-border bg-card has-[[data-decisiones-lista]:empty]:hidden', className)}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 text-[14px] font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          <span>Esperan tu decisión{n > 0 && <span className="ml-2 tabular-nums text-muted-foreground">{n}</span>}</span>
          <ChevronRight size={16} aria-hidden className="text-muted-foreground transition-transform group-open:rotate-90" />
        </summary>
        <div data-decisiones-lista className={cn('flex flex-col gap-4 px-5 pb-5 empty:hidden', plegado && 'max-h-[55vh] overflow-y-auto')}>
          {tarjetas}
        </div>
      </details>
      {message && <Toast message={message} variant={variant} onDismiss={dismiss} />}
    </>
  );
}
