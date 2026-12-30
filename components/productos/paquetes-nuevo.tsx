// ─────────────────────────────────────────────────────────────────────────────
// El catálogo de Membresías como la lista de productos del admin (Polaris): tira de
// cifras, tarjeta con barra de filtro y tabla (o rejilla), y los vacíos.
//
// Solo pinta. Lo que se guarda, quién puede tocarlo (`puedeMoverDinero`) y los
// avisos siguen en la página (`app/(dashboard)/productos/page.tsx`); las cifras
// salen de `lib/planes/cifras-paquetes.ts`, puro y probado.
// ─────────────────────────────────────────────────────────────────────────────

import { useMemo, useState, type ElementType } from 'react';
import {
  LayoutGrid, List, Package, Pencil, Plus, Repeat, ShoppingBag, Tag, Trash2, Users, Zap,
} from 'lucide-react';
import { MenuAcciones } from '@/components/ui/menu-acciones';
import type { PlanTarifa, Suscripcion, TipoPlan } from '@/lib/types';
import { cn, formatFechaLarga, hoyEnEstudio } from '@/lib/utils';
import { nombrePeriodo } from '@/lib/bono-logic';
import { NOMBRE_TIPO_PLAN } from '@/lib/planes/formulario';
import { cifrasPaquetes, datosDeTarjeta, precioCorto } from '@/lib/planes/cifras-paquetes';
import { conVentaCerrada, estadoDeVenta, ventaCerrada, type EstadoDeVenta } from '@/lib/planes/venta-cerrada';
import { esCuotaMixta } from '@/lib/membresias/contratadas';
import { CifraPrivada } from '@/components/ui/cifra-privada';
import { formatoEuros } from '@/components/dashboard/ingresos-nuevo';
import { Insignia, TiraMetricas, Vacio, botonPrimario, botonSecundario, tarjetaPn, type TonoInsignia } from '@/components/membresias/polaris';
import { useStudio } from '@/lib/studio-context';

export const ICONO_TIPO: Record<TipoPlan, ElementType> = { MENSUAL: Repeat, BONO: Zap, PUNTUAL: Tag };
const TIPOS: TipoPlan[] = ['MENSUAL', 'BONO', 'PUNTUAL'];
export type FiltroTipo = TipoPlan | 'TODOS';

/** La miniatura de una fila: el icono del tipo, sin color propio. */
export function Miniatura({ Icono }: { Icono: ElementType }) {
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[var(--pn-radio-interior,0.5rem)] border border-border bg-muted text-muted-foreground">
      <Icono size={16} />
    </span>
  );
}

// ─── Cifras ───────────────────────────────────────────────────────────────────

