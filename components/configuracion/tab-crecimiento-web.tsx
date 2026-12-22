'use client';

// Fase 8 "Booking Experience Engine" (CRO + Inteligencia): embudo del widget
// público, agregado server-side (embudo_widget/embudo_widget_por_dia, migr
// 20260817013933). Diseño completo: docs/cro-analytics-widget-diseno.md.
//
// Vive dentro de Configuración → API (no como pestaña propia): es la misma
// superficie de negocio que los widgets embebibles, solo que mirando el
// resultado en vez del código a pegar.
//
// Gateada con `puedeGestionarPortalHome` (PROPIETARIO/MANAGER) — los MISMOS
// roles que la RLS de `widget_eventos_lectura` ya exige, NO
// `puedeVerFinanzas` (PROPIETARIO/RECEPCION): el widget es un canal de
// marketing/captación, no de finanzas, y RECEPCION no debe verlo. `/configuracion`
// ya filtra por rol antes de llegar aquí — este gate en cliente es defensa en
// profundidad, no el único candado (mismo criterio que TabCuestionarioSalud).
import { useEffect, useMemo, useRef, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { puedeGestionarPortalHome, puedeVerFinanzas } from '@/lib/permisos-reglas';
import { dbCampanasEnlace, dbClientasNuevasPorOrigen, dbEmbudoWidget, dbEmbudoWidgetPorDia, dbEmbudoWidgetPorOrigen, type ClientasNuevasOrigen } from '@/lib/supabase-data';
import { embudoPorWidget, nombreDeEtiqueta, type EmbudoWidget } from '@/lib/widgets/embudo';
import { formatEuro, inicioDeSemana } from '@/lib/utils';
import { cardCls } from '@/components/configuracion/estilos';
import { ChartLine } from '@/components/dashboard/custom-charts';
import type { TipoEventoWidget } from '@/lib/reservar/eventos';

type Period = 'week' | 'month' | 'quarter' | 'year';
const PERIOD_OPTS: { key: Period; label: string }[] = [
  { key: 'week', label: 'Esta semana' },
  { key: 'month', label: 'Este mes' },
  { key: 'quarter', label: 'Últimos 3 meses' },
  { key: 'year', label: 'Este año' },
];
function inicioDePeriodo(period: Period, now: Date): Date {
  switch (period) {
    case 'week': return inicioDeSemana(now);
    case 'month': return new Date(now.getFullYear(), now.getMonth(), 1);
    case 'quarter': return new Date(now.getFullYear(), now.getMonth() - 2, 1);
    case 'year': return new Date(now.getFullYear(), 0, 1);
  }
}
function isoFecha(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function n(porTipo: Map<string, number>, tipo: TipoEventoWidget): number {
  return porTipo.get(tipo) ?? 0;
}

export function TabCrecimientoWeb({ showToast: _showToast, enfoque = null }: {
  showToast: (m: string) => void;
  /** La etiqueta del widget en el que centrarse («Ver resultados» de un widget); `null`, ninguno. */
  enfoque?: string | null;
}) {
  const { studio, socios } = useStudio();
  const rol = useRol();
  const puedeVer = puedeGestionarPortalHome(rol);
  const [period, setPeriod] = useState<Period>('month');
  const [porTipo, setPorTipo] = useState<Map<string, number> | null>(null);
  const [serieVisitas, setSerieVisitas] = useState<{ label: string; value: number }[]>([]);
  // `null` = no se pudo leer (distinto de «ningún widget con visitas»).
  const [porWidget, setPorWidget] = useState<EmbudoWidget[] | null>([]);
  // `null` = no se pudo leer (distinto de «ninguna alta en el periodo»).
  const [clientasNuevas, setClientasNuevas] = useState<ClientasNuevasOrigen[] | null>([]);
  const [nombresCampanas, setNombresCampanas] = useState<ReadonlyMap<string, string>>(new Map());

  const desde = useMemo(() => isoFecha(inicioDePeriodo(period, new Date())), [period]);
  // Un enlace de «invita a una amiga» lleva `?ref=<id de la socia>`: ese origen
  // es una recomendación, no un canal, y no se enseña el id.
  const idsDeSocias = useMemo(() => new Set(socios.map(x => x.id)), [socios]);

  useEffect(() => {
    if (!puedeVer) return;
    Promise.all([dbEmbudoWidget(desde), dbEmbudoWidgetPorDia(desde), dbEmbudoWidgetPorOrigen(desde), dbClientasNuevasPorOrigen(desde), dbCampanasEnlace()]).then(([totales, porDia, porOrigen, nuevas, campanas]) => {
      // Una etiqueta `camp-…` se enseña con el nombre de su campaña (Crecimiento F2).
      const nombres = new Map((campanas ?? []).map(c => [c.etiqueta, `Campaña «${c.nombre}»`]));
      setNombresCampanas(nombres);
      setPorTipo(new Map(totales.map(t => [t.tipo, t.n])));
      setPorWidget(porOrigen ? embudoPorWidget(porOrigen).map(w => (w.etiqueta && nombres.has(w.etiqueta) ? { ...w, nombre: nombres.get(w.etiqueta)! } : w)) : null);
      setClientasNuevas(nuevas);
      const visitasPorDia = new Map(porDia.filter(r => r.tipo === 'widget_loaded').map(r => [r.dia, r.n]));
      const dias = Array.from(new Set(porDia.map(r => r.dia))).sort();
      setSerieVisitas(dias.map(d => ({ label: d.slice(5), value: visitasPorDia.get(d) ?? 0 })));
    });
  }, [desde, puedeVer]);

  if (!puedeVer) {
    return <p className="text-[13px] text-muted-foreground">No tienes acceso a esta pantalla.</p>;
  }

  if (!porTipo) {
    return <div className={`${cardCls} p-6`}><p className="text-[13px] text-muted-foreground">Cargando…</p></div>;
  }

  const visitas = n(porTipo, 'widget_loaded');
  const vistas = n(porTipo, 'class_list_viewed');
  const reservasIniciadas = n(porTipo, 'booking_started');
  const comprasIniciadas = n(porTipo, 'checkout_started');
  const completados = n(porTipo, 'booking_completed');
  const abandonosConocidos = n(porTipo, 'booking_abandoned');
  const abandonoBruto = Math.max(0, reservasIniciadas + comprasIniciadas - completados);
  const conversion = visitas > 0 ? (completados / visitas) * 100 : 0;
  const leadsIniciados = n(porTipo, 'lead_started');
  const leadsCompletados = n(porTipo, 'lead_completed');

  const filas: { label: string; valor: number; sub?: string }[] = [
    { label: 'Visitas', valor: visitas },
    { label: 'Vistas del listado de clases', valor: vistas },
    { label: 'Inicios de reserva de clase', valor: reservasIniciadas },
    { label: 'Inicios de compra de plan', valor: comprasIniciadas },
    { label: 'Reservas y compras completadas', valor: completados },
    { label: 'Tasa de conversión', valor: Math.round(conversion * 10) / 10, sub: '%' },
    { label: 'Abandonos (motivo conocido)', valor: abandonosConocidos },
    { label: 'Abandonos totales (estimado)', valor: abandonoBruto },
    { label: 'Enlaces de acceso pedidos', valor: leadsIniciados },
    { label: 'Enlaces de acceso usados', valor: leadsCompletados },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <TrendingUp size={16} className="text-muted-foreground" aria-hidden />
          <h4 className="text-[13px] font-semibold text-foreground">Visitas y reservas empezadas y terminadas</h4>
        </div>
        <div className="flex gap-1">
          {PERIOD_OPTS.map(opt => (
            <button
              key={opt.key}
              type="button"
              aria-pressed={period === opt.key}
              onClick={() => setPeriod(opt.key)}
              className={`zona-tactil px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
                period === opt.key ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`${cardCls} p-5`}>
        <p className="text-[12px] font-semibold text-muted-foreground mb-1">Visitas al widget</p>
        {serieVisitas.length > 0 ? <ChartLine points={serieVisitas} color="#0369A1" /> : (
          <p className="text-[12px] text-muted-foreground py-6 text-center">Sin visitas todavía en este período.</p>
        )}
      </div>

      <TablaPorWidget filas={porWidget} enfoque={enfoque} />

      <TablaClientasNuevas filas={clientasNuevas} verDinero={puedeVerFinanzas(rol)} idsDeSocias={idsDeSocias} nombresCampanas={nombresCampanas} />

      <div className={`${cardCls} divide-y divide-border`}>
        {filas.map(f => (
          <div key={f.label} className="flex items-center justify-between px-5 py-3">
            <p className="text-[13px] text-foreground">{f.label}</p>
            <p className="text-[14px] font-semibold text-foreground">{f.valor.toLocaleString('es-ES')}{f.sub ?? ''}</p>
          </div>
        ))}
      </div>

      <p className="text-[11.5px] text-muted-foreground leading-relaxed">
        &ldquo;Reservas y compras completadas&rdquo; cuenta las clases
        reservadas y los planes o bonos pagados desde tu página. &ldquo;Abandonos totales&rdquo; es una
        estimación (inicios menos completados); &ldquo;motivo
        conocido&rdquo; son los casos que el widget puede identificar con
        certeza (modal cerrado a medias, pago cancelado en Stripe).
      </p>

      {studio?.slug && (
        <p className="text-xs text-muted-foreground">
          Datos del widget público en <code className="text-xs">/reservar/{studio.slug}</code>.
        </p>
      )}
    </div>
  );
}

// «Tentare Widgets»: el mismo embudo, partido por la etiqueta de cada widget
// (lib/widgets/embudo.ts). Solo cuenta lo que llegó con etiqueta: los códigos
// pegados antes de las etiquetas salen juntos en «Sin etiqueta», y se dice.
//
// Con `enfoque` (llega de «Ver resultados» de un widget, Fase D) su fila se
// resalta, lleva `aria-current` y se lleva el foco y el scroll UNA sola vez:
// cambiar de periodo no le vuelve a mover la pantalla. Si en el periodo no
// tiene fila, se dice en una línea, que se lleva el foco en su lugar.
function TablaPorWidget({ filas, enfoque }: { filas: EmbudoWidget[] | null; enfoque: string | null }) {
  // Antes de cualquier `return`: un hook no puede depender de lo que llegue.
  const centrada = useRef(false);
  // Ref de callback: corre al montar la fila (o la línea), nunca al pintar.
  const centrar = (el: HTMLElement | null) => {
    if (!el || centrada.current) return;
    centrada.current = true;
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
  };

  if (filas === null) {
    return (
      <div className={`${cardCls} p-5`}>
        <p className="text-[12.5px] text-muted-foreground">No hemos podido leer el desglose por widget. Vuelve a intentarlo en un momento.</p>
      </div>
    );
  }
  const sinFila = enfoque !== null && !filas.some(f => f.etiqueta === enfoque);
  if (filas.length === 0 && !sinFila) return null;
  const soloSinEtiqueta = filas.every(f => f.etiqueta === null);
  const cols: { clave: keyof EmbudoWidget; titulo: string }[] = [
    { clave: 'visitas', titulo: 'Visitas' },
    { clave: 'interacciones', titulo: 'Tocan una clase' },
    { clave: 'reservasIniciadas', titulo: 'Empiezan a reservar' },
    { clave: 'reservasCompletadas', titulo: 'Reservas hechas' },
    { clave: 'comprasIniciadas', titulo: 'Empiezan a comprar' },
  ];
  return (
    <section aria-labelledby="por-widget-titulo" className={`${cardCls} overflow-hidden`}>
      <div className="px-5 pt-4 pb-3">
        <h5 id="por-widget-titulo" className="text-[13px] font-semibold text-foreground">Por widget</h5>
        {filas.length > 0 && (
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {soloSinEtiqueta
              ? 'Tus visitas llegan por códigos sin etiqueta. Vuelve a copiar el código de cada widget y reemplázalo en tu web para verlas separadas aquí.'
              : 'Cada código copiado desde «Widgets» lleva la etiqueta de su widget. Los pegados antes salen juntos en «Sin etiqueta». En planes y bonos la compra se confirma con el pago, fuera de este embudo: por eso no llevan conversión.'}
          </p>
        )}
        {sinFila && (
          <p ref={centrar} tabIndex={-1} className="mt-2 text-[12.5px] font-medium text-foreground outline-none [overflow-wrap:anywhere]">
            {nombreDeEtiqueta(enfoque).nombre}: aún no ha llegado nadie en este periodo.
          </p>
        )}
      </div>
      {filas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[12.5px]">
            <thead>
              <tr className="border-y border-border bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-5 py-2 font-semibold">Widget</th>
                {cols.map(c => <th key={c.clave} scope="col" className="px-3 py-2 text-right font-semibold">{c.titulo}</th>)}
                <th scope="col" className="px-5 py-2 text-right font-semibold">Conversión</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filas.map(f => {
                const actual = enfoque !== null && f.etiqueta === enfoque;
                return (
                  <tr
                    key={f.etiqueta ?? '—'}
                    ref={actual ? centrar : undefined}
                    aria-current={actual ? 'true' : undefined}
                    tabIndex={actual ? -1 : undefined}
                    className={actual ? 'bg-brand/10 outline-none' : undefined}
                  >
                    <th scope="row" className="px-5 py-2.5 text-left font-medium text-foreground">
                      {f.nombre}
                      {f.etiqueta && f.widgetId && <span className="ml-1.5 font-mono text-[11px] font-normal text-muted-foreground">{f.etiqueta}</span>}
                    </th>
                    {cols.map(c => (
                      <td key={c.clave} className="px-3 py-2.5 text-right tabular-nums text-foreground">{(f[c.clave] as number).toLocaleString('es-ES')}</td>
                    ))}
                    <td className="px-5 py-2.5 text-right font-semibold tabular-nums text-foreground">
                      {f.conversion === null ? '—' : `${f.conversion.toLocaleString('es-ES')} %`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// Crecimiento F1: clientas nuevas por origen (`socios.origen_lead`, migr
// 20261219015817). Mide ALTAS, no visitas: cuántas fichas nuevas trajo cada
// etiqueta o UTM y qué hicieron en sus primeros 30 días. Compras e ingresos
// solo a quien puede ver finanzas — a MANAGER la base se los da a `null`, y
// aquí no se pinta un «0» que diría que nadie compró.
const RECOMENDACION = 'recomendacion';

function nombreDeOrigen(origen: string | null, nombresCampanas: ReadonlyMap<string, string>): string {
  if (origen === null) return 'Sin origen (mostrador, app o enlace sin etiqueta)';
  if (origen === RECOMENDACION) return 'Recomendación de un cliente';
  const campana = nombresCampanas.get(origen);
  if (campana) return campana;
  return nombreDeEtiqueta(origen).nombre;
}

/** Junta en una fila los `?ref=<id de socia>` de «invita a una amiga»: no se enseña el id de nadie. */
function agruparRecomendaciones(filas: ClientasNuevasOrigen[], idsDeSocias: ReadonlySet<string>): ClientasNuevasOrigen[] {
  const suma = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  const porClave = new Map<string | null, ClientasNuevasOrigen>();
  for (const f of filas) {
    const origen = f.origen !== null && idsDeSocias.has(f.origen) ? RECOMENDACION : f.origen;
    const prev = porClave.get(origen);
    porClave.set(origen, prev
      ? { origen, altas: prev.altas + f.altas, conReserva: prev.conReserva + f.conReserva, conCompra: suma(prev.conCompra, f.conCompra), ingresos30Dias: suma(prev.ingresos30Dias, f.ingresos30Dias) }
      : { ...f, origen });
  }
  return [...porClave.values()];
}

function TablaClientasNuevas({ filas, verDinero, idsDeSocias, nombresCampanas }: { filas: ClientasNuevasOrigen[] | null; verDinero: boolean; idsDeSocias: ReadonlySet<string>; nombresCampanas: ReadonlyMap<string, string> }) {
  if (filas === null) {
    return (
      <div className={`${cardCls} p-5`}>
        <p className="text-[12.5px] text-muted-foreground">No hemos podido leer los clientes nuevos por origen. Vuelve a intentarlo en un momento.</p>
      </div>
    );
  }
  // Sin origen, al final: lo que interesa es qué canal trae gente.
  const ordenadas = agruparRecomendaciones(filas, idsDeSocias).sort((a, b) => (a.origen === null ? 1 : 0) - (b.origen === null ? 1 : 0) || b.altas - a.altas);
  const conDinero = verDinero && ordenadas.every(f => f.conCompra !== null && f.ingresos30Dias !== null);
  return (
    <section aria-labelledby="clientas-nuevas-titulo" className={`${cardCls} overflow-hidden`}>
      <div className="px-5 pt-4 pb-3">
        <h5 id="clientas-nuevas-titulo" className="text-[13px] font-semibold text-foreground">Clientes nuevos por origen</h5>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          {ordenadas.length === 0
            ? 'Aún no se ha dado de alta nadie en este periodo.'
            : conDinero
              ? 'Altas del periodo, hayan comprado o no, según por dónde llegaron: la etiqueta del widget o del enlace, o la UTM de un anuncio. Reservas y compras de sus primeros 30 días; los ingresos son netos de devoluciones.'
              : 'Altas del periodo, hayan comprado o no, según por dónde llegaron: la etiqueta del widget o del enlace, o la UTM de un anuncio. Reservas de sus primeros 30 días.'}
        </p>
      </div>
      {ordenadas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[12.5px]">
            <thead>
              <tr className="border-y border-border bg-muted/40 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                <th scope="col" className="px-5 py-2 font-semibold">Origen</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Altas</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Reservaron</th>
                {conDinero && <th scope="col" className="px-3 py-2 text-right font-semibold">Compraron</th>}
                {conDinero && <th scope="col" className="px-5 py-2 text-right font-semibold">Ingresos 30 días</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ordenadas.map(f => (
                <tr key={f.origen ?? '—'}>
                  <th scope="row" className="px-5 py-2.5 text-left font-medium text-foreground [overflow-wrap:anywhere]">{nombreDeOrigen(f.origen, nombresCampanas)}</th>
                  <td className="px-3 py-2.5 text-right tabular-nums text-foreground">{f.altas.toLocaleString('es-ES')}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-foreground">{f.conReserva.toLocaleString('es-ES')}</td>
                  {conDinero && <td className="px-3 py-2.5 text-right tabular-nums text-foreground">{(f.conCompra ?? 0).toLocaleString('es-ES')}</td>}
                  {conDinero && <td className="px-5 py-2.5 text-right font-semibold tabular-nums text-foreground">{formatEuro(f.ingresos30Dias ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="border-t border-border px-5 py-3 text-[11.5px] text-muted-foreground">
        En tus enlaces y campañas usa nombres de canal (<code className="text-[11px]">instagram</code>, <code className="text-[11px]">flyer-gimnasio</code>), nunca el nombre, el correo ni el teléfono de una persona.
      </p>
    </section>
  );
}
