'use client';

// Los bonos y cuotas de UNA persona en el teléfono: qué tiene, cuánto le queda, hasta cuándo, y qué se puede hacer.
// Es la pantalla a la que lleva «Gestionar bono o cuota» de la ficha de Manager. Aquí no hay reglas nuevas: las acciones,
// sus permisos y sus confirmaciones son las de `useGestionMembresia` (las de la ficha del panel y Membresías).
// Vive en el panel y no en `app/manager` porque necesita los datos del estudio, que Manager no carga.

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Boton, Cabecera, HojaAcciones, Pantalla, Renglon, Sello, Tarjeta as TarjetaMv, Vacio } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { EstadoPausa, usePausas } from '@/components/clientas/ficha/pausa-membresia';
import { SaldoPorActividad } from '@/components/clientas/saldo-por-actividad';
import { DashboardSheet } from '@/components/ui/dashboard-sheet';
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

const TONO_SELLO = { exito: 'verde', aviso: 'amarillo', peligro: 'rosa', info: 'azul', neutro: undefined } as const;

export function GestionBonosMovil({ socioId }: { socioId: string }) {
  const { dataLoaded, socios, suscripciones, planesTarifa, recibos } = useStudio();
  const rol = useRol();
  const movil = usePanelMovil();
  const router = useRouter();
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

  if (movil) return (
    <Pantalla data-testid="gestion-bonos">
      <Cabecera titulo="Bono o cuota" sub={[socio.nombre, socio.apellidos].filter(Boolean).join(' ')} atras={() => router.push(`/clientas/${socioId}`)} />
      <Persona socioId={socioId} avisos={avisos} pausas={pausas} sinPlan={vivas.length === 0} />
      {[
        ...vivas.map((f) => <Tarjeta key={f.id} fila={f} socioId={socioId} avisos={avisos} pausas={pausas} />),
        anteriores.length > 0 && <TarjetaMv key="anteriores"><Renglon texto="Anteriores" valor={anteriores.length} abierto={abiertas} alPulsar={() => setVerAnteriores(!abiertas)} /></TarjetaMv>,
        ...anteriores.map((f) => <Tarjeta key={f.id} fila={f} socioId={socioId} avisos={avisos} pausas={pausas} anterior oculta={!abiertas} />),
      ]}
      {/* Salida explícita a lo que no está aquí: recibos, cobros sueltos y el resto de la ficha. */}
      <TarjetaMv><Renglon texto="Cobros y recibos" href={`/clientas/${socioId}?pestana=pagos`} /></TarjetaMv>
      {toast.message && <Toast message={toast.message} variant={toast.variant} action={toast.action} onDismiss={toast.dismiss} />}
    </Pantalla>
  );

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
  const [mas, setMas] = useState(false);
  const movil = usePanelMovil();
  const estado = ESTADO_CONTRATADA[fila.estado];
  const plan = planesTarifa.find((p) => p.id === fila.planId);
  const cuota = fila.tipo === 'MENSUAL';
  const cobro = fila.proximoCobro;
  // Lo de todos los días, a la vista (volver de una pausa o cambiar de plan, y pausar); lo demás, en una hoja por grupos.
  const cambiar = { texto: cuota ? 'Cambiar de tarifa' : 'Asignar otro bono', alPulsar: gestion.abrirAsignar };
  const principal = puede.reanudar ? { texto: 'Reanudar', alPulsar: () => void gestion.reanudar() } : puede.cambiar ? cambiar : null;
  const pausarALaVista = puede.pausar && !puede.pausarApagado;
  const grupos: { titulo: string; acciones: Accion[] }[] = [
    { titulo: 'Plan', acciones: [
      ...(puede.cambiar && puede.reanudar ? [cambiar] : []),
      ...(puede.pausar && !pausarALaVista ? [{ texto: 'Pausar', alPulsar: gestion.abrirPausa, apagado: true, ayuda: puede.pausarAyuda }] : []),
      ...(puede.cambiarFecha ? [{ texto: 'Cambiar fecha de renovación', alPulsar: gestion.abrirFechaRenovacion }] : []),
    ] },
    { titulo: 'Baja', acciones: [
      ...(puede.deshacerBaja ? [{ texto: 'Quitar la baja programada', alPulsar: () => void gestion.quitarBajaProgramada(), apagado: gestion.ocupado }] : []),
      ...(puede.darDeBaja ? [{ texto: 'Dar de baja', alPulsar: gestion.abrirBaja, apagado: gestion.ocupado, peligro: true }] : []),
    ] },
  ].filter((g) => g.acciones.length > 0);

  if (movil && anterior) return (
    <>
      {!oculta && (
        <TarjetaMv data-testid="bono-anterior" etiqueta={fila.plan}>
          <Renglon texto={fila.plan} nota={`${estado.etiqueta}${fila.fin ? ` · ${dia(fila.fin)}` : ''}`} />
          {puede.reactivar && <div className="mv-dentro"><Boton onClick={() => void gestion.reactivar()} disabled={gestion.reactivando}>{gestion.reactivando ? 'Calculando…' : 'Reactivar'}</Boton></div>}
        </TarjetaMv>
      )}
      {gestion.dialogos}
    </>
  );
  if (movil) return (
    <section data-testid="bono" aria-label={fila.plan}>
      <TarjetaMv>
        <div className="mv-plan">
          <span className="mv-linea"><b>{fila.plan}</b><Sello tono={TONO_SELLO[estado.tono]}>{estado.etiqueta}</Sello></span>
          {fila.saldo !== '—' && <strong className="mv-saldo">{fila.saldo}</strong>}
        </div>
        {fila.fin && <Renglon texto={cuota ? 'Cubierta hasta' : 'Caduca'} valor={dia(fila.fin)} fuerte />}
        {cobro.fecha
          ? <Renglon texto="Próximo cobro" valor={[dia(cobro.fecha), cobro.importe !== null && formatEuro(cobro.importe)].filter(Boolean).join(' · ')} fuerte />
          : cobro.texto && <Renglon texto="Cobro" valor={cobro.texto} />}
        {fila.deuda > 0 && <Renglon texto={<b className="mv-mal">Debe {formatEuro(fila.deuda)}</b>} />}
        {plan?.repartoSesiones?.length ? <div className="mv-dentro"><SaldoPorActividad socioId={socioId} suscripcionId={fila.id} /></div> : null}
        <div className="mv-botones mv-dentro">
          {principal && <Boton tono="negro" onClick={principal.alPulsar}>{principal.texto}</Boton>}
          {pausarALaVista && <Boton onClick={gestion.abrirPausa}>Pausar</Boton>}
          {grupos.length > 0 && <Boton onClick={() => setMas(true)} aria-haspopup="dialog">Más opciones</Boton>}
        </div>
      </TarjetaMv>
      <HojaAcciones
        abierta={mas} titulo={fila.plan} alCerrar={() => setMas(false)}
        acciones={grupos.flatMap((g) => g.acciones.map((a, i) => ({ texto: a.texto, nota: a.ayuda, apagada: a.apagado, peligro: a.peligro, alElegir: a.alPulsar, grupo: i === 0 ? g.titulo : undefined })))}
      />
      {gestion.dialogos}
    </section>
  );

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
      {fila.saldo !== '—' && <p className="mt-2 text-[24px] font-semibold leading-tight tabular-nums text-foreground">{fila.saldo}</p>}
      <dl className="mt-3 space-y-1.5 border-t border-border pt-3 text-[13.5px]">
        {fila.fin && <Dato nombre={cuota ? 'Cubierta hasta' : 'Caduca'} valor={dia(fila.fin)} />}
        {cobro.fecha
          ? <Dato nombre="Próximo cobro" valor={[dia(cobro.fecha), cobro.importe !== null && formatEuro(cobro.importe)].filter(Boolean).join(' · ')} />
          : cobro.texto && <Dato nombre="Cobro" valor={cobro.texto} />}
      </dl>
      {fila.deuda > 0 && <p className="mt-3 rounded-xl bg-destructive/10 px-3 py-2 text-[13.5px] font-semibold text-destructive">Debe {formatEuro(fila.deuda)}</p>}
      {plan?.repartoSesiones?.length ? <SaldoPorActividad socioId={socioId} suscripcionId={fila.id} /> : null}

      {principal && <button type="button" onClick={principal.alPulsar} className={cn(botonPrimario, 'mt-4 min-h-11 w-full justify-center')}>{principal.texto}</button>}
      {(pausarALaVista || grupos.length > 0) && (
        <div className="mt-2 flex gap-2">
          {pausarALaVista && <button type="button" onClick={gestion.abrirPausa} className={cn(botonSecundario, 'min-h-11 flex-1 justify-center')}>Pausar</button>}
          {grupos.length > 0 && <button type="button" onClick={() => setMas(true)} aria-haspopup="dialog" className={cn(botonSecundario, 'min-h-11 flex-1 justify-center')}>Más opciones</button>}
        </div>
      )}
      <DashboardSheet
        open={mas}
        onClose={() => setMas(false)}
        label={`Más opciones de ${fila.plan}`}
        backdropClassName="fixed inset-0 z-50 flex items-end justify-center"
        sheetClassName="bg-card w-full max-w-[560px] max-h-[85dvh] overflow-y-auto rounded-t-2xl p-4 shadow-2xl"
        sheetStyle={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 1rem)' }}
      >
        <p className="text-[16px] font-semibold text-foreground">{fila.plan}</p>
        {grupos.map((g) => (
          <div key={g.titulo} className="mt-4">
            <h3 className="text-[12.5px] font-medium text-muted-foreground">{g.titulo}</h3>
            <div className="mt-1.5 space-y-2">
              {g.acciones.map((a) => (
                <div key={a.texto}>
                  <button type="button" onClick={() => { setMas(false); a.alPulsar(); }} disabled={a.apagado}
                    className={cn(botonSecundario, 'min-h-12 w-full justify-center', a.peligro && 'text-destructive')}>
                    {a.texto}
                  </button>
                  {a.ayuda && <p className="mt-1 text-[12.5px] text-muted-foreground text-pretty">{a.ayuda}</p>}
                </div>
              ))}
            </div>
          </div>
        ))}
        <button type="button" onClick={() => setMas(false)} className="mt-4 flex min-h-12 w-full items-center justify-center text-[14px] font-semibold text-muted-foreground">Cerrar</button>
      </DashboardSheet>
      {gestion.dialogos}
    </section>
  );
}

