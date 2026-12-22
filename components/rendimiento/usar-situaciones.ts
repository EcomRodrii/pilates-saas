'use client';

// Lo que Oportunidades, el Resumen y Autopilot saben de las recomendaciones: una sola
// lectura de `/api/decisiones` y una sola config de Autopilot para las cuatro pestañas
// (components/rendimiento/pantalla.tsx). Viene de la antigua página del Centro de
// Control; las reglas no han cambiado, solo dónde se pintan.
import { useMemo, useState, type MouseEvent } from 'react';
import { hoyEnEstudio } from '@/lib/utils';
import { useStudio } from '@/lib/studio-context';
import type { useToast } from '@/components/ui/toast';
import { mensajeParaSocia, enlaceWhatsApp, esDeudaPorComprobar, enlaceWhatsAppDeDeudaAlPulsar } from '@/lib/decision/mensajes-socia';
import { leerDeudaVigente, useDecisiones, type RecomendacionAPI, type ResultadoAccion } from '@/components/decision/use-decisiones';
import { useAutonomiaConfig } from '@/components/decision/use-autonomia-config';
import { elegibleParaAutonomia } from '@/lib/decision/autonomia';
import { sigueAbierta } from '@/lib/decision/efecto-aprobar';
import { partirMasSituaciones } from '@/lib/decision/prioridad';
import { esPropuestaDeAutopilot } from '@/lib/crecimiento/autopilot-propuestas';
import type { Recomendacion } from '@/lib/decision/tipos';

function frasesSeguimientoOutcome(o: { outcome: 'POSITIVO' | 'NEGATIVO' | 'NEUTRO'; titulo: string }): string {
  if (o.outcome === 'POSITIVO') return `Seguiste esto: ${o.titulo}. Funcionó.`;
  if (o.outcome === 'NEGATIVO') return `La última vez no acerté con esto: ${o.titulo}.`;
  return `Seguiste esto: ${o.titulo}. Sin cambios claros.`;
}

// `partirMasSituaciones` garantiza que el día (en Madrid) de `creadoEn` es
// anterior a `fechaHoy` para todo lo que entra en `seguimiento`, así que el
// resultado siempre es ≥1, sin caso 0/negativo que blindar. Misma base de
// comparación (el día en Madrid) que esa partición, para no tener dos «hoy»
// en la misma pantalla.
export function diasAbierta(creadoEn: string, fechaHoy: string): number {
  return Math.round((Date.parse(fechaHoy) - Date.parse(hoyEnEstudio(new Date(creadoEn)))) / 86400000);
}

