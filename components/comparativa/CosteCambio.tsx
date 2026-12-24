'use client';

import { useState } from 'react';
import { ADDONS, LISTA_ADDONS, PLAN_INFO, precioMensual, type Addon } from '@/lib/billing/entitlements';

const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

export function CosteCambio({ competidor, limite }: { competidor: string; limite: number }) {
  const [reservas, setReservas] = useState('');
  const [factura, setFactura] = useState('');
  const [extras, setExtras] = useState<Addon[]>([]);
  const volumenValido = /^\d{1,7}$/.test(reservas);
  const importeValido = /^\d{1,7}([.,]\d{1,2})?$/.test(factura);
  const gratis = volumenValido && Number(reservas) <= limite;
  const base = precioMensual('BASE', extras);
  const estudio = base >= PLAN_INFO.ESTUDIO.precioMes;
  const cuota = gratis ? 0 : estudio ? PLAN_INFO.ESTUDIO.precioMes : base;
  const diferencia = Math.round(Number(factura.replace(',', '.')) * 100) - Math.round(cuota * 100);
  const plan = gratis ? 'Founding Studio gratis' : estudio ? PLAN_INFO.ESTUDIO.nombre : PLAN_INFO.BASE.nombre;

  return (
    <section className="cmp1-zona" id="coste-cambio" aria-labelledby="titulo-coste">
      <div className="cmp1-ancho">
        <h2 className="cmp1-h2" id="titulo-coste">¿Cuánto pagarías con Tentare?</h2>
        <p>Compara una sede con tu cuota mensual de {competidor}, IVA incluido. Excluye las comisiones de cobro y los gastos de alta.</p>
        <noscript>Activa JavaScript para calcular la diferencia o consulta los precios de la tabla.</noscript>
        <div className="coste-campos ph-no-capture" data-ph-no-capture="">
          <label>Reservas de los últimos 30 días
            <input inputMode="numeric" autoComplete="off" placeholder="Ej. 240" value={reservas}
              aria-invalid={!!reservas && !volumenValido} onChange={(e) => setReservas(e.target.value.trim())} />
            {reservas && !volumenValido && <small>Escribe un número entero de 0 a 9999999.</small>}
          </label>
          <label>Cuota actual al mes (€)
            <input inputMode="decimal" autoComplete="off" placeholder="Ej. 85,50" value={factura}
              aria-invalid={!!factura && !importeValido} onChange={(e) => setFactura(e.target.value.trim())} />
            {factura && !importeValido && <small>Usa hasta siete cifras y dos decimales, sin separador de miles.</small>}
          </label>
          <fieldset>
            <legend>¿Qué necesitas incluir?</legend>
            {LISTA_ADDONS.map((id) => (
              <label key={id}>
                <input type="checkbox" checked={extras.includes(id)} onChange={(e) => {
                  const activo = e.target.checked;
                  setExtras((prev) => activo ? [...prev, id] : prev.filter((a) => a !== id));
                }} />
                {ADDONS[id].nombre} {gratis ? '· incluido' : '· +' + ADDONS[id].precioMes + ' €/mes en Founding de pago'}
              </label>
            ))}
          </fieldset>
          <div className="coste-total" role="status" aria-atomic="true">
            {volumenValido && <strong>{plan} · {euros.format(cuota)}/mes</strong>}
            {volumenValido && importeValido && (
              <p>{diferencia === 0 ? 'La cuota mensual es la misma.' :
                euros.format(Math.abs(diferencia) / 100) + (diferencia > 0 ? ' menos' : ' más') + ' al mes con Tentare.'}</p>
            )}
          </div>
          {volumenValido && importeValido && <a className="cmp1-btn cmp1-btn--pri" href="/crear-estudio">Crear mi estudio</a>}
        </div>
        <p className="coste-nota">Hasta {limite} reservas en 30 días puedes usar el plan gratis. Se suman los estudios gratuitos del mismo titular. Por encima del límite se compara Founding Studio con los extras elegidos y Estudio, que los incluye. Es una estimación con ese volumen constante. Comprueba las condiciones de tu contrato antes de cambiar.</p>
      </div>
      <style>{`
        #coste-cambio { scroll-margin-top: 110px; line-height: 1.5; }
        .coste-campos { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; margin: 24px 0; }
        .coste-campos > label, .coste-campos legend { font-weight: 600; }
        .coste-campos > label input { display: block; width: 100%; padding: 12px; margin-top: 8px; border: 1px solid var(--w-texto-3); background: var(--w-papel); border-radius: 6px; font: inherit; }
        .coste-campos fieldset { grid-column: 1 / -1; min-width: 0; padding: 0; border: 0; }
        .coste-campos fieldset label { display: flex; gap: 10px; align-items: center; padding: 10px 0; cursor: pointer; }
        .coste-campos input[type=checkbox] { width: 20px; height: 20px; flex: none; accent-color: var(--w-olive); }
        .coste-campos a { justify-self: start; align-self: center; }
        .coste-total strong { font-size: 20px; }
        .coste-nota { font-size: 14px; color: var(--w-texto-2); }
        @media (max-width: 660px) { .coste-campos { grid-template-columns: minmax(0, 1fr); } }
        @media (scripting: none) { .coste-campos { display: none; } }
      `}</style>
    </section>
  );
}
