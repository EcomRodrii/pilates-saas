'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { usePortalHref } from '@/components/student/contexto';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import type { ComoVienesVista } from '@/lib/student/como-vienes';
import { Icono } from '@/components/student/ui/Icono';
import { CARA } from '@/components/student/domain/BookingSummary';

const ESTILO_ENLACE = { fontSize: 'var(--t-small)', fontWeight: 800, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 2 } as const;

/**
 * «Cómo vienes» (P02): con SUS datos, con qué viene a esta clase. La cara (icono y fondo) es la MISMA que la de la hoja
 * para el mismo tono (`CARA`), así que un muro se ve como un muro aquí y allí. Solo informa: no vende ni cobra.
 */
export function ComoVienes({ vista, claseId, onVerOpciones, children }: {
  vista: ComoVienesVista | null;
  /** Lo que va DENTRO de la tarjeta, debajo (con bono: «Reservar las próximas»). Una tarjeta del bono, no dos. */
  children?: ReactNode;
  /** La clase de la ficha: la tienda se abre con sus opciones (`/comprar?para=`) y vuelve aquí tras comprar. */
  claseId?: string;
  /** Las opciones se abren AQUÍ (una hoja sobre la ficha) en vez de ir a la tienda. Sin él, el enlace de siempre. */
  onVerOpciones?: () => void;
}) {
  const href = usePortalHref();
  if (!vista) return null;
  const cara = CARA[vista.tono];
  const enlace = vista.enlace;
  return (
    <section className="card" data-testid="como-vienes" data-caso={vista.caso} aria-label="Cómo vienes" style={{ padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <span aria-hidden className={'note note--simbolo ' + cara.clase} style={{ padding: 0, background: 'transparent', border: 'none', flexShrink: 0 }}>
        <span className="note-simbolo"><span style={{ display: 'flex' }}><Icono nombre={cara.icono} tamano={14} grosor={2} /></span></span>
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p className="t-card-title" style={{ margin: 0 }}>{vista.titulo}</p>
        {vista.detalle && <p className="t-meta" style={{ margin: '2px 0 0' }}>{vista.detalle}</p>}
      </div>
      {enlace && (enlace.destino === 'tienda' && onVerOpciones ? (
        <button type="button" onClick={onVerOpciones} aria-haspopup="dialog" className="tap no-shrink"
          style={{ ...ESTILO_ENLACE, border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>
          {enlace.texto}
          <Icono nombre="chevron-derecha" tamano={16} />
        </button>
      ) : (
        <Link
          href={enlace.destino === 'bono'
            ? href(`/bonos/${enlace.bonoId}`)
            : claseId ? `${href('/comprar')}?para=${encodeURIComponent(claseId)}` : href('/comprar')}
          transitionTypes={enlace.destino === 'bono' ? TRANSICION_ADELANTE : undefined}
          className="tap no-shrink"
          style={ESTILO_ENLACE}
        >
          {enlace.texto}
          <Icono nombre="chevron-derecha" tamano={16} />
        </Link>
      ))}
      </div>
      {children}
    </section>
  );
}
