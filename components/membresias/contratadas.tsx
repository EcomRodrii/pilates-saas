'use client';

// ─────────────────────────────────────────────────────────────────────────────
// «Membresías → Contratadas» (20-dic-2026): lo que tiene contratado cada cliente,
// separado del catálogo (lo que se vende). Una fila por suscripción, con su estado,
// su saldo, el próximo cobro y lo que debe; al abrirla, sus recibos, su historia y
// las mismas acciones que la ficha del cliente (`useGestionMembresia`).
//
// No lee nada nuevo de la base: todo sale de lo que el panel ya tiene cargado
// (`lib/membresias/contratadas.ts`, puro y probado). Tampoco cobra por su cuenta:
// asignar, cambiar, pausar, reactivar y dar de baja van por los flujos de siempre.
// ─────────────────────────────────────────────────────────────────────────────

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle, ArrowUpRight, CalendarClock, ChevronDown, CircleHelp, Euro, Layers, PauseCircle, Plus, Search, UserRound, X,
} from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useRol, puedeMoverDinero, puedeVerFinanzas } from '@/lib/permisos';
import type { Recibo, TipoPlan } from '@/lib/types';
import { cn, formatEuro, hoyEnEstudio } from '@/lib/utils';
import { NOMBRE_TIPO_PLAN } from '@/lib/planes/formulario';
import { situacionRecibo } from '@/lib/billing/situacion-recibo';
import {
  ESTADO_CONTRATADA, FILTROS_CONTRATADAS, cuentasPorFiltro, filasContratadas, filtrarContratadas, recibosDeMembresia,
  type FilaContratada, type FiltroContratadas, type TonoEstado,
} from '@/lib/membresias/contratadas';
import { useGestionMembresia, type AvisosMembresia } from '@/components/membresias/gestion-membresia';
import { EstadoPausa } from '@/components/clientas/ficha/pausa-membresia';
import { ICONO_TIPO, TONO_TIPO } from '@/components/productos/paquetes-nuevo';
import { Baldosa, TONOS } from '@/components/dashboard/vivo';
import { DashboardDrawer } from '@/components/ui/dashboard-drawer';
import { LibroDeSaldo, ReservasDeMembresia } from '@/components/membresias/detalle-secciones';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const POR_PAGINA = 50;

const COLOR_TONO: Record<TonoEstado, string> = {
  exito: 'var(--success)',
  aviso: 'var(--warning)',
  peligro: 'var(--destructive)',
  info: 'var(--info)',
  neutro: 'var(--muted-foreground)',
};

// Fechas 'YYYY-MM-DD' en palabras, sin pasar por la zona del navegador.
const FORMATO_DIA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function dia(iso: string | null | undefined): string {
  if (!iso) return '—';
  return FORMATO_DIA.format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
}

function PastillaEstadoMembresia({ fila }: { fila: Pick<FilaContratada, 'estado'> }) {
  const e = ESTADO_CONTRATADA[fila.estado];
  const c = COLOR_TONO[e.tono];
  return (
    <span
      data-testid="estado-membresia"
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold"
      style={{ color: c, backgroundColor: `color-mix(in srgb, ${c} 12%, transparent)` }}
    >
      <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: c }} />
      {e.etiqueta}
    </span>
  );
}

