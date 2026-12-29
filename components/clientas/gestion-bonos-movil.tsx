'use client';

// Los bonos y cuotas de UNA persona en el teléfono: qué tiene, cuánto le queda, hasta cuándo, y qué se puede hacer.
// Es la pantalla a la que lleva «Gestionar bono o cuota» de la ficha de Manager. Aquí no hay reglas nuevas: las acciones,
// sus permisos y sus confirmaciones son las de `useGestionMembresia` (las de la ficha del panel y Membresías).
// Vive en el panel y no en `app/manager` porque necesita los datos del estudio, que Manager no carga.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { EstadoPausa, usePausas } from '@/components/clientas/ficha/pausa-membresia';
import { SaldoPorActividad } from '@/components/clientas/saldo-por-actividad';
import { useGestionMembresia, type AvisosMembresia } from '@/components/membresias/gestion-membresia';
import { Insignia, botonPrimario, botonSecundario, tarjetaPn } from '@/components/membresias/polaris';
import { Toast, useToast } from '@/components/ui/toast';
import { ESTADO_CONTRATADA, filasContratadas, type FilaContratada } from '@/lib/membresias/contratadas';
import { puedeGestionarClientas, puedeMoverDinero, useRol } from '@/lib/permisos';
import { useStudio } from '@/lib/studio-context';
import type { Suscripcion } from '@/lib/types';
import { cn, formatEuro, hoyEnEstudio } from '@/lib/utils';

const FORMATO_DIA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dia = (iso: string) => FORMATO_DIA.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
const TERMINADAS: readonly Suscripcion['estado'][] = ['CANCELADA', 'EXPIRADA'];

export function GestionBonosMovil({ socioId }: { socioId: string }) {
  const { dataLoaded, socios, suscripciones, planesTarifa, recibos } = useStudio();
  const rol = useRol();
  const pausas = usePausas(socioId, puedeGestionarClientas(rol));
  const [verAnteriores, setVerAnteriores] = useState<boolean | null>(null);
  const [hoy] = useState(() => hoyEnEstudio());
  const toast = useToast();
  const avisos: AvisosMembresia = { ok: (m, o) => (o?.variant === 'error' ? toast.showError(m) : toast.show(m)), error: toast.showError };
  const socio = socios.find((s) => s.id === socioId);
  const filas = useMemo(
    () => filasContratadas({ suscripciones: suscripciones.filter((s) => s.socioId === socioId), planes: planesTarifa, socios, recibos, hoy }),
    [suscripciones, socioId, planesTarifa, socios, recibos, hoy],
  );
  const terminada = (f: FilaContratada) => TERMINADAS.includes(suscripciones.find((s) => s.id === f.id)?.estado ?? 'ACTIVA');
  const vivas = filas.filter((f) => !terminada(f));
  const anteriores = filas.filter(terminada);
  // Sin nada en vigor, lo anterior se ve: ahí está «Reactivar».
  const abiertas = verAnteriores ?? vivas.length === 0;

  if (!dataLoaded) return <p role="status" className="py-10 text-center text-[14px] text-muted-foreground">Cargando sus bonos…</p>;
  if (!socio) return <p className="py-10 text-center text-[14px] font-medium text-muted-foreground">Cliente no encontrado.</p>;

  return (
    <div className="mx-auto max-w-[560px] pb-6" data-testid="gestion-bonos">
      <h1 className="text-[22px] font-semibold text-foreground">Bono o cuota</h1>
      <p className="mt-0.5 truncate text-[13.5px] text-muted-foreground">{[socio.nombre, socio.apellidos].filter(Boolean).join(' ')}</p>

      <div className="mt-4 flex flex-col gap-3">
        {/* La pausa es de la persona: una vez, no en cada tarjeta. */}
        <Persona socioId={socioId} avisos={avisos} pausas={pausas} sinPlan={vivas.length === 0} />
        {/* Una sola lista con clave: al cambiar de cuota, la anterior baja a «Anteriores» sin desmontarse, y lo que
            tenga abierto («¿Le das una clase fija?») sigue en pantalla. */}
        {[
          ...vivas.map((f) => <Tarjeta key={f.id} fila={f} socioId={socioId} avisos={avisos} pausas={pausas} />),
          anteriores.length > 0 && (
            <button key="anteriores" type="button" aria-expanded={abiertas} onClick={() => setVerAnteriores(!abiertas)}
              className="flex min-h-11 items-center text-left text-[13.5px] font-semibold text-foreground">
              Anteriores ({anteriores.length})
            </button>
          ),
          ...anteriores.map((f) => <Tarjeta key={f.id} fila={f} socioId={socioId} avisos={avisos} pausas={pausas} anterior oculta={!abiertas} />),
        ]}
      </div>

      {/* Salida explícita a lo que no está aquí: recibos, cobros sueltos y el resto de la ficha. */}
      <Link href={`/clientas/${socioId}?pestana=pagos`} className={cn(tarjetaPn, 'mt-4 flex min-h-12 items-center justify-between px-4 text-[14px] font-medium text-foreground')}>
        Cobros y recibos <ChevronRight size={16} aria-hidden className="text-muted-foreground" />
      </Link>

      {toast.message && <Toast message={toast.message} variant={toast.variant} action={toast.action} onDismiss={toast.dismiss} />}
    </div>
  );
}

