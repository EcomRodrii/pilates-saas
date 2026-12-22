'use client';

import { useState, type MouseEvent } from 'react';
import { Clock, ChevronDown, AlertTriangle, Lightbulb } from 'lucide-react';
import { AccionesRecomendacion } from './acciones-recomendacion';
import { ESPECIALISTA_INFO } from './especialista-info';
import { etiquetaImpacto, fraseConfianza } from '@/lib/decision/copy';
import { formatEuroCorto } from '@/lib/utils';
import { severidad } from './severidad';
import { SeveridadBadge } from './severidad-badge';
import type { ImpactoAPI, RecomendacionAPI } from './use-decisiones';
import type { MensajeParaSocia } from '@/lib/decision/mensajes-socia';

// Reorganización Rendimiento §3 (PR3): sustituye a RecommendationCard +
// SeguimientoPendiente — una sola lista de situaciones abiertas, en vez de
// dos grids con 5 encabezados de sección para lo que conceptualmente es una
// sola cosa. El orden lo decide `usar-situaciones.ts` concatenando en bloques fijos
// (Prioridades → Más situaciones nuevas → Seguimiento) — nunca un re-sort
// por score aquí, o se deshace el cap de especialista/críticas que
// `lib/decision/prioridad.ts` ya aplicó a propósito en el servidor.
//
// `variante` decide cuánto pesa visualmente la fila: 'completo' es
// accionable (motivo, evidencia, botones); 'seguimiento' es deliberadamente
// menos — sin botones ni badge de severidad, para no generar fatiga de
// decisión sobre algo que lleva días sin cambiar (mismo principio que ya
// tenía SeguimientoPendiente).
//
// Es una FILA, no una tarjeta: la lista entera vive en una sola tarjeta de Rendimiento
// (components/rendimiento/oportunidades.tsx y autopilot.tsx).
function formatearImpacto(imp: ImpactoAPI | null, riesgo: 'PERDIDA' | 'OPORTUNIDAD', tipo: string): { etiqueta: string; cifra: string } | null {
  if (!imp || imp.valor === 0) return null;
  const signo = imp.valor >= 0 ? '+' : '';
  const cifra = imp.unidad === 'EUR_MES' ? `${signo}${formatEuroCorto(imp.valor)}/mes`
    : imp.unidad === 'EUR' ? `${signo}${formatEuroCorto(imp.valor)}`
    : `${signo}${imp.valor.toLocaleString('es-ES')} %`;
  return { etiqueta: etiquetaImpacto(riesgo, tipo as Parameters<typeof etiquetaImpacto>[1]), cifra };
}

type Props =
  | {
      variante: 'completo';
      recomendacion: RecomendacionAPI;
      onAprobar: () => void;
      onYaContactada: () => void;
      onYaLoSe: () => void;
      procesando?: boolean;
      /** Su cobro aprobado agotó el tope de preguntar cómo ha ido (use-decisiones.ts). */
      tardando?: boolean;
      whatsappHref?: string | null;
      onWhatsapp?: (e: MouseEvent<HTMLAnchorElement>) => void;
      /** Lo que se le enviará, para leerlo antes de aprobar. */
      mensaje?: MensajeParaSocia | null;
      /** Autopilot la puede enviar en su próxima pasada sin preguntar. */
      saldraSola?: boolean;
    }
  | {
      variante: 'seguimiento';
      recomendacion: RecomendacionAPI;
      /** Días naturales desde `creadoEn` — `partirMasSituaciones` ya
       * garantiza que es ≥1 para todo lo que llega aquí como seguimiento. */
      diasAbierta: number;
    };