export function CifrasPaquetes({ planes, suscripciones, verFinanzas, onTipo }: {
  planes: readonly PlanTarifa[];
  suscripciones: readonly Suscripcion[];
  /** El ingreso recurrente es una cifra de dinero: solo quien ve las finanzas. */
  verFinanzas: boolean;
  onTipo: (t: TipoPlan) => void;
}) {
  // El día del estudio, leído una vez al entrar (no en cada render).
  const [hoy] = useState(() => hoyEnEstudio());
  const abierta = useStudio().studio?.bonosCombinadosVentaAbierta;
  const c = useMemo(() => cifrasPaquetes({ planes: conVentaCerrada(planes, abierta), suscripciones, hoy }), [planes, abierta, suscripciones, hoy]);
  const pendientes = c.sinVender + c.borradores;
  const algunaCerrada = planes.some(p => estadoDeVenta(p, abierta) === 'VENTA_CERRADA');
  const dif = c.bonosMes - c.bonosMesAnteriorAlDia;
  const mesPasado = c.mesAnterior.slice(0, 3);

  return (
    <div data-cifras-movil className={cn(tarjetaPn, 'p-2')}>
      <TiraMetricas metricas={[
        {
          etiqueta: 'Cuotas activas', valor: c.cuotasActivas, onClick: () => onTipo('MENSUAL'),
          pie: c.cuotasActivas > 0 ? `${c.clientasConCuota} ${c.clientasConCuota === 1 ? 'cliente' : 'clientes'} con la cuota en vigor` : 'Nadie tiene cuota todavía',
        },
        {
          etiqueta: 'Bonos vendidos', valor: c.bonosMes, onClick: () => onTipo('BONO'),
          pie: c.bonosMes === 0 && c.bonosMesAnteriorAlDia === 0
            ? 'Ninguno este mes todavía'
            : `este mes · ${dif === 0 ? 'igual' : `${dif > 0 ? '+' : ''}${dif}`} que en ${mesPasado}. a estas alturas`,
        },
        verFinanzas
          ? {
              etiqueta: 'Ingreso recurrente', valor: <CifraPrivada inline>{formatoEuros(c.recurrenteAlMes)}</CifraPrivada>, onClick: () => onTipo('MENSUAL'),
              pie: c.cuotasActivas > 0 ? 'al mes, lo que suman tus cuotas en vigor' : 'Sin cuotas en vigor',
            }
          : { etiqueta: 'Clientes con plan', valor: c.clientasConPlan, pie: 'con cuota, bono o clase suelta en vigor' },
        {
          etiqueta: 'A la venta', valor: c.total > c.aLaVenta ? `${c.aLaVenta} de ${c.total}` : c.aLaVenta,
          pie: c.total === 0
            ? 'Aún no vendes nada'
            : algunaCerrada ? `${pendientes} que ahora no se ${pendientes === 1 ? 'vende' : 'venden'}`
            : pendientes > 0 ? `${pendientes} sin poner a la venta` : c.total === 1 ? 'tu tarifa está a la venta' : 'todas tus tarifas',
        },
      ]} />
    </div>
  );
}

// ─── Filtro por tipo ──────────────────────────────────────────────────────────

const pestanaCls = (activo: boolean) => cn(
  'zona-tactil inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-[var(--pn-radio-interior,0.5rem)] px-2.5 text-[13px] font-medium transition-colors md:min-h-7 tactil:min-h-11 tactil:md:min-h-11',
  activo ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground',
);

export function SelectorTipo({ valor, onCambio, cuantas, etiquetas }: {
  valor: FiltroTipo;
  onCambio: (t: FiltroTipo) => void;
  cuantas: Record<TipoPlan, number>;
  etiquetas: Record<TipoPlan, string>;
}) {
  return (
    <div data-tour="paquetes-tipos" role="group" aria-label="Tipo de tarifa" className="flex max-w-full items-center gap-1 overflow-x-auto">
      {(['TODOS', ...TIPOS] as const).map(t => (
        <button key={t} type="button" onClick={() => onCambio(t)} aria-pressed={valor === t} className={pestanaCls(valor === t)}>
          {t === 'TODOS' ? 'Todos' : etiquetas[t]}
          {t !== 'TODOS' && <span className="tabular-nums text-muted-foreground">{cuantas[t]}</span>}
        </button>
      ))}
    </div>
  );
}

// ─── Tarjeta de una tarifa ────────────────────────────────────────────────────

