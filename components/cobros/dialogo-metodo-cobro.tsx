'use client';

// ─────────────────────────────────────────────────────────────────────────────
// «¿Cómo lo has cobrado?» — el único camino para marcar un recibo como cobrado
// a mano.
//
// ⚠️ POR QUÉ ES COMÚN. Había tres botones «Cobrar»: el del panel de Cobros
// preguntaba el método; los de la ficha de la clienta y del dashboard llamaban
// a `marcarCobrado(id)` a pelo. Un clic y 120 € pasaban a COBRADO sin decir si
// fue efectivo, tarjeta o Bizum — con lo que el cierre de caja no cuadra — y
// sin ninguna confirmación que parara un clic por error. Lo vio una propietaria
// probando la app (evaluación del 13-sep). Con un solo componente, los tres
// sitios preguntan lo mismo y no pueden volver a divergir.
// ─────────────────────────────────────────────────────────────────────────────

import { AvisoDatosFactura } from '@/components/clientas/datos-factura';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { Banknote, CreditCard, Landmark, Smartphone } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { MetodoCobro } from '@/lib/types';
import { seleccionDeRecibos } from '@/lib/cobros/por-marcar';
import { formatEuro } from '@/lib/utils';
import { alternarQuitado, ListaRecibosACobrar, type ReciboEnDialogo } from './lista-recibos-a-cobrar';
import { CampoFechaCobro, leerFechaCobro } from './campo-fecha-cobro';

const METODOS: { metodo: MetodoCobro; etiqueta: string; Icono: typeof Banknote }[] = [
  { metodo: 'EFECTIVO', etiqueta: 'Efectivo', Icono: Banknote },
  { metodo: 'TARJETA', etiqueta: 'Tarjeta', Icono: CreditCard },
  { metodo: 'BIZUM', etiqueta: 'Bizum', Icono: Smartphone },
  { metodo: 'TRANSFERENCIA', etiqueta: 'Transferencia', Icono: Landmark },
];

export function DialogoMetodoCobro({
  abierto,
  detalle,
  onElegir,
  onCerrar,
  titulo = '¿Cómo lo has cobrado?',
  sinEspecificar = true,
  recibos,
  conFecha = true,
  reciboId,
}: {
  /** El recibo que se cobra, cuando no se pasa `recibos`: para avisar si su factura va a esperar. */
  reciboId?: string | null;
  abierto: boolean;
  /** Quién y cuánto, para que se vea qué se está marcando: «Laura — 120,00 €». Con `recibos`, solo quién. */
  detalle: ReactNode;
  /**
   * `undefined` = «sin especificar», elegido a propósito. `reciboIds`: los que han quedado marcados de `recibos`.
   * `fechaCobro`: el día en que se cobró si no es hoy. Quien llama con `conFecha` TIENE que mandarla.
   */
  onElegir: (metodo: MetodoCobro | undefined, reciboIds: string[], fechaCobro?: string) => void;
  /** `false`: no es un cobro (p. ej. «Le he devuelto el dinero»), no se pregunta la fecha. */
  conFecha?: boolean;
  /** Al cobrar varios: se enseñan uno a uno, con su importe, y se puede quitar el que no se haya cobrado. */
  recibos?: ReciboEnDialogo[];
  onCerrar: () => void;
  /** La pregunta. «Le he devuelto el dinero» pregunta cómo salió el dinero. */
  titulo?: string;
  /**
   * ¿Se puede elegir «sin especificar»? En una devolución no: por dónde salió el
   * dinero decide si se apunta en la caja, y puede no ser por donde entró.
   */
  sinEspecificar?: boolean;
}) {
  const [quitados, setQuitados] = useState<ReadonlySet<string>>(new Set());
  const [fecha, setFecha] = useState('');
  const { pedida, valida } = leerFechaCobro(fecha);
  const { ids, total } = seleccionDeRecibos(recibos ?? [], quitados);
  const varios = (recibos?.length ?? 0) > 1;
  const nada = (!!recibos && ids.length === 0) || (conFecha && !valida);
  // La próxima vez que se abra vuelve a salir todo marcado y con la fecha de hoy.
  const limpiar = () => { setQuitados(new Set()); setFecha(''); };
  const cerrar = () => { limpiar(); onCerrar(); };
  const elegir = (metodo: MetodoCobro | undefined) => { limpiar(); onElegir(metodo, ids, conFecha ? pedida : undefined); };
  const alternar = (id: string) => setQuitados((q) => alternarQuitado(q, id));
  return (
    <Dialog open={abierto} onOpenChange={(open) => { if (!open) cerrar(); }}>
      <DialogContent className="max-w-xs">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-foreground">{titulo}</DialogTitle>
          <div className="text-sm text-muted-foreground">{detalle}</div>
        </DialogHeader>
        {recibos && (
          <div className="text-sm">
            <ListaRecibosACobrar recibos={recibos} quitados={quitados} onAlternar={alternar} />
            {varios && (
              <p className="mt-2 flex items-baseline justify-between gap-2 text-muted-foreground" aria-live="polite">
                <span>{ids.length === 0 ? 'Marca al menos un recibo' : `${ids.length === 1 ? 'Se marca' : 'Se marcan'} ${ids.length} de ${recibos.length}. Quita el que no hayas cobrado.`}</span>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">{formatEuro(total)}</span>
              </p>
            )}
          </div>
        )}
        {conFecha && <AvisoDatosFactura reciboIds={recibos ? ids : reciboId ? [reciboId] : []} />}
        {conFecha && <CampoFechaCobro valor={fecha} onCambiar={setFecha} />}
        <div className="mt-2 grid grid-cols-2 gap-2">
          {METODOS.map(({ metodo, etiqueta, Icono }) => (
            <button
              key={metodo}
              type="button"
              onClick={() => elegir(metodo)}
              disabled={nada}
              className="flex flex-col items-center gap-1 rounded-lg border border-border px-3 py-2.5 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
            >
              <Icono size={16} className="text-muted-foreground" aria-hidden />
              {etiqueta}
            </button>
          ))}
        </div>
        {sinEspecificar && (
          <button
            type="button"
            onClick={() => elegir(undefined)}
            disabled={nada}
            className="mt-3 w-full text-xs text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
          >
            Marcar cobrado sin especificar
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Botón «Cobrar» que pregunta el método antes de marcar nada. `onCobrar` recibe
 * el método elegido; el botón no marca nada si se cierra el diálogo.
 */
export function BotonCobrarConMetodo({
  detalle,
  onCobrar,
  className,
  style,
  children = 'Cobrar',
  sinEspecificar = true,
  recibos,
}: {
  detalle: ReactNode;
  onCobrar: (metodo: MetodoCobro | undefined, reciboIds: string[], fechaCobro?: string) => void | Promise<void>;
  /** Ver `DialogoMetodoCobro`. */
  recibos?: ReciboEnDialogo[];
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  /** `false`: hay que decir cómo se cobró (p. ej. al cobrar todo lo pendiente del estudio). */
  sinEspecificar?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        disabled={cobrando}
        className={className}
        style={style}
      >
        {cobrando ? 'Cobrando…' : children}
      </button>
      <DialogoMetodoCobro
        abierto={abierto}
        detalle={detalle}
        sinEspecificar={sinEspecificar}
        recibos={recibos}
        onCerrar={() => setAbierto(false)}
        onElegir={(metodo, ids, fecha) => {
          setAbierto(false);
          setCobrando(true);
          void Promise.resolve(onCobrar(metodo, ids, fecha)).finally(() => setCobrando(false));
        }}
      />
    </>
  );
}