interface Accion { texto: string; alPulsar: () => void; apagado?: boolean; ayuda?: string; peligro?: boolean }

function Dato({ nombre, valor }: { nombre: string; valor: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{nombre}</dt>
      <dd className="min-w-0 text-right font-medium tabular-nums text-foreground">{valor}</dd>
    </div>
  );
}

/** Lo que es de la persona y no de un plan: su pausa y, si no tiene nada en vigor, asignarle uno. Siempre montado. */
function Persona({ socioId, avisos, pausas, sinPlan }: { socioId: string; avisos: AvisosMembresia; pausas: ReturnType<typeof usePausas>; sinPlan: boolean }) {
  const movil = usePanelMovil();
  const { refrescarTrasPausa } = useStudio();
  const rol = useRol();
  const gestion = useGestionMembresia({ socioId, suscripcion: undefined, avisos, pausasCompartidas: pausas });
  return (
    <>
      {/* Cambiar, terminar o anular una pausa abierta va con el permiso de cobros, como en la ficha del panel. */}
      <EstadoPausa socioId={socioId} pausas={pausas} puedeEditar={puedeMoverDinero(rol)} onEditar={gestion.abrirPausa} onCambio={() => refrescarTrasPausa(socioId)} onAviso={avisos.ok} />
      {sinPlan && movil && <Vacio titulo="Sin bono ni cuota en vigor." accion={gestion.puede.asignar && <Boton tono="negro" onClick={gestion.abrirAsignar}>Asignar un plan</Boton>} />}
      {sinPlan && !movil && (
        <div className={cn(tarjetaPn, 'p-4 text-center')}>
          <p className="text-[14px] text-muted-foreground">Sin bono ni cuota en vigor.</p>
          {gestion.puede.asignar && <button type="button" onClick={gestion.abrirAsignar} className={cn(botonPrimario, 'mt-3 min-h-11 w-full justify-center')}>Asignar un plan</button>}
        </div>
      )}
      {gestion.dialogos}
    </>
  );
}
