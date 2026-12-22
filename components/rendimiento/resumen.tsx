'use client';

// Rendimiento · Resumen: lo que merece atención hoy, cómo va y qué hay en marcha.
// Las cifras son de `/api/rendimiento/resumen`; quien no ve el dinero no recibe la de
// ingresos (llega `null`) y su hueco no se pinta: un cero mentiría.
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownRight, ArrowRight, ArrowUpRight, ShieldCheck } from 'lucide-react';
import { cn, formatEuro } from '@/lib/utils';
import type { Cifra, DiasResumen } from '@/lib/crecimiento/resumen';
import type { CifrasResumen, ClasePorLlenar, OportunidadesResumen } from '@/lib/crecimiento/resumen-servidor';
import type { ListaRiesgo } from '@/lib/crecimiento/clientas-riesgo-servidor';
import { nombreDeCanal } from '@/lib/crecimiento/campanas';
import type { AutonomiaConfig } from '@/lib/decision/autonomia';
import { BarraPorPartes, LineaComparada, Tendencia, partesPorOrigen } from './graficos';
import { ListaClases } from './clases-por-llenar';
import { ListaRiesgoCorta } from './clientas-riesgo';
import { EstadoCampanaInsignia } from './campanas';
import { useCampanas } from './usar-campanas';
import { BOTON_TEXTO, CABECERA_TABLA, CELDA, Esqueleto, Insignia, NoSePudo, SIN_CLASES_POR_LLENAR, SUB_CLASES_POR_LLENAR, Tarjeta, TituloBloque, useLectura, type Lectura } from './piezas';
import type { IrA } from './pantalla';

const entero = (n: number) => n.toLocaleString('es-ES');
type ClaveCifra = 'ingresosCampanas' | 'reservasCampanas' | 'clientasNuevas' | 'plazasLlenadas';
const CIFRAS: readonly { clave: ClaveCifra; titulo: string; que: string; formato: (n: number) => string }[] = [
  { clave: 'ingresosCampanas', titulo: 'Ingresos de campañas', que: 'Lo que han pagado en sus primeros 30 días quienes llegaron por una campaña.', formato: formatEuro },
  { clave: 'reservasCampanas', titulo: 'Reservas de campañas', que: 'Reservas y compras hechas en tu página llegando por una campaña.', formato: entero },
  // No «Clientes nuevos»: en Campañas y Atribución eso son las altas, y los dos números no coinciden.
  { clave: 'clientasNuevas', titulo: 'Clientes que empiezan', que: 'Quienes estrenan su primer plan o bono, sin contar los de prueba. Las altas, lo tengan o no, están en Atribución.', formato: entero },
  { clave: 'plazasLlenadas', titulo: 'Plazas llenadas', que: 'Reservas hechas después de recibir tu invitación a esa clase.', formato: entero },
];

function Variacion({ c }: { c: Cifra }) {
  if (c.variacion === null) return <span className="text-[12px] text-muted-foreground">{c.total > 0 ? 'Antes no hubo' : 'Sin cambios'}</span>;
  if (c.variacion === 0) return <span className="text-[12px] text-muted-foreground">Igual que antes</span>;
  const sube = c.variacion > 0;
  const Icono = sube ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-0.5 text-[12px] font-semibold tabular-nums text-foreground">
      <Icono size={14} aria-hidden style={{ color: sube ? 'var(--success)' : 'var(--destructive)' }} />
      <span className="sr-only">{sube ? 'Sube' : 'Baja'} </span>{Math.abs(c.variacion)} %
    </span>
  );
}

