'use client';

// Rendimiento · Oportunidades: la antigua pantalla del Centro de Control, con todo a la vista
// (sin «Ver todo el detalle») y dos listas nuevas: clases por llenar y clientes en riesgo.
//
// Las recomendaciones son UNA lista: prioridades → nuevas → en seguimiento, sin reordenar por
// score. Cada situación cae en un solo tramo y la del mensaje del día no se repite.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/decision/empty-state';
import { FilaSituacion } from '@/components/decision/fila-situacion';
import { WhileYouSlept } from '@/components/decision/while-you-slept';
import { FilaEspecialista } from '@/components/decision/fila-especialista';
import { ActivityList } from '@/components/decision/activity-list';
import { BandejaHoy } from '@/components/decision/bandeja-hoy';
import { RiesgoPlanton } from '@/components/decision/riesgo-planton';
import { EspecialistaCartera } from '@/components/decision/especialista-cartera';
import type { RecomendacionAPI } from '@/components/decision/use-decisiones';
import type { ClasePorLlenar, OportunidadesResumen } from '@/lib/crecimiento/resumen-servidor';
import { mensajeParaSocia } from '@/lib/decision/mensajes-socia';
import { useStudio } from '@/lib/studio-context';
import type { ListaRiesgo } from '@/lib/crecimiento/clientas-riesgo-servidor';
import type { useToast } from '@/components/ui/toast';
import { cn, formatEuroCorto } from '@/lib/utils';
import { diasAbierta, type Situaciones } from './usar-situaciones';
import { TablaClases } from './clases-por-llenar';
import { TablaRiesgo } from './clientas-riesgo';
import { NOMBRE_MODO } from './autopilot';
import { BOTON_TEXTO, FiltroLista, Insignia, NoSePudo, SIN_CLASES_POR_LLENAR, SUB_CLASES_POR_LLENAR, Tarjeta, type Lectura } from './piezas';
import type { IrA } from './pantalla';

/** Cada situación de la lista, localizable por su id para llegar a ella desde un enlace. */
function AnclaSituacion({ id, resaltada, children }: { id: string; resaltada: boolean; children: ReactNode }) {
  return (
    <div
      data-recomendacion={id}
      tabIndex={-1}
      data-resaltada={resaltada || undefined}
      className={cn('scroll-mt-24 outline-none transition-shadow', resaltada && 'ring-2 ring-inset ring-primary')}
    >
      {children}
    </div>
  );
}

type Filtro = 'todas' | 'accion' | 'seguimiento';

/** A qué situación llegar: la de un enlace (`?rec=`) o la que se pulsa en esta misma sección. */
export interface Pedida { rec: string | null; vez: number }

