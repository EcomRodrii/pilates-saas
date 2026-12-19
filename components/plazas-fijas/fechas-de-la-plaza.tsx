'use client';

// Recepción, en la ficha del cliente: qué pasa con las próximas fechas de UNA clase fija (el grupo al que pertenece) y por qué falta
// alguna. Mismo planificador que la vista previa de la app y que el motor, así que el motivo que se lee aquí es el que de verdad lo
// explica. Pertenecer al grupo y ocupar sitio un día concreto son cosas distintas: que una fecha salga «sin plaza» no lo saca del grupo.

import { useState } from 'react';
import { previsualizarClaseFijaStaff } from '@/lib/api-client';
import { fechaCorta, resumenEnUnaLinea, type PlanClaseFija } from '@/lib/plazas-fijas-previsualizacion';

type Vista = { plan: PlanClaseFija; grupo: { ocupadas: number; tope: number | null } } | { error: string } | null;

export function FechasDeLaPlaza({ socioId, plazaId }: { socioId: string; plazaId: string }) {
  const [abierto, setAbierto] = useState(false);
  const [vista, setVista] = useState<Vista>(null);

  async function alternar() {
    const siguiente = !abierto;
    setAbierto(siguiente);
    if (!siguiente) return;
    setVista(null);
    const r = await previsualizarClaseFijaStaff(socioId, '', plazaId);
    setVista(r.ok ? { plan: r.plan, grupo: r.grupo } : { error: r.error });
  }

  return (
    <div className="mt-1.5" data-testid="fechas-de-la-plaza">
      <button type="button" onClick={() => void alternar()} aria-expanded={abierto} className="text-[11px] font-semibold text-primary underline underline-offset-2">
        {abierto ? 'Ocultar sus fechas' : 'Ver sus fechas y por qué falta alguna'}
      </button>
      {abierto && (
        <div className="mt-1.5 rounded-lg border border-border px-3 py-2 space-y-1">
          {vista === null && <p className="text-[11px] text-muted-foreground">Calculando…</p>}
          {vista && 'error' in vista && <p role="status" className="text-[11px] font-medium text-destructive">{vista.error}</p>}
          {vista && 'plan' in vista && (
            <>
              <p className="text-[11.5px] font-semibold">
                {resumenEnUnaLinea(vista.plan.resumen) || 'Sin clases programadas'}
                {vista.grupo.tope != null && <span className="font-normal text-muted-foreground"> · grupo: {vista.grupo.ocupadas + 1} de {vista.grupo.tope} plazas fijas</span>}
              </p>
              <ul className="space-y-0.5">
                {vista.plan.fechas.map(f => (
                  <li key={f.sesionId} data-estado={f.estado} data-motivo={f.motivo} className="text-[11.5px] flex gap-2">
                    <span className="font-semibold w-[74px] shrink-0">{fechaCorta(f.fecha)}</span>
                    <span className={f.estado === 'SIN_PLAZA' ? 'text-warning' : 'text-foreground'}>{f.texto}</span>
                  </li>
                ))}
              </ul>
              {vista.plan.avisoCuota && <p className="text-[11px] text-muted-foreground">{vista.plan.avisoCuota}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
