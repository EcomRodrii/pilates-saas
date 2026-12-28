import type { OpcionDeClase } from '@/lib/reservar/opciones-de-clase';
import { precioDeCuota } from '@/lib/student/como-se-paga';
import { euros } from '@/lib/student/formato';

const titulo = (o: OpcionDeClase) => (o.tipo === 'suelta' ? 'Solo esta clase' : o.tipo === 'prueba' ? 'Tu primera clase' : o.nombre);

const precio = (o: OpcionDeClase) =>
  o.agotada ? 'Completa' : o.gratis ? 'Gratis' : o.tipo === 'cuota' ? precioDeCuota(o.importe, o.meses ?? 1) : euros(o.importe);

/** Qué trae y cómo se cobra. De una cuota no se dicen sesiones: puede tener topes que aquí no viajan. */
function detalle(o: OpcionDeClase): string {
  if (o.agotada) return o.conEspera ? 'Ahora no quedan plazas. Puedes pedir aviso.' : 'Ahora no quedan plazas.';
  const partes =
    o.tipo === 'suelta' ? ['1 clase']
    : o.tipo === 'prueba' ? ['Solo una vez']
    : o.tipo === 'cuota' ? [`Se renueva sola: ${(o.meses ?? 1) > 1 ? `se cobra cada ${o.meses} meses` : 'se cobra cada mes'}`]
    : [
        `${o.sesiones} ${o.sesiones === 1 ? 'clase' : 'clases'}`,
        `${euros(o.precioPorClase)}/clase`,
        o.ahorroPct ? `ahorras un ${o.ahorroPct} %` : null,
        o.validezDias ? `caduca a los ${o.validezDias} días` : null,
      ];
  if (o.matricula) partes.push(`matrícula ${euros(o.matricula)}`);
  return partes.filter(Boolean).join(' · ');
}

/** Las formas de venir, una tarjeta por opción y siempre a la vista. Solo elige: ni cobra ni confirma. */
export function SelectorDeOpciones({ opciones, elegida, onElegir, ocupado = false }: {
  opciones: readonly OpcionDeClase[];
  elegida: string | null;
  onElegir: (planId: string) => void;
  ocupado?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="Cómo vienes a esta clase" className="reserva__chips opciones-pago" style={{ flexDirection: 'column' }}>
      {opciones.map((o) => (
        <label key={o.planId} className="reserva__chip" data-plan={o.planId} data-elegida={elegida === o.planId ? '' : undefined}
          style={{ width: '100%', minHeight: 56, padding: '10px 14px', borderRadius: 'var(--radius-card, 16px)', flexDirection: 'column', alignItems: 'stretch', gap: 2 }}>
          <input type="radio" name="opcion-clase" value={o.planId} checked={elegida === o.planId} disabled={ocupado}
            onChange={() => onElegir(o.planId)} />
          <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
            <span style={{ minWidth: 0, fontWeight: 800 }}>{titulo(o)}</span>
            <span className="reserva__chip-precio t-num" style={{ flexShrink: 0 }}>{precio(o)}</span>
          </span>
          <span className="t-meta">{detalle(o)}</span>
        </label>
      ))}
    </div>
  );
}