function Recomendaciones({ s, pedida, onPedidaVista, toast }: { s: Situaciones; pedida: Pedida | null; onPedidaVista: () => void; toast: ReturnType<typeof useToast> }) {
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [resaltada, setResaltada] = useState<string | null>(null);
  // La que se ha venido a buscar se queda entera (mensaje y botones) aunque estuviera «en seguimiento».
  const [traida, setTraida] = useState<string | null>(null);
  const { studio } = useStudio();
  const { data, accionables, seguimiento, idVeredicto } = s;
  const hayDatos = !!data;

  // Baja hasta lo pedido una sola vez. Con un filtro puesto podría no estar pintado: se quita.
  useEffect(() => {
    if (!pedida || !hayDatos) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Responde a un enlace externo: lo pedido tiene que estar pintado antes de bajar hasta ello.
    setFiltro('todas');
    if (pedida.rec) setTraida(pedida.rec);
    const t = setTimeout(() => {
      onPedidaVista();
      if (!pedida.rec) {
        const lista = document.getElementById('recomendaciones');
        lista?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        lista?.focus({ preventScroll: true });
        return;
      }
      // La del mensaje del día no se repite en la lista: está arriba del todo (salvo aplazada).
      if (pedida.rec === idVeredicto) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const fila = document.querySelector<HTMLElement>(`[data-recomendacion="${CSS.escape(pedida.rec)}"]`);
      if (!fila) {
        toast.show('Esa situación ya no está pendiente: se resolvió o se retiró.');
        return;
      }
      fila.scrollIntoView({ behavior: 'smooth', block: 'center' });
      fila.focus({ preventScroll: true });
      setResaltada(pedida.rec);
    }, 50);
    return () => clearTimeout(t);
  }, [pedida, hayDatos, idVeredicto, onPedidaVista, toast]);

  useEffect(() => {
    if (!resaltada) return;
    const t = setTimeout(() => setResaltada(null), 2500);
    return () => clearTimeout(t);
  }, [resaltada]);

  if (!data) return null;
  const total = accionables.length + seguimiento.length;
  const fila = (r: RecomendacionAPI) => (
    <AnclaSituacion key={r.id} id={r.id} resaltada={resaltada === r.id}>
      <FilaSituacion variante="completo" recomendacion={r} saldraSola={s.saldranSolas.has(r.id)} mensaje={r.sinPermisoOfertas ? null : mensajeParaSocia(r.tipo, r.datosUsados, studio?.nombre ?? '')} {...s.accionesDe(r)} />
    </AnclaSituacion>
  );
  return (
    <section id="recomendaciones" tabIndex={-1} aria-labelledby="recomendaciones-titulo" className="scroll-mt-24 outline-none">
      <Tarjeta
        sinRelleno
        titulo="Recomendaciones de hoy"
        id="recomendaciones-titulo"
        sub={s.minutos > 0 && (
          <>Tiempo estimado · <strong className="font-semibold text-foreground">{s.minutos} min</strong>
            {s.impactoEurMes > 0 && <> · Impacto potencial estimado · <strong className="font-semibold text-foreground">+{formatEuroCorto(s.impactoEurMes)}/mes</strong></>}
          </>
        )}
      >
        {!data.resumen ? <EmptyState /> : total === 0 ? (
          <p className="px-4 pb-5 text-[13px] text-muted-foreground sm:px-5">{idVeredicto ? 'Solo queda lo de arriba.' : 'Nada pendiente. Mañana se vuelve a mirar.'}</p>
        ) : (
          <>
            <FiltroLista
              etiqueta="Qué recomendaciones ver"
              valor={filtro}
              onCambio={setFiltro}
              opciones={[
                { id: 'todas', label: 'Todas', n: total },
                { id: 'accion', label: 'Esperan tu decisión', n: accionables.length },
                { id: 'seguimiento', label: 'En seguimiento', n: seguimiento.length },
              ]}
            />
            <div className="divide-y divide-border">
              {filtro !== 'seguimiento' && accionables.map(fila)}
              {filtro !== 'accion' && seguimiento.map(r => r.id === traida ? fila(r) : (
                <AnclaSituacion key={r.id} id={r.id} resaltada={resaltada === r.id}>
                  <FilaSituacion variante="seguimiento" recomendacion={r} diasAbierta={diasAbierta(r.creadoEn, s.fechaHoy)} />
                </AnclaSituacion>
              ))}
              {(filtro === 'accion' ? accionables : filtro === 'seguimiento' ? seguimiento : [null]).length === 0 && (
                <p className="px-4 py-5 text-[13px] text-muted-foreground sm:px-5">Nada en esta lista.</p>
              )}
            </div>
          </>
        )}
      </Tarjeta>
    </section>
  );
}

function ClasesPorLlenar({ lectura, onInvitar }: { lectura: Lectura<OportunidadesResumen['clasesPorLlenar']>; onInvitar: (c: ClasePorLlenar) => void }) {
  const { datos, error, recargar } = lectura;
  return (
    <Tarjeta sinRelleno titulo="Clases por llenar" id="clases-titulo" sub={`${SUB_CLASES_POR_LLENAR} Tú eliges a quién invitar y das el visto bueno.`}>
      {error ? <NoSePudo texto={error} onReintentar={recargar} />
        : !datos ? <div role="status" aria-label="Cargando clases" className="mx-5 mb-5 h-24 animate-pulse rounded-lg bg-muted" />
          : datos.total === 0 ? <p className="px-4 pb-5 text-[13px] text-muted-foreground sm:px-5">{SIN_CLASES_POR_LLENAR}</p>
            : (
              <>
                <TablaClases clases={datos.clases} onInvitar={onInvitar} />
                {datos.total > datos.clases.length && <p className="border-t border-border px-5 py-3 text-[12.5px] text-muted-foreground">Las {datos.clases.length} primeras de {datos.total}.</p>}
              </>
            )}
    </Tarjeta>
  );
}