function Tarjeta({ fila, socioId, avisos, pausas, anterior = false, oculta = false }: {
  fila: FilaContratada; socioId: string; avisos: AvisosMembresia; pausas: ReturnType<typeof usePausas>; anterior?: boolean; oculta?: boolean;
}) {
  const { suscripciones, planesTarifa } = useStudio();
  const suscripcion = suscripciones.find((s) => s.id === fila.id);
  const gestion = useGestionMembresia({ socioId, suscripcion, avisos, pausasCompartidas: pausas });
  const { puede } = gestion;
  const estado = ESTADO_CONTRATADA[fila.estado];
  const plan = planesTarifa.find((p) => p.id === fila.planId);
  const cuota = fila.tipo === 'MENSUAL';
  const cobro = fila.proximoCobro;
  // Una sola acción a la vista: volver de una pausa o, si no, cambiarla. Reactivar es de las anteriores.
  const principal = puede.reanudar ? { texto: 'Reanudar', alPulsar: () => void gestion.reanudar() }
      : puede.cambiar ? { texto: cuota ? 'Cambiar de tarifa' : 'Asignar otro bono', alPulsar: gestion.abrirAsignar }
        : null;
  const resto = [
    ...(puede.cambiar && puede.reanudar ? [{ texto: cuota ? 'Cambiar de tarifa' : 'Asignar otro bono', alPulsar: gestion.abrirAsignar }] : []),
    ...(puede.pausar ? [{ texto: 'Pausar', alPulsar: gestion.abrirPausa, apagado: puede.pausarApagado, ayuda: puede.pausarAyuda }] : []),
    ...(puede.cambiarFecha ? [{ texto: 'Cambiar fecha de renovación', alPulsar: gestion.abrirFechaRenovacion }] : []),
    ...(puede.deshacerBaja ? [{ texto: 'Quitar la baja programada', alPulsar: () => void gestion.quitarBajaProgramada(), apagado: gestion.ocupado }] : []),
    ...(puede.darDeBaja ? [{ texto: 'Dar de baja', alPulsar: gestion.abrirBaja, apagado: gestion.ocupado, peligro: true }] : []),
  ];

  if (anterior) {
    return (
      <>
        {!oculta && (
          <section className={cn(tarjetaPn, 'px-4 py-3')} data-testid="bono-anterior" aria-label={fila.plan}>
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-[13.5px] text-foreground">{fila.plan}</span>
              <span className="shrink-0 text-[12.5px] text-muted-foreground">{estado.etiqueta}{fila.fin ? ` · ${dia(fila.fin)}` : ''}</span>
            </div>
            {puede.reactivar && (
              <button type="button" onClick={() => void gestion.reactivar()} disabled={gestion.reactivando} className={cn(botonSecundario, 'mt-2 min-h-11 w-full justify-center')}>
                {gestion.reactivando ? 'Calculando…' : 'Reactivar'}
              </button>
            )}
          </section>
        )}
        {gestion.dialogos}
      </>
    );
  }

  return (
    <section className={cn(tarjetaPn, 'p-4')} data-testid="bono" aria-label={fila.plan}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-[16px] font-semibold text-foreground">{fila.plan}</h2>
        <Insignia tono={estado.tono}>{estado.etiqueta}</Insignia>
      </div>
      {fila.saldo !== '—' && <p className="mt-2 text-[20px] font-semibold tabular-nums text-foreground">{fila.saldo}</p>}
      <p className="mt-1 text-[13px] text-muted-foreground">
        {[fila.fin && `${cuota ? 'Cubierta' : 'Caduca'} ${cuota ? 'hasta el' : 'el'} ${dia(fila.fin)}`,
          cobro.fecha ? `Próximo cobro el ${dia(cobro.fecha)}${cobro.importe !== null ? `: ${formatEuro(cobro.importe)}` : ''}` : cobro.texto,
        ].filter(Boolean).join(' · ')}
      </p>
      {fila.deuda > 0 && <p className="mt-2 text-[13.5px] font-semibold text-destructive">Debe {formatEuro(fila.deuda)}</p>}
      {plan?.repartoSesiones?.length ? <SaldoPorActividad socioId={socioId} suscripcionId={fila.id} /> : null}

      {principal && <button type="button" onClick={principal.alPulsar} className={cn(botonPrimario, 'mt-3 min-h-11 w-full justify-center')}>{principal.texto}</button>}
      {resto.length > 0 && (
        <details className="mt-1">
          <summary className="flex min-h-11 cursor-pointer items-center justify-center text-[13.5px] font-semibold text-muted-foreground">Más opciones</summary>
          <div className="space-y-2">
            {resto.map((a) => (
              <button key={a.texto} type="button" onClick={a.alPulsar} disabled={'apagado' in a && a.apagado} title={'ayuda' in a ? a.ayuda : undefined}
                className={cn(botonSecundario, 'min-h-11 w-full justify-center', 'peligro' in a && 'text-destructive')}>
                {a.texto}
              </button>
            ))}
          </div>
        </details>
      )}
      {gestion.dialogos}
    </section>
  );
}

