'use client';

// Las dos preguntas de Cobros —quién me debe y cuánto he cobrado—, calculadas en un sitio: la línea de la cabecera en el
// ordenador y las dos cifras que se tocan en el teléfono.

import { useMemo } from 'react';
import { CifraPrivada } from '@/components/ui/cifra-privada';
import { aCentimos, importeEnCurso } from '@/lib/billing/situacion-recibo';
import { agruparDeudas } from '@/lib/cobros/deudas';
import { cobradoEnTramo, mismoTramoAnterior, textoDeLaComparacion, tramoVisible } from '@/lib/cobros/lo-cobrado';
import { useStudio } from '@/lib/studio-context';
import { cn, formatEuro } from '@/lib/utils';
import type { DatosCobros } from './use-datos-cobros';

export function useResumenCobros(datos: DatosCobros) {
  const { recibos } = useStudio();
  return useMemo(() => {
    const grupos = agruparDeudas(recibos, id => !!datos.socioDe(id));
    const enElBanco = aCentimos(recibos.reduce((t, x) => t + importeEnCurso(x), 0));
    const mes = tramoVisible('MES', datos.hoy, datos.hoy)!;
    const anterior = mismoTramoAnterior('MES', mes);
    const cobrado = cobradoEnTramo(recibos, mes).neto;
    return {
      deben: aCentimos(grupos.reduce((t, g) => t + g.total, 0)),
      clientas: grupos.length,
      enElBanco,
      cobrado,
      diferencia: anterior ? Math.round((cobrado - cobradoEnTramo(recibos, anterior).neto) * 100) / 100 : null,
      comparacion: textoDeLaComparacion('MES', mes, datos.hoy),
      nombreMes: new Date(`${datos.hoy}T12:00:00Z`).toLocaleDateString('es-ES', { month: 'long', timeZone: 'UTC' }),
    };
  }, [recibos, datos]);
}

/** En el teléfono: pendiente y cobrado, grandes; tocar una enseña su lista. */
export function ResumenCobrosMovil({ datos, activa, onVer }: { datos: DatosCobros; activa: string; onVer: (tab: 'deudas' | 'cobrado') => void }) {
  const r = useResumenCobros(datos);
  const tarjeta = (tab: 'deudas' | 'cobrado') => cn(
    'flex min-h-20 min-w-0 flex-col items-start gap-0.5 rounded-xl border bg-card px-3 py-2.5 text-left',
    activa === tab ? 'border-foreground' : 'border-border',
  );
  return (
    <div data-testid="linea-resumen-cobros" data-tour="cobros-resumen">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={tarjeta('deudas')} aria-pressed={activa === 'deudas'} onClick={() => onVer('deudas')}>
          <span className="text-[13px] text-muted-foreground">Te deben </span>
          <b className="max-w-full truncate text-[21px] font-semibold tabular-nums text-foreground"><CifraPrivada inline>{formatEuro(r.deben)}</CifraPrivada></b>
          <span className="text-[12.5px] text-muted-foreground">{r.clientas} {r.clientas === 1 ? 'cliente' : 'clientes'}</span>
        </button>
        <button type="button" className={tarjeta('cobrado')} aria-pressed={activa === 'cobrado'} onClick={() => onVer('cobrado')}>
          <span className="text-[13px] text-muted-foreground">Cobrado en {r.nombreMes} </span>
          <b className="max-w-full truncate text-[21px] font-semibold tabular-nums text-foreground"><CifraPrivada inline>{formatEuro(r.cobrado)}</CifraPrivada></b>
          {r.diferencia != null && r.comparacion && (
            <span className="text-[12.5px] leading-snug text-muted-foreground">
              <CifraPrivada inline>{`${r.diferencia >= 0 ? '+' : '−'}${formatEuro(Math.abs(r.diferencia))}`}</CifraPrivada> que {r.comparacion}
            </span>
          )}
        </button>
      </div>
      {r.enElBanco > 0 && <p className="mt-1.5 text-[12.5px] text-muted-foreground"><CifraPrivada inline>{formatEuro(r.enElBanco)}</CifraPrivada> en el banco, sin confirmar</p>}
    </div>
  );
}
