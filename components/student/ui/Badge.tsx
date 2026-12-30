import { Check } from 'lucide-react';
import type { Disponibilidad } from '@/lib/student/tipos';
const MAP: Record<Disponibilidad, { cls: string; txt: (libres: number, total: number) => string; pulse?: boolean }> = {
  // «3/10 ocupadas» (fundador, 10-dic-2026): así sabe cuánta gente va y cuántos sitios quedan. El tono avisa de que
  // quedan pocos.
  disponible: { cls: 'badge--ok', txt: (n, t) => `${t - n}/${t} ocupadas` },
  pocas: { cls: 'badge--few', txt: (n, t) => `${t - n}/${t} ocupadas` },
  completa: { cls: 'badge--full', txt: () => 'Completa · lista' },
  'no-disponible': { cls: 'badge--neutral', txt: () => 'Completa' },
  'lista-espera': { cls: 'badge--wait', txt: () => 'En lista de espera' },
  'por-aprobar': { cls: 'badge--wait', txt: () => 'Pendiente de confirmar' },
  reservada: { cls: 'badge--booked', txt: () => 'Reservada' },
};
export function AvailabilityBadge({ estado, plazas, total }: { estado: Disponibilidad; plazas: number; total: number }) {
  const m = MAP[estado];
  // La última plaza, en el tono de «completa» (en rojo): es la que se va primero.
  const cls = estado === 'pocas' && plazas === 1 ? 'badge--ultima' : m.cls;
  return <span className={'badge ' + cls}>{m.pulse && <span aria-hidden style={{ width: 6, height: 6, borderRadius: 99, background: 'currentColor', animation: 'apPulse 2.2s infinite' }} />}{estado === 'reservada' && <Check size={14} strokeWidth={2.4} aria-hidden />}{m.txt(plazas, total)}</span>;
}
export function Badge({ tone = 'neutral', children }: { tone?: 'ok' | 'few' | 'full' | 'neutral' | 'wait' | 'booked'; children: React.ReactNode }) {
  return <span className={'badge badge--' + tone}>{children}</span>;
}

// La clase se está dando ahora mismo.
//
// Va aparte de `AvailabilityBadge` y lo SUSTITUYE en las tarjetas, no lo
// acompaña: `disponibilidad()` no sabe nada del reloj, así que sobre una clase
// ya empezada seguía anunciando «Quedan 2» — una plaza que el servidor rechaza
// en cuanto la alumna la toca (`sesionYaEmpezada`). Enseñar las dos cosas a la
// vez es prometer algo y negarlo en la misma fila.
//
// `role="status"` porque aparece SOLO, sin que la alumna haya hecho nada: a las
// 16:00 la fila cambia por su cuenta, y un lector de pantalla tiene que poder
// anunciarlo. `aria-live` no hace falta — `status` ya implica `polite`.
export function EnCursoBadge({ terminaA }: { terminaA?: string }) {
  return (
    <span className="badge badge--curso" role="status" data-testid="badge-en-curso">
      <span aria-hidden style={{ width: 6, height: 6, borderRadius: 99, background: 'currentColor', animation: 'apPulse 1.6s infinite' }} />
      En curso{terminaA ? <span className="t-num" style={{ fontWeight: 700, opacity: .85 }}>&nbsp;· hasta {terminaA}</span> : null}
    </span>
  );
}

// La clase ya terminó. Sustituye al badge de plazas igual que `EnCursoBadge`:
// «10 plazas» sobre la clase de las 08:00 a las 19:00 es prometer algo que el
// servidor rechaza (`sesionYaEmpezada`).
export function TerminadaBadge() {
  return <span className="badge badge--neutral" data-testid="badge-terminada">Terminada</span>;
}
