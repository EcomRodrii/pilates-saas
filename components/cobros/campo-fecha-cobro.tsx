'use client';

// «¿Cuándo te pagó?»: hoy por defecto; se cambia cuando el cobro se registra más tarde.

import { useId } from 'react';
import { fechaCobroMinima, fechaDeCobroPedida } from '@/lib/cobros/fecha-del-cobro';
import { formatFechaLarga, hoyEnEstudio } from '@/lib/utils';

/** El valor del campo: `''` = hoy. `pedida` es lo que se manda; `valida` = se puede cobrar con ella. */
export function leerFechaCobro(valor: string): { pedida: string | undefined; valida: boolean } {
  const pedida = fechaDeCobroPedida(valor, hoyEnEstudio());
  return { pedida: pedida ?? undefined, valida: pedida !== null };
}

export function CampoFechaCobro({ valor, onCambiar }: { valor: string; onCambiar: (valor: string) => void }) {
  const id = useId();
  const hoy = hoyEnEstudio();
  const { pedida, valida } = leerFechaCobro(valor);
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-semibold text-foreground">Fecha del cobro</label>
        <input
          id={id}
          type="date"
          value={valor || hoy}
          min={fechaCobroMinima(hoy)}
          max={hoy}
          onChange={e => onCambiar(e.target.value === hoy ? '' : e.target.value)}
          className="min-h-9 rounded-lg border border-border bg-background px-2 text-[13px] text-foreground"
        />
      </div>
      {!valida && <p className="mt-1.5 text-[12.5px] text-destructive" role="alert">Elige una fecha entre el {formatFechaLarga(fechaCobroMinima(hoy))} y hoy.</p>}
      {pedida && <p className="mt-1.5 text-[12.5px] text-muted-foreground">Queda cobrado el {formatFechaLarga(pedida)}. No se apunta en la caja de hoy y la factura, si se emite, lleva fecha de hoy.</p>}
    </div>
  );
}