/** Lo que es de la persona y no de un plan: su pausa y, si no tiene nada en vigor, asignarle uno. Siempre montado. */
function Persona({ socioId, avisos, pausas, sinPlan }: { socioId: string; avisos: AvisosMembresia; pausas: ReturnType<typeof usePausas>; sinPlan: boolean }) {
  const { refrescarTrasPausa } = useStudio();
  const rol = useRol();
  const gestion = useGestionMembresia({ socioId, suscripcion: undefined, avisos, pausasCompartidas: pausas });
  return (
    <>
      {/* Cambiar, terminar o anular una pausa abierta va con el permiso de cobros, como en la ficha del panel. */}
      <EstadoPausa socioId={socioId} pausas={pausas} puedeEditar={puedeMoverDinero(rol)} onEditar={gestion.abrirPausa} onCambio={() => refrescarTrasPausa(socioId)} onAviso={avisos.ok} />
      {sinPlan && (
        <div className={cn(tarjetaPn, 'p-4 text-center')}>
          <p className="text-[14px] text-muted-foreground">Sin bono ni cuota en vigor.</p>
          {gestion.puede.asignar && <button type="button" onClick={gestion.abrirAsignar} className={cn(botonPrimario, 'mt-3 min-h-11 w-full justify-center')}>Asignar un plan</button>}
        </div>
      )}
      {gestion.dialogos}
    </>
  );
}
