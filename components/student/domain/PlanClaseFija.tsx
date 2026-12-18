'use client';

import { fechaCorta, resumenEnUnaLinea, type EstadoFecha, type PlanClaseFija } from '@/lib/plazas-fijas-previsualizacion';
import { TEXTOS_PLAZA_FIJA as T } from '@/lib/student/plaza-fija-textos';

// «Qué pasa con tus próximas fechas»: antes de pedir la clase fija, qué fechas quedan confirmadas, cuáles pendientes de que el
// estudio decida y cuáles sin plaza, con el motivo. Solo pinta lo que calcula el servidor (`planificarClaseFija`): no decide nada
// y nunca habla de cobros —una fecha fuera de la cuota no se reserva ni se cobra—.
const ETIQUETA: Record<EstadoFecha, string> = { CONFIRMADA: T.planConfirmada, PENDIENTE: T.planPendiente, SIN_PLAZA: T.planSinPlaza };
const COLOR: Record<EstadoFecha, string> = {
  CONFIRMADA: 'var(--success, #1b7f4b)', PENDIENTE: 'var(--warning, #a15c00)', SIN_PLAZA: 'var(--muted-foreground)',
};

export function PlanClaseFijaVista({ plan }: { plan: PlanClaseFija }) {
  if (plan.fechas.length === 0) {
    return <p className="t-meta" data-testid="plan-clase-fija-vacio" style={{ margin: 0 }}>Aún no hay clases programadas en este horario.</p>;
  }
  return (
    <section data-testid="plan-clase-fija" aria-label={T.planTitulo} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p className="t-label" style={{ margin: 0 }}>{T.planTitulo} · <span data-testid="plan-resumen">{resumenEnUnaLinea(plan.resumen)}</span></p>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {plan.fechas.map((f) => (
          <li key={f.sesionId} data-testid="plan-fecha" data-estado={f.estado} data-motivo={f.motivo} style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
            <span style={{ fontWeight: 700, minWidth: 74, fontSize: 'var(--t-small)' }}>{fechaCorta(f.fecha)}</span>
            <span style={{ fontSize: 'var(--t-small)', flex: 1 }}>
              <strong style={{ color: COLOR[f.estado] }}>{ETIQUETA[f.estado]}</strong>
              {' · '}<span style={{ color: 'var(--muted-foreground)' }}>{f.texto}</span>
            </span>
          </li>
        ))}
      </ul>
      {plan.avisoCuota && <p className="t-meta" data-testid="plan-aviso-cuota" style={{ margin: 0 }}>{plan.avisoCuota}</p>}
      <p className="t-meta" style={{ margin: 0 }}>{T.planNota}</p>
    </section>
  );
}
