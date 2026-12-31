'use client';

// «Mes a mes»: la cuota de cada cliente en el mes elegido, pagada o no, y marcarla de un toque. Cada mes empieza solo.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CalendarDays, Check, ChevronDown } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { BotonMarcarPagado } from '@/components/clientas/boton-marcar-pagado';
import { cuotasDelMes, mesDeLaCuota } from '@/lib/cobros/cuotas-del-mes';
import { Chips, HojaElegir, Mosaico, Seccion, Sello, Tarjeta, Vacio } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { cn, formatEuro } from '@/lib/utils';

const nombreDelMes = (mes: string) => {
  const t = new Date(`${mes}-01T12:00:00Z`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function CuotasDelMes({ hoy, onError }: { hoy: string; onError: (texto: string) => void }) {
  const { studio, socios, recibos, suscripciones, planesTarifa } = useStudio();
  const mesActual = hoy.slice(0, 7);
  const alineadoDia1 = studio?.cobroDia1Activo === true;
  const [mes, setMes] = useState(mesActual);
  const [soloPendientes, setSoloPendientes] = useState(false);
  const formaMovil = usePanelMovil();
  const [eligiendo, setEligiendo] = useState(false);

  const meses = useMemo(() => {
    const todos = new Set([mesActual]);
    for (const r of recibos) {
      const m = r.suscripcionId ? mesDeLaCuota(r, alineadoDia1) : null;
      if (m) todos.add(m);
    }
    return [...todos].sort().reverse().slice(0, 12);
  }, [recibos, alineadoDia1, mesActual]);

  const filas = useMemo(() => {
    const nombres = new Map(socios.map((s) => [s.id, `${s.nombre} ${s.apellidos ?? ''}`.trim()]));
    return cuotasDelMes({ mes, mesActual, alineadoDia1, recibos, suscripciones, planes: planesTarifa })
      .flatMap((f) => (nombres.has(f.socioId) ? [{ ...f, nombre: nombres.get(f.socioId)! }] : []))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [socios, mes, mesActual, alineadoDia1, recibos, suscripciones, planesTarifa]);

  const pagadas = filas.filter((f) => f.estado === 'PAGADA').length;
  const pendientes = filas.filter((f) => f.estado === 'PENDIENTE').length;
  const visibles = soloPendientes ? filas.filter((f) => f.estado === 'PENDIENTE') : filas;

  if (formaMovil) {
    const donde = meses.indexOf(mes);
    return (
      <section aria-label="Cuotas mes a mes">
        <button type="button" className="mv-selector" onClick={() => setEligiendo(true)} aria-haspopup="dialog" aria-label={`Mes: ${nombreDelMes(mes)}`}><CalendarDays size={18} aria-hidden /><b>{nombreDelMes(mes)}</b><ChevronDown size={18} aria-hidden /></button>
        <Chips etiqueta="Filtrar" chips={[{ id: 'TODAS', texto: 'Todas' }, { id: 'PENDIENTES', texto: 'Sin pagar', n: pendientes }]} activo={soloPendientes ? 'PENDIENTES' : 'TODAS'} alElegir={(id) => setSoloPendientes(id === 'PENDIENTES')} />
        <Seccion titulo={`${pagadas} pagadas · ${pendientes} sin pagar`} />
        <div className="mv-lista-tarjeta">
        {visibles.length === 0 ? <Vacio titulo={soloPendientes ? 'Todas pagadas' : 'Sin cuotas'}>{soloPendientes ? 'Nadie tiene la cuota de este mes sin pagar.' : 'Ninguna cuota mensual en este mes.'}</Vacio> : (
          <Tarjeta rayas>
          {visibles.map((f) => (
          <div key={f.socioId} className="mv-fila mv-cuota">
            <Mosaico nombre={f.nombre} />
            <span className="mv-texto">
              <b><Link href={`/clientas/${f.socioId}`} className="mv-cubre">{f.nombre}</Link></b>
              <span className="mv-datos"><span>{f.estado === 'SIN_RECIBO' ? 'Sin recibo este mes' : <span className="mv-cuota-importe">{formatEuro(f.importe)}</span>}</span></span>
            </span>
            {f.estado === 'PAGADA' && <Sello tono="verde">Pagada</Sello>}
            {f.estado === 'PENDIENTE' && (
              <span className="mv-encima">
                <BotonMarcarPagado socioId={f.socioId} nombre={f.nombre} hoyISO={hoy} onError={onError} reciboIds={f.recibos.map((r) => r.id)} sinNada={<Sello tono="amarillo">Sin pagar</Sello>} />
              </span>
            )}
          </div>
          ))}
          </Tarjeta>
        )}
        </div>
        <HojaElegir abierta={eligiendo} titulo="Mes" opciones={meses.map((m) => ({ id: m, texto: nombreDelMes(m) }))} valor={meses[donde] ?? mes} alElegir={setMes} alCerrar={() => setEligiendo(false)} />
      </section>
    );
  }

  return (
    <section aria-label="Cuotas mes a mes" className="rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
        <select
          value={mes} onChange={(e) => setMes(e.target.value)} aria-label="Mes"
          className="h-9 rounded-lg border border-border bg-card px-2.5 text-[13px] font-semibold"
        >
          {meses.map((m) => <option key={m} value={m}>{nombreDelMes(m)}</option>)}
        </select>
        <p className="text-[13px] text-muted-foreground">{pagadas} pagadas · {pendientes} sin pagar</p>
        <label className="zona-tactil ml-auto inline-flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={soloPendientes} onChange={(e) => setSoloPendientes(e.target.checked)} />
          Solo sin pagar
        </label>
      </div>
      {visibles.length === 0 ? (
        <p className="p-6 text-center text-[13px] text-muted-foreground">
          {soloPendientes ? 'Nadie tiene la cuota de este mes sin pagar.' : 'Ninguna cuota mensual en este mes.'}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {visibles.map((f) => (
            <li key={f.socioId} className="flex items-center gap-3 px-4 py-2.5">
              <span
                aria-hidden
                className={cn('flex size-5 shrink-0 items-center justify-center rounded-md border', f.estado === 'PAGADA' ? 'border-success bg-success/15 text-success' : 'border-border')}
              >
                {f.estado === 'PAGADA' && <Check size={13} />}
              </span>
              <Link href={`/clientas/${f.socioId}`} className="min-w-0 flex-1 truncate text-[13px] font-medium hover:underline">{f.nombre}</Link>
              {f.estado !== 'SIN_RECIBO' && <span className="text-[13px] tabular-nums">{formatEuro(f.importe)}</span>}
              <span className="flex w-32 shrink-0 justify-end">
                {f.estado === 'PAGADA' && <span className="text-[12px] font-semibold text-success">Pagada</span>}
                {f.estado === 'SIN_RECIBO' && <span className="text-[12px] text-muted-foreground">Sin recibo este mes</span>}
                {f.estado === 'PENDIENTE' && (
                  <BotonMarcarPagado
                    socioId={f.socioId} nombre={f.nombre} hoyISO={hoy} onError={onError}
                    reciboIds={f.recibos.map((r) => r.id)}
                    sinNada={<span className="text-[12px] text-muted-foreground">Sin pagar</span>}
                  />
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
