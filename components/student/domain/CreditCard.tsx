'use client';
import Link from 'next/link';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import { usePortalHref } from '@/components/student/contexto';
import type { Bono } from '@/lib/student/tipos';
import { hoyISO } from '@/lib/student/formato';
import { saldoBono, textoCaduca } from '@/lib/student/saldo-bono';
import { Badge } from '@/components/student/ui/Badge';
import { AnilloBono } from '@/components/student/domain/TarjetaBono';
import { RepartoBono } from '@/components/student/domain/SemanaCuota';
// ⚠️ Los enlaces del paquete son absolutos ('/reservar/…') porque allí la app
// es la única del proyecto. Aquí cuelgan del slug del estudio, así que pasan
// por `usePortalHref()`: dejarlos absolutos mandaría a la alumna a la landing
// de Tentare o al panel.
/** Tarjeta de un bono o cuota: nombre, estado, el anillo de lo que queda y la caducidad. */
export function CreditCard({ bono }: { bono: Bono }) {
  const href = usePortalHref();
  // Un plan ilimitado llega con `creditosTotales: Infinity` (el diseño no
  // tiene ese concepto). Restar daba «Infinity», dividir daba NaN, y la socia
  // veía «Infinity de Infinity sesiones» con la barra en `width: NaN%`.
  // ⚠️ «de M» y la barra salen de `saldoBono`: con el saldo real (`max(plan, restantes)`), un bono renovado de 8 con 11
  // diría «de 11 sesiones». Sin un «de» verdadero no se escribe, y el anillo va contra las sesiones de SU plan.
  const { quedan, de, ilimitado } = saldoBono(bono);
  const base = bono.sesionesDelPlan && bono.sesionesDelPlan > 0 ? bono.sesionesDelPlan : bono.creditosTotales;
  const pct = base > 0 ? quedan / base : 0;
  const tono = bono.estado === 'activo' ? (!ilimitado && quedan <= 1 ? 'few' : 'ok') : 'neutral';
  const etiqueta = bono.empiezaEl ? `Empieza el ${bono.empiezaEl.slice(8, 10)}/${bono.empiezaEl.slice(5, 7)}` : bono.estado === 'activo' ? (!ilimitado && quedan === 0 ? 'Sin sesiones' : 'Activo')
    : bono.estado === 'agotado' ? 'Agotado'
      : bono.estado === 'pausado' ? 'En pausa'
        : bono.estado === 'cancelado' ? 'Cancelado' : 'Expirado';
  const caduca = textoCaduca(bono, hoyISO());
  return (
    <Link href={href('/bonos/' + bono.id)} transitionTypes={TRANSICION_ADELANTE} className="card card--tap" style={{ display: 'block', padding: '15px 17px', opacity: bono.estado === 'activo' ? 1 : .7 }}>
      <div className="row row--between" style={{ ['--gap' as string]: '10px', alignItems: 'center' }}>
        <p className="t-card-title" style={{ margin: 0 }}>{bono.nombre}</p>
        <Badge tone={tono}>{etiqueta}</Badge>
      </div>
      {bono.bolsas ? (
        <div className="stack" style={{ ['--gap' as string]: '12px', marginTop: 10 }}>
          <RepartoBono bolsas={bono.bolsas} />
          {caduca && <p className="t-meta t-num">{caduca}</p>}
        </div>
      ) : <div className="row" style={{ ['--gap' as string]: '14px', alignItems: 'center', marginTop: 10 }}>
        {/* El color sale del MISMO cálculo que la etiqueta (con `--warning` si queda poco, nunca el verde de «ha ido
            bien»), y lo que ya no se puede gastar, apagado. */}
        {!ilimitado && (
          <span style={{ position: 'relative', width: 112, height: 112, flexShrink: 0 }}>
            <AnilloBono pct={pct} color={tono === 'few' ? 'var(--warning)' : tono === 'neutral' ? 'var(--border-strong)' : 'var(--accent)'} />
            <span className="t-display t-num" data-testid="bono-restantes" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{quedan}</span>
          </span>
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          {ilimitado ? (
            <p className="t-card-title">Sin máximo semanal</p>
          ) : (
            <>
              {/* ⚠️ «Te quedan», y no la cifra suelta junto a «de 8»: «5 de 8» se lee «llevo 5 hechas», justo al revés
                  (`student-bono-detalle.spec.ts`). */}
              <p className="t-label">Te quedan</p>
              {de != null && <p className="t-meta" style={{ marginTop: 2 }}>de {de} {de === 1 ? 'sesión' : 'sesiones'}</p>}
            </>
          )}
          {caduca && <p className="t-meta t-num" style={{ marginTop: 4 }}>{caduca}</p>}
        </div>
      </div>}
    </Link>
  );
}