function Cifras({ lectura }: { lectura: Lectura<CifrasResumen> }) {
  const { datos, cargando, error, recargar } = lectura;
  const [elegida, setElegida] = useState<ClaveCifra | null>(null);
  // Con un fallo no se dejan las cifras del periodo anterior bajo el rótulo del nuevo.
  if (!datos || error) return cargando ? <Esqueleto etiqueta="Cargando las cifras" className="h-80" /> : <Tarjeta sinRelleno><NoSePudo texto={error ?? ''} onReintentar={recargar} /></Tarjeta>;
  const visibles = CIFRAS.flatMap(d => { const c = datos[d.clave]; return c ? [{ ...d, c }] : []; });
  const actual = visibles.find(v => v.clave === elegida) ?? visibles[0];
  const vacio = actual.c.total === 0 && actual.c.anterior === 0;
  return (
    <section aria-label="Cifras del periodo" aria-busy={cargando || undefined} className={cn('overflow-hidden rounded-t-card border border-border bg-card shadow-t-card transition-opacity', cargando && 'opacity-60')}>
      <div className={cn('grid grid-cols-1 gap-px border-b border-border bg-border sm:grid-cols-2', visibles.length === 4 ? 'xl:grid-cols-4' : visibles.length === 3 && 'xl:grid-cols-3')}>
        {visibles.map(v => (
          <button
            key={v.clave}
            type="button"
            aria-pressed={v.clave === actual.clave}
            title={v.que}
            onClick={() => setElegida(v.clave)}
            className={cn('relative flex flex-col gap-1 bg-card px-4 py-4 text-left transition-colors hover:bg-muted/60 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50 sm:px-5')}
          >
            {v.clave === actual.clave && <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground" />}
            <span className="text-[13px] font-semibold text-muted-foreground">{v.titulo}</span>
            <span className="flex items-end justify-between gap-3">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[22px] font-semibold tabular-nums leading-7 text-foreground">{v.formato(v.c.total)}</span>
                <Variacion c={v.c} />
              </span>
              <Tendencia serie={v.c.serie} />
            </span>
          </button>
        ))}
      </div>
      <div className="p-4 sm:p-5">
        {vacio
          ? <p className="py-10 text-center text-[13px] text-muted-foreground">{actual.titulo}: nada todavía en estos días ni en los anteriores.</p>
          : <LineaComparada titulo={actual.titulo} periodo={datos.periodo} serie={actual.c.serie} anterior={actual.c.serieAnterior} formato={actual.clave === 'ingresosCampanas' ? n => `${entero(Math.round(n))} €` : entero} />}
        <p className="mt-3 text-[12px] text-muted-foreground">{actual.que}</p>
      </div>
    </section>
  );
}

function Origenes({ lectura }: { lectura: Lectura<CifrasResumen> }) {
  if (lectura.error) return null; // Ya lo dice «Cómo va», que es la misma lectura.
  if (!lectura.datos) return <Esqueleto etiqueta="Cargando el origen de las reservas" />;
  const partes = partesPorOrigen(lectura.datos.reservasPorOrigen);
  return (
    <Tarjeta titulo="Reservas por origen" id="origenes-titulo" sub="Por dónde llegaron a tu página de reservas.">
      {partes.length === 0
        ? <p className="py-4 text-[13px] text-muted-foreground">Aún no hay reservas hechas desde tu página en estos días.</p>
        : <BarraPorPartes partes={partes} />}
      <p className="mt-4 text-[12px] text-muted-foreground">Lo que reservan en la app, incluidas las amistades que invitan desde ella, no pasa por tu página y no sale aquí.</p>
    </Tarjeta>
  );
}

export function textoLimites(c: AutonomiaConfig): string {
  return `Como mucho ${c.maxDiario} ${c.maxDiario === 1 ? 'mensaje' : 'mensajes'} al día y uno por cliente cada ${c.diasEntreMensajes} ${c.diasEntreMensajes === 1 ? 'día' : 'días'}. Nunca cobra.`;
}

function AutopilotEsteMes({ lectura, config, onIr }: { lectura: Lectura<OportunidadesResumen>; config: AutonomiaConfig | null; onIr: IrA }) {
  const d = lectura.datos?.autopilotEsteMes;
  return (
    <Tarjeta
      titulo="Lo que ha hecho Autopilot este mes"
      id="autopilot-mes-titulo"
      derecha={config && (config.activa ? <Insignia tono="exito" punto>Activo</Insignia> : <Insignia punto>En pausa</Insignia>)}
    >
      {!d ? (lectura.error ? <NoSePudo texto={lectura.error} onReintentar={lectura.recargar} /> : <div role="status" aria-label="Cargando" className="h-16 animate-pulse rounded-lg bg-muted" />) : (
        <dl className="grid grid-cols-2 divide-x divide-border">
          {[['Mensajes', d.mensajes], ['Han vuelto', d.clientasRecuperadas]].map(([t, v], i) => (
            <div key={t} className={cn('flex flex-col', i > 0 && 'pl-4')}>
              <dt className="order-2 text-[12.5px] text-muted-foreground">{t}</dt>
              <dd className="order-1 text-[22px] font-semibold tabular-nums text-foreground">{entero(v as number)}</dd>
            </div>
          ))}
        </dl>
      )}
      {config && (
        <p className="mt-4 flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-[12.5px] text-muted-foreground">
          <ShieldCheck size={14} aria-hidden className="mt-0.5 shrink-0" />{textoLimites(config)}
        </p>
      )}
      <button type="button" className={cn(BOTON_TEXTO, 'mt-3')} onClick={() => onIr('autopilot')}>{config && !config.activa ? 'Ver qué puede hacer' : 'Ver Autopilot'}</button>
    </Tarjeta>
  );
}

function CampanasRecientes({ verDinero, onIr }: { verDinero: boolean; onIr: IrA }) {
  const { campanas, recargar } = useCampanas();
  const cifra = (v: number | null | undefined) => (v == null ? '—' : entero(v));
  return (
    <Tarjeta sinRelleno titulo="Campañas recientes" id="campanas-recientes-titulo" derecha={<button type="button" className={BOTON_TEXTO} onClick={() => onIr('campanas')}>{campanas?.length === 0 ? 'Crear campaña' : 'Ver todas'}</button>}>
      {campanas === undefined ? <div role="status" aria-label="Cargando campañas" className="mx-5 mb-5 h-16 animate-pulse rounded-lg bg-muted" />
        : campanas === null ? <NoSePudo texto="No hemos podido leer tus campañas." onReintentar={recargar} />
          : campanas.length === 0 ? <p className="px-4 pb-5 text-[13px] text-muted-foreground sm:px-5">Un enlace y un QR para cada acción —un post, un flyer, un evento— y sabrás cuántas reservas trae cada una.</p>
            : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-[13px]">
                  <thead>
                    <tr className={CABECERA_TABLA}>
                      <th scope="col" className={CELDA}>Campaña</th><th scope="col" className={CELDA}>Estado</th><th scope="col" className={CELDA}>Canal</th>
                      <th scope="col" className={`${CELDA} text-right`}>Reservas</th><th scope="col" className={`${CELDA} text-right`}>Clientes nuevos</th>
                      {verDinero && <th scope="col" className={`${CELDA} text-right`}>Ingresos</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {campanas.slice(0, 4).map(({ campana: c, estado, resultado: x }) => (
                      <tr key={c.id}>
                        <th scope="row" className={`${CELDA} text-left font-semibold text-foreground [overflow-wrap:anywhere]`}>{c.nombre}</th>
                        <td className={CELDA}><EstadoCampanaInsignia estado={estado} /></td>
                        <td className={`${CELDA} text-muted-foreground`}>{nombreDeCanal(c.canal)}</td>
                        <td className={`${CELDA} text-right tabular-nums text-foreground`}>{cifra(x?.reservas)}</td>
                        <td className={`${CELDA} text-right tabular-nums text-foreground`}>{cifra(x?.altas)}</td>
                        {verDinero && <td className={`${CELDA} text-right tabular-nums text-foreground`}>{x?.ingresos30Dias == null ? '—' : formatEuro(x.ingresos30Dias)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
    </Tarjeta>
  );
}

export function Resumen({ dias, verDinero, hoy, ia, onIr }: {
  dias: DiasResumen;
  verDinero: boolean;
  /** «Hoy merece tu atención», ya montado; quien no tiene esa parte no lo recibe. */
  hoy?: ReactNode;
  /** Lo que solo tiene la propietaria con su plan. */
  ia?: {
    config: AutonomiaConfig | null; oportunidades: Lectura<OportunidadesResumen>; riesgo: Lectura<ListaRiesgo>;
    onInvitar: (c: ClasePorLlenar) => void; onVerPropuesta: (id: string) => void;
  };
  onIr: IrA;
}) {
  const cifras = useLectura<CifrasResumen>(`/api/rendimiento/resumen?dias=${dias}`, 'clientasNuevas');
  const clases = ia?.oportunidades.datos?.clasesPorLlenar;
  const riesgo = ia?.riesgo.datos;
  return (
    <div className="flex flex-col gap-6">
      {hoy}
      <div className="flex flex-col gap-3">
        <TituloBloque id="cifras-titulo" sub="Comparado con los días anteriores." derecha={<button type="button" className={BOTON_TEXTO} onClick={() => onIr('campanas', 'atribucion-titulo')}>Ver atribución</button>}>Cómo va</TituloBloque>
        <Cifras lectura={cifras} />
      </div>

      {ia && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Tarjeta titulo="Clases por llenar" id="clases-resumen-titulo" sub={SUB_CLASES_POR_LLENAR} derecha={clases && clases.total > 0 && <button type="button" className={BOTON_TEXTO} onClick={() => onIr('oportunidades', 'clases-titulo')}>Ver todas</button>}>
            {ia.oportunidades.error ? <NoSePudo texto={ia.oportunidades.error} onReintentar={ia.oportunidades.recargar} />
              : !clases ? <div role="status" aria-label="Cargando clases" className="h-28 animate-pulse rounded-lg bg-muted" />
                : clases.total === 0 ? <p className="py-4 text-[13px] text-muted-foreground">{SIN_CLASES_POR_LLENAR}</p>
                  : <ListaClases clases={clases.clases} onInvitar={ia.onInvitar} />}
          </Tarjeta>
          <Tarjeta
            titulo={<span className="inline-flex items-center gap-2">Clientes en riesgo{riesgo && riesgo.clientas.length > 0 && <Insignia tono="peligro">{riesgo.clientas.length}</Insignia>}</span>}
            id="riesgo-resumen-titulo"
            sub="Han dejado de venir o vienen mucho menos."
            derecha={riesgo && riesgo.clientas.length > 0 && <button type="button" className={BOTON_TEXTO} onClick={() => onIr('oportunidades', 'riesgo-titulo')}>Ver todos</button>}
          >
            {ia.riesgo.error ? <NoSePudo texto={ia.riesgo.error} onReintentar={ia.riesgo.recargar} />
              : !riesgo ? <div role="status" aria-label="Cargando clientes" className="h-28 animate-pulse rounded-lg bg-muted" />
                : riesgo.clientas.length === 0 ? <p className="py-4 text-[13px] text-muted-foreground">{riesgo.hayRegistro ? 'Nadie ha dejado de venir. Buen trabajo.' : 'Para saberlo hay que pasar lista en las clases.'}</p>
                  : <ListaRiesgoCorta clientas={riesgo.clientas.slice(0, 3)} onVerPropuesta={ia.onVerPropuesta} />}
          </Tarjeta>
        </div>
      )}

      <div className={cn('grid gap-4', ia && 'lg:grid-cols-2')}>
        <Origenes lectura={cifras} />
        {ia && <AutopilotEsteMes lectura={ia.oportunidades} config={ia.config} onIr={onIr} />}
      </div>

      <CampanasRecientes verDinero={verDinero} onIr={onIr} />
      {/* Informes es solo del propietario: a la gerencia el enlace la llevaría a una puerta cerrada. */}
      {verDinero && <p className="text-[12.5px] text-muted-foreground">
        ¿Buscas tus números de siempre? <Link href="/informes" className="inline-flex items-center gap-1 font-semibold text-foreground underline-offset-2 hover:underline">Informes <ArrowRight size={13} aria-hidden /></Link>
      </p>}
    </div>
  );
}