export function TarjetaPlanNueva({ plan, clientas, cobertura, mueveDinero, onEditar, onBorrar, onPonerALaVenta, onVerContratadas }: {
  plan: PlanTarifa;
  /** Personas distintas con ella en vigor (`clientasPorPlan`). */
  clientas: number;
  /** «Sirve para todas las clases» / «Solo para Reformer · Mat». */
  cobertura: string;
  mueveDinero: boolean;
  onEditar: () => void;
  onBorrar: () => void;
  onPonerALaVenta: () => void;
  /** Abre «Contratadas» filtrada por esta tarifa. Sin él, la cifra no es enlace. */
  onVerContratadas?: () => void;
}) {
  const cerrada = ventaCerrada(plan, useStudio().studio?.bonosCombinadosVentaAbierta);
  const d = datosDeTarjeta(plan);
  const la = <><b className="font-semibold tabular-nums">{clientas}</b> {clientas === 1 ? 'cliente la tiene' : 'clientes la tienen'} ahora</>;
  return (
    <article className={cn(tarjetaPn, 'flex flex-col gap-3 p-4')}>
      <div className="flex items-start gap-3">
        <Miniatura Icono={ICONO_TIPO[plan.tipo]} />
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-[14px] font-semibold leading-tight text-foreground">{plan.nombre}</h3>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{nombreDeTipo(plan)}</p>
        </div>
        {/* Las tarifas son dinero: la RLS de `planes_tarifa` exige `puede_mover_dinero()`.
            Quien no puede, las ve pero no las toca. */}
        {mueveDinero && (
          <div className="flex shrink-0 gap-1">
            <button type="button" onClick={onEditar} aria-label="Editar plan" className="zona-tactil flex size-8 items-center justify-center rounded-[var(--pn-radio-interior,0.5rem)] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
              <Pencil size={14} />
            </button>
            <button type="button" onClick={onBorrar} aria-label="Eliminar plan" className="zona-tactil flex size-8 items-center justify-center rounded-[var(--pn-radio-interior,0.5rem)] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive">
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>

      <p className="text-[20px] font-semibold tabular-nums text-foreground">
        {precioCorto(plan.precio)}
        {plan.tipo === 'MENSUAL' && <span className="ml-1 text-[13px] font-normal text-muted-foreground">/ {nombrePeriodo(plan)}</span>}
        {d.porSesion !== null && <span className="ml-2 text-[12px] font-normal text-muted-foreground">{precioCorto(d.porSesion)} la sesión</span>}
      </p>

      <div className="space-y-0.5 text-[13px] text-foreground">
        <p>{d.sesiones} · {d.caducidad}</p>
        <p>
          {onVerContratadas && clientas > 0
            ? <button type="button" data-testid="ver-contratadas" onClick={onVerContratadas} className="text-left underline decoration-border underline-offset-2 hover:decoration-current">{la}</button>
            : <span>{la}</span>}
        </p>
      </div>

      <div className="space-y-0.5 text-[12px] text-muted-foreground">
        <p data-testid="cobertura-plan">{cobertura}</p>
        {plan.esPrueba && <p className="font-medium text-foreground">Solo primera visita, en el widget «Clase de prueba»</p>}
        {/* Una matrícula que solo se ve abriendo la tarifa es una matrícula que se olvida de cobrar. */}
        {(plan.matricula ?? 0) > 0 && <p>+ {precioCorto(plan.matricula ?? 0)} de matrícula la primera vez</p>}
        {plan.ofertaHasta && <p className="font-medium text-foreground">Oferta hasta {formatFechaLarga(plan.ofertaHasta)}</p>}
      </div>

      {plan.descripcion && <p className="border-t border-border pt-3 text-[12px] text-muted-foreground">{plan.descripcion}</p>}

      <div className="mt-auto">
        {plan.activo && !cerrada ? <Insignia tono="exito">A la venta</Insignia> : (
          // Un borrador y una tarifa retirada no salen en la Caja ni en la web: se dice en claro.
          <div data-testid="plan-sin-vender" className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--pn-radio-control,0.75rem)] bg-muted px-3 py-2">
            <span className="text-[12px] font-medium text-foreground">
              {cerrada ? VENTA_CERRADA : plan.precio > 0 ? 'No está a la venta: no sale en la Caja ni en la web' : 'Borrador: ponle precio y ponla a la venta'}
            </span>
            {mueveDinero && plan.precio > 0 && !cerrada && (
              <button type="button" onClick={onPonerALaVenta} className={botonSecundario}>Ponerla a la venta</button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

// ─── Lista, como «Cuotas» de Bonsai (b-50) ───────────────────────────────────
//
// Una fila por tarifa: qué es, sesiones y caducidad, para qué sirve, precio,
// cuántas la tienen y si está a la venta, con sus acciones en un ⋮. Mejor que
// la de Bonsai: cuenta las clientas que la tienen y dice para qué clases sirve.
// Se elige entre lista y tarjetas; la lista es la de serie.

export type VistaPaquetes = 'lista' | 'tarjetas';
const CLAVE_VISTA = 'tentare-paquetes-vista';

/** La vista elegida, recordada en este navegador (sin almacenamiento, la lista). */
export function useVistaPaquetes(): [VistaPaquetes, (v: VistaPaquetes) => void] {
  const [vista, setVista] = useState<VistaPaquetes>(() => {
    try { return localStorage.getItem(CLAVE_VISTA) === 'tarjetas' ? 'tarjetas' : 'lista'; } catch { return 'lista'; }
  });
  return [vista, (v: VistaPaquetes) => {
    setVista(v);
    try { localStorage.setItem(CLAVE_VISTA, v); } catch { /* solo en esta pestaña */ }
  }];
}

export function SelectorVista({ valor, onCambio }: { valor: VistaPaquetes; onCambio: (v: VistaPaquetes) => void }) {
  return (
    <span role="group" aria-label="Cómo verlas" className="inline-flex shrink-0 gap-1">
      {([['lista', 'Lista', List], ['tarjetas', 'Tarjetas', LayoutGrid]] as const).map(([v, texto, Icono]) => (
        <button key={v} type="button" aria-pressed={valor === v} aria-label={texto} title={texto} onClick={() => onCambio(v)} className={cn(pestanaCls(valor === v), 'min-w-9 justify-center md:min-w-7 tactil:min-w-11 tactil:md:min-w-11')}>
          <Icono size={14} aria-hidden />
        </button>
      ))}
    </span>
  );
}

interface FilaPlan {
  plan: PlanTarifa;
  clientas: number;
  cobertura: string;
}

function nombreDeTipo(plan: PlanTarifa) {
  return `${NOMBRE_TIPO_PLAN[plan.tipo]}${esCuotaMixta(plan) ? ' · mixta' : ''}${plan.esPrueba ? ' · clase de prueba' : ''}`;
}

/** Con la venta de bonos combinados cerrada, «Ponerla a la venta» no la vende: ni se dice que sí ni se ofrece. */
const VENTA_CERRADA = 'La venta de bonos combinados está cerrada: no sale en la Caja ni en la web. Quien ya lo tiene lo conserva.';
const ESTADO: Record<EstadoDeVenta, [TonoInsignia, string]> = {
  A_LA_VENTA: ['exito', 'A la venta'], VENTA_CERRADA: ['neutro', 'Venta cerrada'], RETIRADA: ['neutro', 'No a la venta'], BORRADOR: ['info', 'Borrador'],
};

function EstadoVenta({ plan }: { plan: PlanTarifa }) {
  const estado = estadoDeVenta(plan, useStudio().studio?.bonosCombinadosVentaAbierta);
  const [tono, texto] = ESTADO[estado];
  return estado === 'A_LA_VENTA'
    ? <Insignia tono={tono}>{texto}</Insignia>
    : <Insignia tono={tono} title={estado === 'VENTA_CERRADA' ? VENTA_CERRADA : undefined} data-testid="plan-sin-vender">{texto}</Insignia>;
}

function AccionesPlan({ plan, onEditar, onBorrar, onPonerALaVenta, onVerContratadas }: { plan: PlanTarifa; onEditar: () => void; onBorrar: () => void; onPonerALaVenta: () => void; onVerContratadas?: () => void }) {
  const cerrada = ventaCerrada(plan, useStudio().studio?.bonosCombinadosVentaAbierta);
  return (
    <MenuAcciones
      etiqueta={`Acciones de ${plan.nombre}`}
      titulo={plan.nombre}
      acciones={[
        { texto: 'Editar', icono: Pencil, onClick: onEditar },
        ...(onVerContratadas ? [{ texto: 'Ver quién la tiene', icono: Users, onClick: onVerContratadas }] : []),
        ...(!plan.activo && plan.precio > 0 && !cerrada ? [{ texto: 'Ponerla a la venta', icono: ShoppingBag, nota: 'Sale en la Caja y en la web', onClick: onPonerALaVenta }] : []),
        { texto: 'Eliminar', icono: Trash2, onClick: onBorrar, peligro: true, separar: true },
      ]}
    />
  );
}

export function ListaPlanesNueva({ filas, mueveDinero, onEditar, onBorrar, onPonerALaVenta, onVerContratadas }: {
  filas: FilaPlan[];
  mueveDinero: boolean;
  onEditar: (p: PlanTarifa) => void;
  onBorrar: (p: PlanTarifa) => void;
  onPonerALaVenta: (p: PlanTarifa) => void;
  /** Abre «Contratadas» filtrada por la tarifa. */
  onVerContratadas?: (p: PlanTarifa) => void;
}) {
  return (
    <div>
      {/* Escritorio: una tabla de verdad. En la tableta de pie el menú lateral no le deja sitio: ahí va la lista. */}
      <table className="hidden w-full text-left lg:table">
        <thead>
          <tr className="border-b border-border bg-muted text-[12px] text-muted-foreground">
            <th scope="col" className="px-4 py-2 font-medium">Nombre</th>
            <th scope="col" className="px-3 py-2 font-medium">Estado</th>
            <th scope="col" className="px-3 py-2 font-medium">Sesiones</th>
            <th scope="col" className="px-3 py-2 font-medium">Sirve para</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Precio</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">La tienen</th>
            {mueveDinero && <th scope="col" className="w-12 px-3 py-2"><span className="sr-only">Acciones</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {filas.map(({ plan, clientas, cobertura }) => {
            const d = datosDeTarjeta(plan);
            return (
              <tr key={plan.id} data-testid="fila-plan" className="align-middle transition-colors hover:bg-muted/40">
                <td className="px-4 py-2.5">
                  <button type="button" onClick={() => mueveDinero && onEditar(plan)} disabled={!mueveDinero} className="zona-tactil flex min-w-0 items-center gap-3 text-left disabled:cursor-default">
                    <Miniatura Icono={ICONO_TIPO[plan.tipo]} />
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-foreground">{plan.nombre}</span>
                      <span className="block text-[12px] text-muted-foreground">{nombreDeTipo(plan)}</span>
                    </span>
                  </button>
                </td>
                <td className="px-3 py-2.5"><EstadoVenta plan={plan} /></td>
                <td className="px-3 py-2.5 text-[13px] text-foreground">
                  <span className="block">{d.sesiones}</span>
                  <span className="block text-[12px] text-muted-foreground">{d.caducidad}</span>
                </td>
                <td className="max-w-[220px] px-3 py-2.5 text-[12.5px] text-muted-foreground"><span data-testid="cobertura-plan">{cobertura}</span></td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right">
                  <span className="text-[13px] font-medium tabular-nums text-foreground">{precioCorto(plan.precio)}</span>
                  {plan.tipo === 'MENSUAL' && <span className="text-[12px] text-muted-foreground"> / {nombrePeriodo(plan)}</span>}
                  {d.porSesion !== null && <span className="block text-[11.5px] text-muted-foreground tabular-nums">{precioCorto(d.porSesion)} la sesión</span>}
                </td>
                <td className="px-3 py-2.5 text-right text-[14px] font-semibold tabular-nums text-foreground">
                  {onVerContratadas && clientas > 0 ? (
                    <button type="button" data-testid="ver-contratadas" onClick={() => onVerContratadas(plan)} aria-label={`Ver quién tiene ${plan.nombre}`} className="underline decoration-border underline-offset-2 hover:decoration-current">{clientas}</button>
                  ) : clientas}
                </td>
                {mueveDinero && (
                  <td className="px-3 py-2.5 text-right">
                    <AccionesPlan plan={plan} onEditar={() => onEditar(plan)} onBorrar={() => onBorrar(plan)} onPonerALaVenta={() => onPonerALaVenta(plan)} onVerContratadas={onVerContratadas && (() => onVerContratadas(plan))} />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Móvil y tableta de pie: una fila por tarifa, lo esencial a la vista. */}
      <ul className="divide-y divide-border lg:hidden">
        {filas.map(({ plan, clientas, cobertura }) => {
          const d = datosDeTarjeta(plan);
          return (
            <li key={plan.id} data-testid="fila-plan-movil" className="flex items-center gap-3 px-4 py-2.5">
              <Miniatura Icono={ICONO_TIPO[plan.tipo]} />
              <button type="button" onClick={() => mueveDinero && onEditar(plan)} disabled={!mueveDinero} className="min-w-0 flex-1 text-left disabled:cursor-default">
                <span className="block truncate text-[13px] font-semibold text-foreground">{plan.nombre}</span>
                <span className="block text-[12px] text-muted-foreground">{d.sesiones} · {clientas} {clientas === 1 ? 'la tiene' : 'la tienen'}</span>
                <span className="hidden text-[12px] text-muted-foreground md:block">{[d.caducidad, cobertura].filter(Boolean).join(' · ')}</span>
                <span className="mt-1 block"><EstadoVenta plan={plan} /></span>
              </button>
              <span className="text-right">
                <span className="block text-[13px] font-medium tabular-nums text-foreground">{precioCorto(plan.precio)}</span>
                {plan.tipo === 'MENSUAL' && <span className="block text-[11.5px] text-muted-foreground">/ {nombrePeriodo(plan)}</span>}
              </span>
              {mueveDinero && <AccionesPlan plan={plan} onEditar={() => onEditar(plan)} onBorrar={() => onBorrar(plan)} onPonerALaVenta={() => onPonerALaVenta(plan)} onVerContratadas={onVerContratadas && (() => onVerContratadas(plan))} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** La tarjeta de añadir, al final de la rejilla. */
export function TarjetaAnadir({ texto, onClick }: { texto: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-[var(--pn-radio-tarjeta,1rem)] border border-dashed border-border bg-card p-4 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
      <Plus size={18} aria-hidden />
      <span className="text-[13px] font-medium">{texto}</span>
    </button>
  );
}

// ─── Vacíos ───────────────────────────────────────────────────────────────────

const SIN_PERMISO = 'Crearlas es cosa del propietario o de recepción.';

const VACIO_TIPO: Record<TipoPlan, { titulo: string; texto: string; accion: string }> = {
  MENSUAL: {
    titulo: 'Asegura tus ingresos de cada mes',
    texto: 'Una cuota se renueva sola cada mes, trimestre, semestre o año hasta que el cliente se da de baja.',
    accion: 'Crear una cuota',
  },
  BONO: {
    titulo: 'Vende clases por adelantado',
    texto: 'Un bono es un puñado de sesiones que se gastan al reservar. Tú decides cuándo caduca y para qué clases vale.',
    accion: 'Crear un bono',
  },
  PUNTUAL: {
    titulo: 'Que puedan venir un día suelto',
    texto: 'Una clase suelta es un pago único para una sola clase, sin renovación.',
    accion: 'Crear una clase suelta',
  },
};

/**
 * El vacío de Membresías: sin ninguna tarifa (`tipo` sin dar), o sin ninguna de un
 * tipo. Quien no puede crear tarifas lo lee igual, sin el botón.
 */
export function VacioPaquetes({ tipo, puedeCrear, onCrear }: { tipo?: TipoPlan; puedeCrear: boolean; onCrear: () => void }) {
  const v = tipo ? VACIO_TIPO[tipo] : {
    titulo: 'Pon a la venta tu primera cuota o bono',
    texto: 'Es lo que tus clientes compran para venir a clase: una cuota mensual, un bono de 10 clases o una clase suelta. En cuanto lo pongas a la venta, sale en tu página y en la Caja.',
    accion: 'Crear mi primera tarifa',
  };
  return (
    <Vacio Icono={tipo ? ICONO_TIPO[tipo] : Package} titulo={v.titulo} texto={puedeCrear ? v.texto : `${v.texto} ${SIN_PERMISO}`}>
      {puedeCrear && <button type="button" onClick={onCrear} className={botonPrimario}><Plus size={14} aria-hidden />{v.accion}</button>}
    </Vacio>
  );
}
