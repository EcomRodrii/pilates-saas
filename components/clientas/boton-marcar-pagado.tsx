'use client';

// «Marcar pagado» en la fila de Clientes: buscar a la clienta y apuntar su cobro sin abrir la ficha.
// Cobra lo que ya tocaba pagar (vencido hasta hoy, o un cobro fallido), pregunta cómo, y va por el mismo camino que
// la ficha (`cobrarRecibosDeUnaClienta` → servidor). Sin nada que pagar, no pinta nada.

import { useState } from 'react';
import { Check } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { DialogoMetodoCobro } from '@/components/cobros/dialogo-metodo-cobro';
import { esCobroConfirmado, resumenDeLote, textoLoteCobrado } from '@/lib/cobros/marcar-cobrado';
import { recibosPorMarcar } from '@/lib/cobros/por-marcar';
import { euros } from '@/lib/clientas/euros';
import { cn } from '@/lib/utils';
import type { MetodoCobro } from '@/lib/types';

export function BotonMarcarPagado({ socioId, nombre, hoyISO, onError, className, reciboIds, sinNada = null }: {
  socioId: string;
  nombre: string;
  hoyISO: string;
  /** Solo cuando hay algo que contar: no se ha cobrado, o falta la factura o el plan. */
  onError: (texto: string) => void;
  className?: string;
  /** Limita lo que se marca a estos recibos (la vista de un mes). */
  reciboIds?: string[];
  /** Qué enseñar cuando no hay nada que marcar todavía. */
  sinNada?: React.ReactNode;
}) {
  const { recibos, cobrarRecibosDeUnaClienta } = useStudio();
  const [abierto, setAbierto] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const suyos = recibosPorMarcar(recibos, socioId, hoyISO).filter((r) => !reciboIds || reciboIds.includes(r.id));
  if (suyos.length === 0) return sinNada;
  const total = suyos.reduce((t, r) => t + r.importe, 0);

  async function cobrar(metodo: MetodoCobro) {
    setCobrando(true);
    const desenlaces = await cobrarRecibosDeUnaClienta(suyos.map((r) => r.id), metodo);
    setCobrando(false);
    const mal = desenlaces.find((d) => !esCobroConfirmado(d));
    const resumen = resumenDeLote(desenlaces);
    if (mal) {
      // Parcial con un plan sin entregar (o entregándose solo) entre los cobrados: el resumen lo dice.
      const queda = resumen.sinRenovar || resumen.renovacionEnCurso || resumen.sinFactura;
      onError(`${nombre}: ${queda && !resumen.ok ? resumen.error : (mal.error ?? 'no se ha podido marcar el cobro.')}`);
      return;
    }
    if (resumen.sinFactura || resumen.sinRenovar || resumen.renovacionEnCurso) onError(`${nombre}: ${textoLoteCobrado(resumen)}`);
  }

  return (
    <span onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        disabled={cobrando}
        aria-label={`Marcar pagado a ${nombre}`}
        className={cn('zona-tactil inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-success/10 px-2.5 py-1 text-[12px] font-semibold text-success hover:bg-success/15 disabled:opacity-50', className)}
      >
        <Check size={13} aria-hidden />{cobrando ? 'Guardando…' : 'Marcar pagado'}
      </button>
      <DialogoMetodoCobro
        abierto={abierto}
        titulo="¿Cómo ha pagado?"
        sinEspecificar={false}
        detalle={
          <>
            {nombre} — <span className="font-semibold text-foreground">{euros(total)}</span>
            {suyos.map((r) => <span key={r.id} className="block">{r.concepto}</span>)}
          </>
        }
        onCerrar={() => setAbierto(false)}
        onElegir={(metodo) => { setAbierto(false); if (metodo) void cobrar(metodo); }}
      />
    </span>
  );
}
