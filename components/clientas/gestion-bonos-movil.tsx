'use client';

// Los bonos y cuotas de UNA persona en el teléfono: qué tiene, cuánto le queda, hasta cuándo, y qué se puede hacer.
// Es la pantalla a la que lleva «Gestionar bono o cuota» de la ficha de Manager. Aquí no hay reglas nuevas: las acciones,
// sus permisos y sus confirmaciones son las de `useGestionMembresia` (las de la ficha del panel y Membresías).
// Vive en el panel y no en `app/manager` porque necesita los datos del estudio, que Manager no carga.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { EstadoPausa } from '@/components/clientas/ficha/pausa-membresia';
import { SaldoPorActividad } from '@/components/clientas/saldo-por-actividad';
import { useGestionMembresia, type AvisosMembresia } from '@/components/membresias/gestion-membresia';
import { Insignia, botonPrimario, botonSecundario, tarjetaPn } from '@/components/membresias/polaris';
import { Toast, useToast } from '@/components/ui/toast';
import { ESTADO_CONTRATADA, filasContratadas, type FilaContratada } from '@/lib/membresias/contratadas';
import { useStudio } from '@/lib/studio-context';
import type { Suscripcion } from '@/lib/types';
import { cn, formatEuro, hoyEnEstudio } from '@/lib/utils';

const FORMATO_DIA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dia = (iso: string) => FORMATO_DIA.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
const TERMINADAS: readonly Suscripcion['estado'][] = ['CANCELADA', 'EXPIRADA'];

export function GestionBonosMovil({ socioId }: { socioId: string }) {
  const { dataLoaded, socios, suscripciones, planesTarifa, recibos } = useStudio();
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

  if (!dataLoaded) return <p role="status" className="py-10 text-center text-[14px] text-muted-foreground">Cargando sus bonos…</p>;
  if (!socio) return <p className="py-10 text-center text-[14px] font-medium text-muted-foreground">Cliente no encontrado.</p>;

  return (
    <div className="mx-auto max-w-[560px] pb-6" data-testid="gestion-bonos">
      <h1 className="text-[22px] font-semibold text-foreground">Bono o cuota</h1>
      <p className="mt-0.5 truncate text-[13.5px] text-muted-foreground">{[socio.nombre, socio.apellidos].filter(Boolean).join(' ')}</p>

      <div className="mt-4 space-y-3">
        {vivas.map((f) => <Tarjeta key={f.id} fila={f} socioId={socioId} avisos={avisos} />)}
        {vivas.length === 0 && <SinPlan socioId={socioId} avisos={avisos} />}
      </div>

      {anteriores.length > 0 && (
        <details className="mt-4">
          <summary className="flex min-h-11 cursor-pointer items-center text-[13.5px] font-semibold text-foreground">Anteriores ({anteriores.length})</summary>
          <ul className={cn(tarjetaPn, 'divide-y divide-border')}>
            {anteriores.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="min-w-0 truncate text-[13.5px] text-foreground">{f.plan}</span>
                <span className="shrink-0 text-[12.5px] text-muted-foreground">{ESTADO_CONTRATADA[f.estado].etiqueta}{f.fin ? ` · ${dia(f.fin)}` : ''}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Salida explícita a lo que no está aquí: recibos, cobros sueltos y el resto de la ficha. */}
      <Link href={`/clientas/${socioId}?pestana=pagos`} className={cn(tarjetaPn, 'mt-4 flex min-h-12 items-center justify-between px-4 text-[14px] font-medium text-foreground')}>
        Cobros y recibos <ChevronRight size={16} aria-hidden className="text-muted-foreground" />
      </Link>

      {toast.message && <Toast message={toast.message} variant={toast.variant} action={toast.action} onDismiss={toast.dismiss} />}
    </div>
  );
}

function Tarjeta({ fila, socioId, avisos }: { fila: FilaContratada; socioId: string; avisos: AvisosMembresia }) {
  const { suscripciones, planesTarifa, refrescarTrasPausa } = useStudio();
  const suscripcion = suscripciones.find((s) => s.id === fila.id);
  const gestion = useGestionMembresia({ socioId, suscripcion, avisos });
  const { puede } = gestion;
  const estado = ESTADO_CONTRATADA[fila.estado];
  const plan = planesTarifa.find((p) => p.id === fila.planId);
  const cuota = fila.tipo === 'MENSUAL';
  const cobro = fila.proximoCobro;
  // Una sola acción a la vista: la que desbloquea (volver de una pausa o reactivar) o, si no, cambiarla.
  const principal = puede.reanudar ? { texto: 'Reanudar', alPulsar: () => void gestion.reanudar() }
    : puede.reactivar ? { texto: gestion.reactivando ? 'Calculando…' : 'Reactivar', alPulsar: () => void gestion.reactivar() }
      : puede.cambiar ? { texto: cuota ? 'Cambiar de tarifa' : 'Asignar otro bono', alPulsar: gestion.abrirAsignar }
        : null;
  const resto = [
    ...(puede.cambiar && (puede.reanudar || puede.reactivar) ? [{ texto: cuota ? 'Cambiar de tarifa' : 'Asignar otro bono', alPulsar: gestion.abrirAsignar }] : []),
    ...(puede.pausar ? [{ texto: 'Pausar', alPulsar: gestion.abrirPausa, apagado: puede.pausarApagado, ayuda: puede.pausarAyuda }] : []),
    ...(puede.cambiarFecha ? [{ texto: 'Cambiar fecha de renovación', alPulsar: gestion.abrirFechaRenovacion }] : []),
    ...(puede.deshacerBaja ? [{ texto: 'Quitar la baja programada', alPulsar: () => void gestion.quitarBajaProgramada(), apagado: gestion.ocupado }] : []),
    ...(puede.darDeBaja ? [{ texto: 'Dar de baja', alPulsar: gestion.abrirBaja, apagado: gestion.ocupado, peligro: true }] : []),
  ];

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
      <EstadoPausa socioId={socioId} pausas={gestion.pausas} puedeEditar={puede.pausar || puede.reanudar} onEditar={gestion.abrirPausa} onCambio={() => refrescarTrasPausa(socioId)} onAviso={avisos.ok} />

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

function SinPlan({ socioId, avisos }: { socioId: string; avisos: AvisosMembresia }) {
  const gestion = useGestionMembresia({ socioId, suscripcion: undefined, avisos });
  return (
    <div className={cn(tarjetaPn, 'p-4 text-center')}>
      <p className="text-[14px] text-muted-foreground">Sin bono ni cuota en vigor.</p>
      {gestion.puede.asignar && <button type="button" onClick={gestion.abrirAsignar} className={cn(botonPrimario, 'mt-3 min-h-11 w-full justify-center')}>Asignar un plan</button>}
      {gestion.dialogos}
    </div>
  );
}