function Etiquetas({ fila }: { fila: FilaContratada }) {
  return (
    <>
      {fila.mixta && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-foreground">Mixta</span>}
      {fila.cortesia && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-foreground">Cortesía</span>}
      {fila.stripe && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-foreground">Stripe</span>}
    </>
  );
}

function ProximoCobro({ fila, alineado = 'izq' }: { fila: FilaContratada; alineado?: 'izq' | 'der' }) {
  const p = fila.proximoCobro;
  if (!p.fecha) return <span className="text-[13px] text-muted-foreground">{p.texto}</span>;
  return (
    <span className={cn('block', alineado === 'der' && 'text-right')}>
      <span className="block text-[13px] font-medium text-foreground tabular-nums">{dia(p.fecha)}</span>
      <span className="block text-[12px] text-muted-foreground tabular-nums">
        {p.importe !== null ? formatEuro(p.importe) : p.texto}
      </span>
    </span>
  );
}

// ─── Lista ────────────────────────────────────────────────────────────────────

export function MembresiasContratadas({ avisos, planId, onPlanId }: {
  avisos: AvisosMembresia;
  /** Filtro por tarifa (llega desde «La tienen» del catálogo). */
  planId: string | null;
  onPlanId: (id: string | null) => void;
}) {
  const { suscripciones, planesTarifa, socios, recibos } = useStudio();
  const mueveDinero = puedeMoverDinero(useRol());
  const [hoy] = useState(() => hoyEnEstudio());
  const [filtro, setFiltro] = useState<FiltroContratadas>('vigentes');
  const [tipo, setTipo] = useState<TipoPlan | 'TODOS'>('TODOS');
  const [texto, setTexto] = useState('');
  const [visibles, setVisibles] = useState(POR_PAGINA);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [eligiendoCliente, setEligiendoCliente] = useState(false);
  // Cliente al que se asigna desde aquí; la clave remonta el flujo en cada intento.
  const [asignandoA, setAsignandoA] = useState<{ socioId: string; clave: number } | null>(null);
  const [verAyuda, setVerAyuda] = useState(false);

  const filas = useMemo(
    () => filasContratadas({ suscripciones, planes: planesTarifa, socios, recibos, hoy }),
    [suscripciones, planesTarifa, socios, recibos, hoy],
  );
  const cuentas = useMemo(() => cuentasPorFiltro(filas), [filas]);
  const filtradas = useMemo(() => filtrarContratadas(filas, { filtro, tipo, planId, texto }), [filas, filtro, tipo, planId, texto]);
  const deudaTotal = useMemo(() => filas.reduce((n, f) => n + (f.enPausa || ESTADO_CONTRATADA[f.estado].orden < 6 ? f.deuda : 0), 0), [filas]);
  const enSieteDias = useMemo(() => {
    const limite = new Date(`${hoy}T12:00:00Z`);
    limite.setUTCDate(limite.getUTCDate() + 7);
    const hasta = limite.toISOString().slice(0, 10);
    return filas.filter(f => f.proximoCobro.fecha && f.proximoCobro.fecha <= hasta && !f.stripe);
  }, [filas, hoy]);
  const planFiltrado = planId ? planesTarifa.find(p => p.id === planId) ?? null : null;
  const pagina = filtradas.slice(0, visibles);

  const cambiarFiltro = (f: FiltroContratadas) => { setFiltro(f); setVisibles(POR_PAGINA); };

  return (
    <section data-testid="membresias-contratadas" className="space-y-4">
      {/* Cifras: lo que pide atención primero; cada una filtra la lista. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra Icono={Layers} etiqueta="En vigor" valor={String(cuentas.vigentes)} pie="Activas, con baja programada o pendientes de pago" onClick={() => cambiarFiltro('vigentes')} activa={filtro === 'vigentes'} />
        <Cifra Icono={AlertTriangle} etiqueta="Requieren atención" valor={String(cuentas.atencion)} pie={deudaTotal > 0 ? `${formatEuro(deudaTotal)} pendientes de cobro` : 'Sin pagos pendientes'} onClick={() => cambiarFiltro('atencion')} activa={filtro === 'atencion'} tono={cuentas.atencion > 0 ? 'peligro' : undefined} />
        <Cifra Icono={PauseCircle} etiqueta="En pausa" valor={String(cuentas.pausadas)} pie="No reservan ni pagan cuota mientras dure" onClick={() => cambiarFiltro('pausadas')} activa={filtro === 'pausadas'} />
        <Cifra Icono={CalendarClock} etiqueta="Renuevan en 7 días" valor={String(enSieteDias.length)} pie={enSieteDias.length ? `${formatEuro(enSieteDias.reduce((n, f) => n + (f.proximoCobro.importe ?? 0), 0))} a cobrar (sin contar Stripe)` : 'Ninguna en los próximos 7 días'} />
      </div>

      {/* Ayuda contextual: qué significa cada cosa y qué pasa al tocarla. */}
      <div className="rounded-t-card border border-border bg-card px-4 py-3 shadow-t-card">
        <button type="button" onClick={() => setVerAyuda(v => !v)} aria-expanded={verAyuda} className="zona-tactil flex w-full items-center gap-2 text-left text-[13px] font-semibold text-foreground">
          <CircleHelp size={15} aria-hidden className="text-muted-foreground" />
          Cómo funciona esta lista
          <ChevronDown size={15} aria-hidden className={cn('ml-auto text-muted-foreground transition-transform', verAyuda && 'rotate-180')} />
        </button>
        {verAyuda && (
          <div data-testid="ayuda-contratadas" className="mt-3 grid gap-3 text-[13px] text-muted-foreground md:grid-cols-3">
            <p><b className="font-semibold text-foreground">Catálogo y contratadas.</b> En Catálogo defines lo que vendes. Aquí ves lo que tiene cada cliente: cambiar una tarifa del catálogo no cambia lo que ya contrataron.</p>
            <p><b className="font-semibold text-foreground">Próximo cobro.</b> Una cuota se renueva el día siguiente al último cubierto, al precio de su tarifa. Las de Stripe las cobra Stripe. Bonos, clases sueltas, cortesías y bajas programadas no tienen cobro siguiente.</p>
            <p><b className="font-semibold text-foreground">Acciones.</b> Abre una fila para asignar, cambiar, pausar, reactivar o dar de baja. Son las mismas acciones que en la ficha del cliente, y antes de confirmar se explica lo que se cobra y lo que pierde.</p>
          </div>
        )}
      </div>

      {/* Filtros */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:pb-0" role="group" aria-label="Filtrar membresías">
          {FILTROS_CONTRATADAS.map(f => (
            <button
              key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => cambiarFiltro(f.id)}
              data-testid={`filtro-${f.id}`}
              className={cn(
                'zona-tactil shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-semibold transition-colors',
                filtro === f.id ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground hover:text-foreground',
              )}
            >
              {f.etiqueta} <span className="tabular-nums opacity-80">{cuentas[f.id]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-1 flex-wrap items-center gap-2 xl:justify-end">
          <label className="relative w-full min-w-0 sm:w-auto sm:flex-1 xl:max-w-xs">
            <span className="sr-only">Buscar por cliente o tarifa</span>
            <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search" value={texto} onChange={e => { setTexto(e.target.value); setVisibles(POR_PAGINA); }}
              placeholder="Buscar cliente o tarifa" data-testid="buscar-contratadas"
              className="h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-base text-foreground placeholder:text-muted-foreground md:text-sm"
            />
          </label>
          <label>
            <span className="sr-only">Tipo de membresía</span>
            <select
              value={tipo} onChange={e => { setTipo(e.target.value as TipoPlan | 'TODOS'); setVisibles(POR_PAGINA); }}
              className="h-10 rounded-xl border border-border bg-card px-3 text-base text-foreground md:text-sm"
            >
              <option value="TODOS">Todos los tipos</option>
              <option value="MENSUAL">Cuotas</option>
              <option value="BONO">Bonos</option>
              <option value="PUNTUAL">Clases sueltas</option>
            </select>
          </label>
          {mueveDinero && (
            <button
              type="button" onClick={() => setEligiendoCliente(true)} data-testid="asignar-membresia"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground hover:brightness-95"
            >
              <Plus size={15} aria-hidden /> Asignar membresía
            </button>
          )}
        </div>
      </div>

      {planFiltrado && (
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
          Solo la tarifa
          <span className="inline-flex items-center gap-1 rounded-full bg-muted py-0.5 pl-2.5 pr-1 font-semibold text-foreground">
            {planFiltrado.nombre}
            <button type="button" onClick={() => onPlanId(null)} aria-label="Quitar el filtro de tarifa" className="zona-tactil rounded-full p-0.5 hover:bg-card">
              <X size={13} aria-hidden />
            </button>
          </span>
        </p>
      )}

      {filtradas.length === 0 ? (
        <div className="rounded-t-card border border-dashed border-border bg-card px-6 py-10 text-center">
          <p className="text-[15px] font-semibold text-foreground">
            {filas.length === 0 ? 'Todavía nadie tiene una membresía' : 'Ninguna membresía con estos filtros'}
          </p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
            {filas.length === 0
              ? 'Cuando asignes una cuota, un bono o una clase suelta (aquí, en la ficha del cliente, en la Caja o con una compra online), aparecerá en esta lista.'
              : 'Prueba con otro filtro o quita la búsqueda.'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-t-card border border-border bg-card shadow-t-card">
          {/* Escritorio */}
          <table className="hidden w-full text-left md:table">
            <thead>
              <tr className="border-b border-border text-[12px] font-semibold text-muted-foreground">
                <th scope="col" className="px-4 py-3 font-semibold">Cliente</th>
                <th scope="col" className="px-3 py-3 font-semibold">Membresía</th>
                <th scope="col" className="px-3 py-3 font-semibold">Estado</th>
                <th scope="col" className="px-3 py-3 font-semibold">Saldo</th>
                <th scope="col" className="px-3 py-3 font-semibold">Próximo cobro</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Pendiente</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {pagina.map(f => (
                <tr key={f.id} data-testid="fila-contratada" className="cursor-pointer align-middle transition-colors hover:bg-muted/40" onClick={() => setAbierta(f.id)}>
                  <td className="px-4 py-3">
                    <button type="button" onClick={e => { e.stopPropagation(); setAbierta(f.id); }} className="zona-tactil min-w-0 text-left">
                      <span className="block truncate text-[14px] font-semibold text-foreground">{f.cliente}</span>
                      <span className="block truncate text-[12px] text-muted-foreground">Desde {dia(f.inicio)}</span>
                    </button>
                  </td>
                  <td className="px-3 py-3">
                    <span className="flex items-center gap-2.5">
                      {f.tipo && <Baldosa tono={TONO_TIPO[f.tipo]} Icono={ICONO_TIPO[f.tipo]} tamano="sm" />}
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-medium text-foreground">{f.plan}</span>
                        <span className="flex flex-wrap items-center gap-1 text-[12px] font-semibold" style={{ color: f.tipo ? TONOS[TONO_TIPO[f.tipo]] : undefined }}>
                          {f.tipo ? NOMBRE_TIPO_PLAN[f.tipo] : '—'} <Etiquetas fila={f} />
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-3"><PastillaEstadoMembresia fila={f} /></td>
                  <td className="px-3 py-3 text-[13px] text-foreground">{f.saldo}</td>
                  <td className="px-3 py-3"><ProximoCobro fila={f} /></td>
                  <td className="whitespace-nowrap px-3 py-3 text-right text-[13.5px] font-semibold tabular-nums" style={{ color: f.deuda > 0 ? 'var(--destructive)' : 'var(--muted-foreground)' }}>
                    {f.deuda > 0 ? formatEuro(f.deuda) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Móvil */}
          <ul className="divide-y divide-border md:hidden">
            {pagina.map(f => (
              <li key={f.id}>
                <button type="button" data-testid="fila-contratada-movil" onClick={() => setAbierta(f.id)} className="zona-tactil flex w-full items-start gap-3 px-4 py-3 text-left">
                  {f.tipo && <Baldosa tono={TONO_TIPO[f.tipo]} Icono={ICONO_TIPO[f.tipo]} tamano="sm" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-foreground">{f.cliente}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{f.plan} · {f.saldo}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5"><PastillaEstadoMembresia fila={f} /><Etiquetas fila={f} /></span>
                  </span>
                  <span className="shrink-0 text-right">
                    {f.deuda > 0
                      ? <span className="block text-[14px] font-semibold tabular-nums text-destructive">{formatEuro(f.deuda)}</span>
                      : <ProximoCobro fila={f} alineado="der" />}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {filtradas.length > visibles && (
            <div className="border-t border-border px-4 py-3 text-center">
              <button type="button" onClick={() => setVisibles(v => v + POR_PAGINA)} className="zona-tactil text-[13px] font-semibold text-foreground underline underline-offset-2">
                Ver más ({filtradas.length - visibles} más)
              </button>
            </div>
          )}
        </div>
      )}

      {abierta && <DetalleMembresia suscripcionId={abierta} onCerrar={() => setAbierta(null)} avisos={avisos} />}

      <SelectorCliente
        abierto={eligiendoCliente}
        onCerrar={() => setEligiendoCliente(false)}
        onElegir={socioId => { setEligiendoCliente(false); setAsignandoA(a => ({ socioId, clave: (a?.clave ?? 0) + 1 })); }}
      />
      {asignandoA && <AsignarMembresia key={asignandoA.clave} socioId={asignandoA.socioId} avisos={avisos} />}
    </section>
  );
}

function Cifra({ Icono, etiqueta, valor, pie, onClick, activa, tono }: {
  Icono: React.ElementType; etiqueta: string; valor: string; pie: string; onClick?: () => void; activa?: boolean; tono?: TonoEstado;
}) {
  const cuerpo = (
    <>
      <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-muted-foreground">
        <Icono size={14} aria-hidden style={tono ? { color: COLOR_TONO[tono] } : undefined} /> {etiqueta}
      </span>
      <span className="mt-1 block text-[26px] font-bold leading-none tracking-tight tabular-nums text-foreground">{valor}</span>
      <span className="mt-1.5 block text-[12px] text-muted-foreground">{pie}</span>
    </>
  );
  const clase = cn('rounded-t-card border bg-card p-4 text-left shadow-t-card transition-colors', activa ? 'border-foreground/40' : 'border-border');
  return onClick
    ? <button type="button" onClick={onClick} aria-pressed={activa} className={cn(clase, 'zona-tactil hover:bg-muted/40')}>{cuerpo}</button>
    : <div className={clase}>{cuerpo}</div>;
}

// ─── Detalle de una membresía ─────────────────────────────────────────────────

function DetalleMembresia({ suscripcionId, onCerrar, avisos }: { suscripcionId: string; onCerrar: () => void; avisos: AvisosMembresia }) {
  const { suscripciones, planesTarifa, socios, recibos, refrescarTrasPausa } = useStudio();
  const [hoy] = useState(() => hoyEnEstudio());
  const suscripcion = suscripciones.find(s => s.id === suscripcionId);
  const socioId = suscripcion?.socioId ?? '';
  const gestion = useGestionMembresia({ socioId, suscripcion, avisos });
  const fila = useMemo(() => {
    if (!suscripcion) return null;
    return filasContratadas({ suscripciones: [suscripcion], planes: planesTarifa, socios, recibos, hoy })[0] ?? null;
  }, [suscripcion, planesTarifa, socios, recibos, hoy]);
  const susRecibos = useMemo(() => recibosDeMembresia(recibos, suscripcionId), [recibos, suscripcionId]);
  const { puede } = gestion;
  const verSaldo = puedeVerFinanzas(useRol());

  return (
    <DashboardDrawer open onClose={onCerrar} label={fila ? `Membresía de ${fila.cliente}` : 'Membresía'}>
      <div data-testid="detalle-membresia" className="flex h-full flex-col">
        <div className="flex items-start gap-3 border-b border-border px-5 py-4">
          {fila?.tipo && <Baldosa tono={TONO_TIPO[fila.tipo]} Icono={ICONO_TIPO[fila.tipo]} />}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[17px] font-semibold text-foreground">{fila?.plan ?? 'Membresía'}</h2>
            {fila && (
              <Link href={`/clientas/${fila.socioId}`} className="mt-0.5 inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground hover:underline">
                <UserRound size={13} aria-hidden /> {fila.cliente} <ArrowUpRight size={12} aria-hidden />
              </Link>
            )}
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="zona-tactil rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X size={18} aria-hidden />
          </button>
        </div>

        {!fila || !suscripcion ? (
          <p className="px-5 py-6 text-[14px] text-muted-foreground">Esta membresía ya no está en la lista.</p>
        ) : (
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            <div className="flex flex-wrap items-center gap-1.5"><PastillaEstadoMembresia fila={fila} /><Etiquetas fila={fila} /></div>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
              <Dato etiqueta="Tipo" valor={fila.tipo ? NOMBRE_TIPO_PLAN[fila.tipo] : '—'} />
              <Dato etiqueta="Saldo" valor={fila.saldo} />
              <Dato etiqueta="Desde" valor={dia(fila.inicio)} />
              <Dato etiqueta={suscripcion.bajaAlVencer ? 'Se da de baja' : fila.tipo === 'MENSUAL' ? 'Cubierta hasta' : 'Caduca'} valor={fila.fin ? dia(fila.fin) : fila.tipo === 'MENSUAL' ? '—' : 'Sin caducidad'} />
              <Dato etiqueta="Próximo cobro" valor={fila.proximoCobro.fecha ? `${dia(fila.proximoCobro.fecha)} · ${fila.proximoCobro.importe !== null ? formatEuro(fila.proximoCobro.importe) : fila.proximoCobro.texto}` : fila.proximoCobro.texto} />
              <Dato etiqueta="Pendiente de cobro" valor={fila.deuda > 0 ? formatEuro(fila.deuda) : 'Nada'} destacado={fila.deuda > 0} />
            </dl>
            {fila.stripe && (
              <p className="rounded-xl bg-muted px-3 py-2 text-[12.5px] text-muted-foreground">
                Esta cuota la cobra Stripe. Cambiarla por otra cuota exige cancelarla antes en Stripe; un bono o una clase suelta conviven con ella.
              </p>
            )}

            <EstadoPausa socioId={socioId} pausas={gestion.pausas} puedeEditar={puede.pausar || puede.reanudar} onEditar={gestion.abrirPausa} onCambio={() => refrescarTrasPausa(socioId)} onAviso={avisos.ok} />

            {/* Acciones: las mismas que la ficha, con sus avisos de lo que pasa. */}
            <div className="flex flex-wrap gap-2" data-testid="acciones-membresia">
              {/* En una cuota es cambiarla; en un bono o una clase suelta es añadir otra (conviven con la cuota). */}
              {puede.cambiar && suscripcion.estado !== 'CANCELADA' && suscripcion.estado !== 'EXPIRADA' && <Accion onClick={gestion.abrirAsignar}>{fila.tipo === 'MENSUAL' ? 'Cambiar de tarifa' : 'Asignar otra'}</Accion>}
              {puede.asignar && (suscripcion.estado === 'CANCELADA' || suscripcion.estado === 'EXPIRADA') && <Accion onClick={gestion.abrirAsignar}>Asignar otra</Accion>}
              {puede.pausar && <Accion onClick={gestion.abrirPausa} disabled={puede.pausarApagado} title={puede.pausarAyuda}>Pausar</Accion>}
              {puede.reanudar && <Accion onClick={() => void gestion.reanudar()}>Reanudar</Accion>}
              {puede.reactivar && <Accion onClick={() => void gestion.reactivar()} disabled={gestion.reactivando}>{gestion.reactivando ? 'Calculando…' : 'Reactivar'}</Accion>}
              {puede.cambiarFecha && <Accion onClick={gestion.abrirFechaRenovacion}>Cambiar fecha de renovación</Accion>}
              {puede.deshacerBaja && <Accion onClick={() => void gestion.quitarBajaProgramada()} disabled={gestion.ocupado}>Quitar la baja programada</Accion>}
              {puede.darDeBaja && <Accion onClick={gestion.abrirBaja} disabled={gestion.ocupado} peligro>Dar de baja</Accion>}
            </div>

            <ReservasDeMembresia suscripcion={suscripcion} />

            {/* El libro solo existe para lo que tiene saldo de sesiones (un bono o una clase suelta). */}
            {verSaldo && fila.tipo !== 'MENSUAL' && <LibroDeSaldo suscripcionId={suscripcion.id} saldoVigente={suscripcion.sesionesRestantes} />}

            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-foreground"><Euro size={14} aria-hidden /> Recibos</h3>
              {susRecibos.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">
                  {fila.cortesia ? 'Cortesía: sin recibos.' : fila.stripe ? 'Los cobros de esta cuota están en Stripe y se apuntan al llegar.' : 'Sin recibos de esta membresía.'}
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-xl border border-border" data-testid="recibos-membresia">
                  {susRecibos.slice(0, 12).map(r => <FilaRecibo key={r.id} r={r} />)}
                </ul>
              )}
              <Link href={`/clientas/${fila.socioId}?pestana=pagos`} className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-foreground underline underline-offset-2">
                Cobrar o ver todos sus pagos en su ficha <ArrowUpRight size={12} aria-hidden />
              </Link>
            </div>

            <div>
              <h3 className="mb-2 text-[13px] font-semibold text-foreground">Historial</h3>
              <ol className="space-y-2 border-l border-border pl-4 text-[13px]" data-testid="historial-membresia">
                {historiaDe(fila, suscripcion.estado, susRecibos).map((h, i) => (
                  <li key={i} className="relative">
                    <span aria-hidden className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-border" />
                    <span className="block text-foreground">{h.texto}</span>
                    {h.fecha && <span className="block text-[12px] text-muted-foreground">{dia(h.fecha)}</span>}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
        {gestion.dialogos}
      </div>
    </DashboardDrawer>
  );
}

const TEXTO_RECIBO: Record<ReturnType<typeof situacionRecibo>, string> = {
  COBRADO: 'Cobrado', POR_COBRAR: 'Por cobrar', IMPAGADO: 'Impagado', EN_CURSO: 'En el banco', REEMBOLSADO: 'Devuelto', ANULADO: 'Anulado',
};

function FilaRecibo({ r }: { r: Recibo }) {
  const s = situacionRecibo(r);
  const color = s === 'COBRADO' ? 'var(--success)' : s === 'IMPAGADO' || s === 'POR_COBRAR' ? 'var(--destructive)' : 'var(--muted-foreground)';
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] text-foreground">{r.concepto}</span>
        <span className="block text-[12px] text-muted-foreground">{s === 'COBRADO' && r.fechaCobro ? `Cobrado el ${dia(r.fechaCobro)}` : `Vence el ${dia(r.fechaVencimiento)}`}</span>
      </span>
      <span className="text-right">
        <span className="block text-[13px] font-semibold tabular-nums text-foreground">{formatEuro(r.importe)}</span>
        <span className="block text-[11.5px] font-semibold" style={{ color }}>{TEXTO_RECIBO[s]}</span>
      </span>
    </li>
  );
}

/** Lo que ha pasado con esta membresía, del más reciente al primero, con lo que ya está cargado. */
function historiaDe(fila: FilaContratada, estado: string, recibos: Recibo[]): { texto: string; fecha: string | null }[] {
  const h: { texto: string; fecha: string | null; orden: string }[] = [];
  if (estado === 'CANCELADA') h.push({ texto: 'Dada de baja', fecha: null, orden: '9999' });
  if (estado === 'EXPIRADA') h.push({ texto: 'Caducada', fecha: fila.fin, orden: fila.fin ?? '9998' });
  if (estado === 'PAUSADA') h.push({ texto: 'En pausa', fecha: null, orden: '9997' });
  if (fila.estado === 'BAJA_PROGRAMADA' && fila.fin) h.push({ texto: 'Se dará de baja', fecha: fila.fin, orden: fila.fin });
  for (const r of recibos) {
    const s = situacionRecibo(r);
    const fecha = s === 'COBRADO' && r.fechaCobro ? r.fechaCobro.slice(0, 10) : r.fechaVencimiento;
    h.push({ texto: `${r.concepto} · ${formatEuro(r.importe)} · ${TEXTO_RECIBO[s].toLowerCase()}`, fecha, orden: fecha ?? '' });
  }
  h.push({ texto: fila.cortesia ? 'Alta de cortesía, sin cobro' : 'Alta', fecha: fila.inicio.slice(0, 10), orden: fila.inicio.slice(0, 10) });
  return h.sort((a, b) => b.orden.localeCompare(a.orden)).map(({ texto, fecha }) => ({ texto, fecha }));
}

function Dato({ etiqueta, valor, destacado }: { etiqueta: string; valor: string; destacado?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('mt-0.5 font-medium tabular-nums', destacado ? 'text-destructive' : 'text-foreground')}>{valor}</dd>
    </div>
  );
}

function Accion({ children, onClick, disabled, title, peligro }: {
  children: React.ReactNode; onClick: () => void; disabled?: boolean; title?: string; peligro?: boolean;
}) {
  return (
    <button
      type="button" onClick={onClick} disabled={disabled} title={title}
      className={cn(
        'zona-tactil min-h-10 rounded-xl border px-3.5 text-[13px] font-semibold transition-colors disabled:opacity-50',
        peligro ? 'border-destructive/30 text-destructive hover:bg-destructive/10' : 'border-border text-foreground hover:bg-muted',
      )}
    >
      {children}
    </button>
  );
}

// ─── Asignar desde aquí ───────────────────────────────────────────────────────

/** Monta el flujo de asignar de la ficha para un cliente, con el diálogo ya abierto. */
function AsignarMembresia({ socioId, avisos }: { socioId: string; avisos: AvisosMembresia }) {
  const gestion = useGestionMembresia({ socioId, suscripcion: undefined, avisos, abrirAsignarAlInicio: true });
  return <>{gestion.dialogos}</>;
}

const plano = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function SelectorCliente({ abierto, onCerrar, onElegir }: { abierto: boolean; onCerrar: () => void; onElegir: (socioId: string) => void }) {
  const { socios } = useStudio();
  const [q, setQ] = useState('');
  const resultados = useMemo(() => {
    const t = plano(q.trim());
    const activos = socios.filter(s => s.activo !== false);
    const encontrados = t ? activos.filter(s => plano(`${s.nombre} ${s.apellidos} ${s.email}`).includes(t)) : activos;
    return encontrados.slice(0, 8);
  }, [socios, q]);
  return (
    <Dialog open={abierto} onOpenChange={o => { if (!o) { onCerrar(); setQ(''); } }}>
      <DialogContent className="max-w-sm" data-testid="selector-cliente">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-foreground">¿A quién se la asignas?</DialogTitle>
        </DialogHeader>
        <label className="relative mt-2 block">
          <span className="sr-only">Buscar cliente</span>
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            autoFocus type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Nombre o correo"
            className="h-11 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-base text-foreground"
          />
        </label>
        <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto">
          {resultados.map(s => (
            <li key={s.id}>
              <button type="button" onClick={() => { onElegir(s.id); setQ(''); }} className="zona-tactil w-full rounded-xl px-3 py-2 text-left hover:bg-muted">
                <span className="block text-[14px] font-semibold text-foreground">{`${s.nombre} ${s.apellidos ?? ''}`.trim()}</span>
                {s.email && <span className="block truncate text-[12px] text-muted-foreground">{s.email}</span>}
              </button>
            </li>
          ))}
          {resultados.length === 0 && <li className="px-3 py-4 text-center text-[13px] text-muted-foreground">Ningún cliente activo con ese nombre.</li>}
        </ul>
        <p className="mt-1 text-[12px] text-muted-foreground">El cliente tiene que existir: si es nuevo, créalo antes en Clientes.</p>
      </DialogContent>
    </Dialog>
  );
}