export function useSituaciones(toast: ReturnType<typeof useToast>) {
  // `seguirCobros`: tras «Cobrar ahora», la pantalla pregunta cómo ha ido y lo dice.
  // `seguirAnalisis`: tras «Analizar ahora» (o con uno en marcha desde otra
  // pestaña), pregunta cuándo termina y entonces recarga.
  const { data, loading, error, aprobar, rechazar, posponer, yaContactada, analizarAhora, analisis, recargar, cobrosTardando } = useDecisiones({ seguirCobros: true, seguirAnalisis: true });
  const { socios, studio } = useStudio();
  const autonomia = useAutonomiaConfig();
  // Las recomendaciones con una petición en vuelo, todas: con un solo id, pulsar
  // en otra tarjeta mientras la primera esperaba le volvía a encender los
  // botones a la primera, que sigue en pantalla hasta la respuesta.
  const [procesando, setProcesando] = useState<ReadonlySet<string>>(() => new Set());
  // El POST de «Analizar ahora» en vuelo; lo que dura el análisis lo lleva `analisis`.
  const [lanzando, setLanzando] = useState(false);
  const analizando = lanzando || analisis === 'en-curso';

  // El día en Madrid, el mismo con el que el servidor elige el mensaje de hoy.
  const fechaHoy = hoyEnEstudio();

  // El mensaje del día ya se enseña arriba: no se repite en la lista. Una aplazada
  // hoy con «Recuérdamelo» sí está en la lista: arriba ya no se pinta con botones.
  const idVeredicto = data && !data.veredicto.pospuesta ? data.veredicto.recomendacion?.id ?? null : null;
  const prioridades = useMemo(() => (data ? data.prioridades.filter(r => r.id !== idVeredicto) : []), [data, idVeredicto]);
  // Prioridades → nuevas → en seguimiento, sin reordenar por score: cada tramo ya
  // llega curado por el servidor (lib/decision/prioridad.ts).
  const { seguimiento, nuevas } = useMemo(
    () => (data ? partirMasSituaciones(data.masSituaciones.filter(r => r.id !== idVeredicto), fechaHoy) : { seguimiento: [], nuevas: [] }),
    [data, fechaHoy, idVeredicto],
  );
  const accionables = useMemo(() => [...prioridades, ...nuevas], [prioridades, nuevas]);

  // El mismo total que el Action Center del Resumen del panel: lo pendiente de
  // verdad, también el mensaje del día. Un cobro recién aprobado ya no cuenta.
  const totalPendiente = data ? [...data.prioridades, ...data.masSituaciones].filter(r => sigueAbierta(r.estado)).length : 0;

  // Con los mismos arrays que se pintan, para que nunca diverja de lo que se ve.
  // Sin las de seguimiento: no llevan botones, no aportan tiempo ni impacto.
  const vivas = accionables.filter(r => sigueAbierta(r.estado));
  const minutos = vivas.reduce((acc, r) => acc + r.tiempoEstimadoMin, 0);
  const impactoEurMes = vivas.reduce((acc, r) => acc + (r.impacto?.unidad === 'EUR_MES' ? r.impacto.valor : 0), 0);

  // Lo que Autopilot enviaría en su próxima pasada si sigue encendido.
  const saldranSolas = useMemo<ReadonlySet<string>>(() => {
    const config = autonomia.config;
    if (!config?.activa) return new Set<string>();
    return new Set(accionables.filter(r => elegibleParaAutonomia(r as unknown as Recomendacion, config)).map(r => r.id));
  }, [accionables, autonomia.config]);

  // Los mensajes a clientas que esperan su sí (los de cobro van en Oportunidades).
  // Aquí SÍ cuenta el del mensaje del día: en Autopilot no hay otra tarjeta suya.
  const propuestas = useMemo(
    () => (data ? [...data.prioridades, ...data.masSituaciones].filter(r => esPropuestaDeAutopilot(r, autonomia.config?.modos)) : []),
    [data, autonomia.config?.modos],
  );

  // El antiguo "círculo de aprendizaje" (outcomes ya
  // medidos, `data.seguimiento`) no desaparece — es historial de una decisión
  // ya tomada, así que se une al feed de Actividad en vez de tener su propia
  // sección arriba de todo.
  const actividad = useMemo(() => {
    if (!data) return [];
    const outcomes = data.seguimiento
      .filter(o => o.medidoEn)
      .map((o, i) => ({
        id: `outcome-${i}`, tipo: 'DECISION_OUTCOME', texto: frasesSeguimientoOutcome(o),
        socioId: o.socioId, enlace: null, creadoEn: o.medidoEn!, actorNombre: null,
      }));
    return [...data.actividad, ...outcomes]
      .sort((a, b) => b.creadoEn.localeCompare(a.creadoEn))
      .slice(0, 10);
  }, [data]);

  // Enlace de WhatsApp con el mensaje ORIENTADO A LA SOCIA prerrellenado, para
  // que el propietario pueda escribirle con un clic (además del email que se
  // envía al aprobar). Solo para recomendaciones de contacto con socia + teléfono.
  function whatsappHref(r: RecomendacionAPI): string | null {
    if (!r.socioId) return null;
    const mensaje = mensajeParaSocia(r.tipo, r.datosUsados, studio?.nombre ?? '');
    if (!mensaje) return null;
    const socia = socios.find(s => s.id === r.socioId);
    // Una oferta a quien no ha aceptado recibirlas: el chat se abre SIN la oferta
    // escrita. La tarjeta dice «Tentare no le envía este mensaje» y redactárselo
    // para mandarlo en un toque sería lo mismo por otra puerta (LSSI art. 21).
    // Una deuda NO se redacta con lo que vino al cargar el panel: puede haber
    // pagado después. Su enlace va sin texto (así también con clic central o
    // «abrir en pestaña nueva») y el clic normal lo redacta tras comprobarla
    // (`whatsappAlPulsar`).
    const texto = esDeudaPorComprobar(r.tipo, r.datosUsados) ? '' : mensaje.cuerpo;
    return enlaceWhatsApp(socia?.telefono, r.sinPermisoOfertas ? '' : texto);
  }

  // Al pulsar «WhatsApp» en un recordatorio de deuda: se pregunta al servidor lo
  // que debe EN ESE MOMENTO y solo entonces se redacta (sin texto si ya pagó o
  // no se ha podido comprobar). La pestaña se abre ya, dentro del clic —si no,
  // el navegador la bloquea—, y se lleva al chat cuando se sabe qué decir.
  // Si aun así el navegador la bloquea, el clic sigue su curso normal: abre el
  // enlace del propio botón, que en una deuda va sin texto (`whatsappHref`).
  // Probado en e2e/centro-control-botones.spec.ts.
  function whatsappAlPulsar(r: RecomendacionAPI): ((e: MouseEvent<HTMLAnchorElement>) => void) | undefined {
    if (!r.socioId || !esDeudaPorComprobar(r.tipo, r.datosUsados)) return undefined;
    const telefono = socios.find(s => s.id === r.socioId)?.telefono;
    return (e) => {
      const ventana = window.open('', '_blank');
      if (!ventana) return;
      e.preventDefault();
      ventana.opener = null;
      void enlaceWhatsAppDeDeudaAlPulsar({
        tipo: r.tipo, datos: r.datosUsados, telefono, estudio: studio?.nombre ?? '',
        leerDeudaVigente: () => leerDeudaVigente(r.id),
      }).then(enlace => {
        if (enlace) ventana.location.href = enlace;
        else ventana.close();
      });
    };
  }

  // Las cuatro acciones de una recomendación. Ninguna quita la tarjeta antes de
  // la respuesta (use-decisiones.ts): mientras tanto, sus botones apagados; con
  // un no, la tarjeta como estaba y el error que dio el servidor, como error.
  async function accionar(r: RecomendacionAPI, accion: (r: RecomendacionAPI) => Promise<ResultadoAccion>) {
    setProcesando(prev => new Set(prev).add(r.id));
    const res = await accion(r);
    if (!res.ok) toast.showError(res.error);
    setProcesando(prev => {
      const sigue = new Set(prev);
      sigue.delete(r.id);
      return sigue;
    });
  }

  async function handleAnalizar() {
    setLanzando(true);
    try {
      const res = await analizarAhora();
      if (res.mensaje) {
        if (res.esError) toast.showError(res.mensaje);
        else toast.show(res.mensaje);
      }
    } finally {
      setLanzando(false);
    }
  }


  /** Todo lo que necesita una recomendación para pintarse con sus botones, igual en cada pestaña. */
  const accionesDe = (r: RecomendacionAPI) => ({
    onAprobar: () => accionar(r, aprobar),
    onYaContactada: () => accionar(r, yaContactada),
    onYaLoSe: () => accionar(r, rechazar),
    procesando: procesando.has(r.id),
    tardando: cobrosTardando.has(r.id),
    whatsappHref: whatsappHref(r),
    onWhatsapp: whatsappAlPulsar(r),
  });

  return {
    data, cargando: loading, error, recargar, analisis, analizando, analizar: handleAnalizar,
    autonomia, idVeredicto, fechaHoy, accionables, seguimiento, totalPendiente, minutos, impactoEurMes,
    saldranSolas, propuestas, actividad, accionesDe, posponer: (r: RecomendacionAPI) => accionar(r, posponer),
  };
}

export type Situaciones = ReturnType<typeof useSituaciones>;
