'use client';

// Los recibos que se van a marcar cobrados de una vez, uno a uno: con varios, cada uno con su casilla. La usan el
// diálogo del método y el de «Cobrar varias», para que ningún botón marque un recibo que no se haya visto y podido quitar.

import { CifraPrivada } from '@/components/ui/cifra-privada';
import { formatEuro } from '@/lib/utils';

/** Un recibo de los que se van a marcar. `quien` solo cuando hay varias clientas mezcladas. */
export interface ReciboEnDialogo { id: string; concepto: string; importe: number; quien?: string }

export function ListaRecibosACobrar({ recibos, quitados, onAlternar, privada = false }: {
  recibos: ReciboEnDialogo[];
  quitados: ReadonlySet<string>;
  onAlternar: (id: string) => void;
  /** Difumina los importes en modo privacidad. El diálogo del método no: ahí hay que ver cuánto se marca. */
  privada?: boolean;
}) {
  const varios = recibos.length > 1;
  return (
    <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border bg-card text-sm">
      {recibos.map((r) => (
        <li key={r.id}>
          <label className="flex min-h-11 items-center gap-2.5 px-3 py-1.5">
            {varios && <input type="checkbox" checked={!quitados.has(r.id)} onChange={() => onAlternar(r.id)} className="size-4 shrink-0 accent-primary" />}
            <span className="min-w-0 flex-1">
              {r.quien && <span className="block font-medium text-foreground">{r.quien}</span>}
              <span className="block text-muted-foreground">{r.concepto}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">
              {privada ? <CifraPrivada inline>{formatEuro(r.importe)}</CifraPrivada> : formatEuro(r.importe)}
            </span>
          </label>
        </li>
      ))}
    </ul>
  );
}

/** Quita o vuelve a poner un recibo del conjunto de los quitados. */
export function alternarQuitado(quitados: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const s = new Set(quitados);
  if (!s.delete(id)) s.add(id);
  return s;
}