export function FilaSituacion(props: Props) {
  const { recomendacion: r } = props;
  const [porQueAbierto, setPorQueAbierto] = useState(false);

  if (props.variante === 'seguimiento') {
    return (
      <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
        <span aria-hidden className="mx-3 size-2 shrink-0 rounded-full bg-muted-foreground" />
        <p className="text-[13px] text-foreground">
          {r.titulo}. <span className="text-muted-foreground">
            Sin cambios claros desde la última revisión · abierto hace {props.diasAbierta} {props.diasAbierta === 1 ? 'día' : 'días'}.
          </span>
        </p>
      </div>
    );
  }

  const { mensaje, saldraSola, onAprobar, onYaContactada, onYaLoSe, procesando, tardando, whatsappHref, onWhatsapp } = props;
  const impacto = formatearImpacto(r.impacto, r.riesgo, r.tipo);
  const nivelSev = severidad(r.prioridad, r.riesgo, r.confianza.nivel);
  const especialista = ESPECIALISTA_INFO[r.especialista];
  const Icono = especialista?.icon ?? Lightbulb;
  // P2-5: cuando detectarConflictos (lib/decision/conflictos.ts) marca dos
  // recomendaciones de especialistas distintos que se contradicen, lo anota
  // en datosUsados.conflictoCon en vez de ocultar ninguna.
  const conflictoCon = typeof r.datosUsados.conflictoCon === 'string' ? r.datosUsados.conflictoCon : null;

  return (
    <div className="flex gap-3 px-4 py-4 sm:px-5">
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"><Icono size={16} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h4 className="text-[14px] font-semibold leading-snug text-foreground">{r.titulo}</h4>
          <SeveridadBadge nivel={nivelSev} />
          {saldraSola && <span className="rounded-full bg-muted px-2 py-0.5 text-[12px] font-semibold text-foreground">Autopilot puede enviarlo solo</span>}
        </div>

        <p className="text-[13px] leading-relaxed text-muted-foreground">{r.motivo}</p>

        {conflictoCon && (
          <p className="flex items-start gap-2 rounded-lg px-3 py-2 text-[12px] text-foreground" style={{ backgroundColor: 'color-mix(in srgb, var(--warning) 14%, var(--card))' }}>
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
            Puede chocar con otra recomendación: {conflictoCon}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted-foreground">
          {especialista && <span>{especialista.nombre}</span>}
          {impacto && <span><strong className="font-semibold tabular-nums text-foreground">{impacto.cifra}</strong> {impacto.etiqueta}</span>}
          <span className="inline-flex items-center gap-1"><Clock size={12} aria-hidden /> {r.tiempoEstimadoMin} min</span>
          <button
            type="button"
            onClick={() => setPorQueAbierto(v => !v)}
            className="zona-tactil inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-expanded={porQueAbierto}
          >
            {fraseConfianza(r.confianza.nivel)}
            <ChevronDown size={12} className={porQueAbierto ? 'rotate-180' : ''} aria-hidden />
          </button>
        </div>

        {porQueAbierto && r.confianza.evidencia.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2 text-[12px] text-muted-foreground">
            {r.confianza.evidencia.map((e, i) => <li key={i}>· {e}</li>)}
          </ul>
        )}

        {mensaje && (
          <details className="text-[12.5px]">
            <summary className="w-fit cursor-pointer rounded font-semibold text-foreground underline-offset-2 hover:underline">Ver el mensaje</summary>
            <div className="mt-2 rounded-lg border border-border bg-muted/50 px-3 py-2">
              <p className="font-semibold text-foreground">{mensaje.asunto}</p>
              <p className="mt-1 whitespace-pre-line text-muted-foreground">{mensaje.cuerpo}</p>
            </div>
          </details>
        )}

        {/* El botón principal dice lo que hace (cobrar, mandarle un mensaje o
            solo marcar): lo decide lib/decision/efecto-aprobar.ts, el mismo
            dueño que en el veredicto del día. */}
        <AccionesRecomendacion
          recomendacion={r}
          procesando={procesando}
          tardando={tardando}
          whatsappHref={whatsappHref}
          onWhatsapp={onWhatsapp}
          onAprobar={onAprobar}
          onYaContactada={onYaContactada}
          onYaLoSe={onYaLoSe}
        />
      </div>
    </div>
  );
}