function ClientesEnRiesgo({ s, lectura, onVerPropuesta, onIr }: { s: Situaciones; lectura: Lectura<ListaRiesgo>; onVerPropuesta: (id: string) => void; onIr: IrA }) {
  const [filtro, setFiltro] = useState<'todos' | 'ALTO' | 'MEDIO'>('todos');
  const [todas, setTodas] = useState(false);
  const { datos, error, recargar } = lectura;
  const config = s.autonomia.config;
  const modo = config && (config.activa ? NOMBRE_MODO[config.modos.RIESGO] : 'En pausa');
  const lista = datos?.clientas.filter(c => filtro === 'todos' || c.riesgo.nivel === filtro) ?? [];
  const visibles = todas ? lista : lista.slice(0, 8);
  const cuantas = (n: 'ALTO' | 'MEDIO') => datos?.clientas.filter(c => c.riesgo.nivel === n).length ?? 0;
  return (
    <Tarjeta
      sinRelleno
      titulo={<span className="inline-flex items-center gap-2">Clientes en riesgo{datos && datos.clientas.length > 0 && <Insignia tono="peligro">{datos.clientas.length}</Insignia>}</span>}
      id="riesgo-titulo"
      sub="Alto: tres semanas sin venir, o renueva en una semana y viene menos de la mitad. Medio: viene menos de la mitad que antes."
      derecha={modo && <button type="button" className={BOTON_TEXTO} onClick={() => onIr('autopilot')}>Escribirles solo: {modo}</button>}
    >
      {error ? <NoSePudo texto={error} onReintentar={recargar} />
        : !datos ? <div role="status" aria-label="Cargando clientes" className="mx-5 mb-5 h-24 animate-pulse rounded-lg bg-muted" />
          : !datos.hayRegistro ? <p className="px-4 pb-5 text-[13px] text-muted-foreground sm:px-5">Para saber quién ha dejado de venir hay que pasar lista. En cuanto registres la asistencia, saldrán aquí.</p>
            : datos.clientas.length === 0 ? <p className="px-4 pb-5 text-[13px] text-muted-foreground sm:px-5">Nadie ha dejado de venir. Buen trabajo.</p>
              : (
                <>
                  <FiltroLista etiqueta="Qué riesgo ver" valor={filtro} onCambio={setFiltro} opciones={[
                    { id: 'todos', label: 'Todos', n: datos.clientas.length }, { id: 'ALTO', label: 'Alto', n: cuantas('ALTO') }, { id: 'MEDIO', label: 'Medio', n: cuantas('MEDIO') },
                  ]} />
                  {lista.length === 0 ? <p className="px-5 py-5 text-[13px] text-muted-foreground">Nadie en este nivel.</p> : <TablaRiesgo clientas={visibles} onVerPropuesta={onVerPropuesta} />}
                  {lista.length > visibles.length && (
                    <div className="border-t border-border px-5 py-3"><button type="button" className={BOTON_TEXTO} onClick={() => setTodas(true)}>Ver {lista.length - visibles.length} más</button></div>
                  )}
                </>
              )}
      {datos && datos.sinAnalizar > 0 && (
        <p className="border-t border-border px-4 py-3 text-[12.5px] text-muted-foreground sm:px-5">
          {datos.sinAnalizar === 1 ? 'Una persona ha pedido que no se analice su actividad: no se ha mirado.' : `${datos.sinAnalizar} personas han pedido que no se analice su actividad: no se han mirado.`}
        </p>
      )}
    </Tarjeta>
  );
}

export function Oportunidades({ s, hoy, clases, riesgo, pedida, onPedidaVista, onPedir, onInvitar, onIr, toast }: {
  s: Situaciones; hoy: ReactNode; clases: Lectura<OportunidadesResumen['clasesPorLlenar']>; riesgo: Lectura<ListaRiesgo>;
  pedida: Pedida | null; onPedidaVista: () => void; onPedir: (rec: string | null) => void;
  onInvitar: (c: ClasePorLlenar) => void; onIr: IrA; toast: ReturnType<typeof useToast>;
}) {
  const { data } = s;
  const vista = useRef(onPedidaVista);
  useEffect(() => { vista.current = onPedidaVista; });
  const pedidaVista = useCallback(() => vista.current(), []);
  if (!data) return null;
  const especialistas = data.resumen ? data.porEspecialista : [];
  return (
    <div data-tour="centro-de-control-vista" className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-6">
        {hoy}
        <BandejaHoy />
        <Recomendaciones s={s} pedida={pedida} onPedidaVista={pedidaVista} toast={toast} />
        <ClasesPorLlenar lectura={clases} onInvitar={onInvitar} />
        <ClientesEnRiesgo s={s} lectura={riesgo} onVerPropuesta={onPedir} onIr={onIr} />
        <section aria-labelledby="riesgos-titulo" className="flex flex-col gap-3">
          <h2 id="riesgos-titulo" className="text-[16px] font-semibold text-foreground">Riesgos del estudio</h2>
          <EspecialistaCartera />
          <RiesgoPlanton />
        </section>
      </div>
      <aside aria-label="Cómo trabaja Tentare" className="flex min-w-0 flex-col gap-4">
        {especialistas.length > 0 && (
          <Tarjeta titulo="Cómo trabajo para ti" id="especialistas-titulo" sub="Lo que ha encontrado cada especialista en el último análisis.">
            <div className="flex flex-col divide-y divide-border">
              {especialistas.map(pe => <FilaEspecialista key={pe.especialista} data={pe} onRevisar={() => onPedir(null)} />)}
            </div>
            <p className="mt-3 text-[12.5px] text-muted-foreground">
              Lo que hago solo y sus límites están en <button type="button" className={BOTON_TEXTO} onClick={() => onIr('autopilot')}>Autopilot</button>.
            </p>
          </Tarjeta>
        )}
        {data.resumen && <WhileYouSlept items={data.resumen.mientrasDormias} />}
        <ActivityList items={s.actividad} />
      </aside>
    </div>
  );
}
