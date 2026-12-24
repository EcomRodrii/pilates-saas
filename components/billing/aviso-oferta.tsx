import { Gift } from 'lucide-react';
import { CONDICIONES_OFERTA, eurosConOferta, OFERTA_FIN_DE_ANO } from '@/lib/billing/oferta-fin-de-ano';
import { euros } from '@/lib/billing/intervalo-ui';

/** La oferta, encima del botón de pagar: lo que se paga, lo que costaba y las condiciones enteras. */
export function AvisoOferta({ importe, cada }: { importe: number; cada: 'mes' | 'año' }) {
  return (
    <div data-oferta-fin-de-ano className="mb-4 rounded-xl border border-border bg-card px-4 py-3.5">
      <p className="flex items-start gap-2 text-[14px] font-semibold text-foreground">
        <Gift size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          {OFERTA_FIN_DE_ANO.nombre}: {OFERTA_FIN_DE_ANO.porcentaje} % de por vida. Pagas <span className="tabular-nums">{eurosConOferta(importe)} €</span> al {cada} en
          vez de <span className="tabular-nums">{euros(importe)} €</span>, IVA incluido.
        </span>
      </p>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground text-pretty">{CONDICIONES_OFERTA}</p>
    </div>
  );
}
