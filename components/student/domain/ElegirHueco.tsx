'use client';

import { spotsActivosDeLaSala } from '@/lib/student/huecos-sala';
import { SpotPickerPublico } from '@/components/reserva/spot-picker-publico';
import { FilaQueAbre } from '@/components/student/domain/ReservaKit';
import { Button } from '@/components/student/ui/Button';
import { Sheet } from '@/components/student/ui/Sheet';
import { OCUPA_PLAZA } from '@/lib/student/mapeo';

// «Plazas»: elegir sitio (reformer, cama, esterilla) en la «Reserva», como la referencia: una tarjeta con su fila y el
// mapa de la sala en su propia hoja. La misma en la de pagar (`HojaPagarYReservar`) y en la de venir con lo suyo
// (`HojaReserva`).
//
// ⚠️ NO ES UN SELECTOR NUEVO. `SpotPickerPublico` ya existe y se extrajo en su
// día precisamente para que el widget no tuviera dos copias; aquí se usa el
// MISMO, con su rejilla real de filas y columnas, su espejo, su puerta y su
// leyenda. Lo único que se añade es el puente de tokens: ese componente habla
// en `--portal-*` (la paleta del widget) y esta app en la suya, así que se
// mapean en el envoltorio. Sin el puente el selector saldría sin colores, no
// mal colocado — las variables simplemente no existirían aquí.
//
// ⚠️ Lo que NO se decide aquí: si hay sitio libre. Eso lo resuelve la RPC con
// bloqueo de fila al confirmar, y una copia de esa cuenta en el cliente se
// desincroniza y promete sitios que ya no están. Esto solo pinta lo que se ve
// ocupado AHORA, para que elija con la mejor información disponible.

export interface SpotMin { id: string; salaId: string; nombre: string; fila: number; columna: number; activo?: boolean | null }
export interface AforoMin { sesion_id: string; estado: string; spot_id: string | null }
export interface Huecos { spots: SpotMin[]; ocupados: Set<string> }

/**
 * Los huecos de la sala de ESTA clase, y cuáles se ven ocupados.
 * Devuelve `null` cuando la sala no tiene huecos definidos — que es el caso de
 * la mayoría de estudios, y entonces no se pinta nada en vez de una rejilla
 * vacía.
 */
export function huecosDeClase(spots: SpotMin[] | undefined, aforo: AforoMin[] | undefined, salaId: string, sesionId: string): Huecos | null {
  const deLaSala = spotsActivosDeLaSala(spots, salaId);
  if (deLaSala.length === 0) return null;
  const ocupados = new Set(
    (aforo ?? [])
      .filter((r) => r.sesion_id === sesionId && OCUPA_PLAZA.has(r.estado) && r.spot_id)
      .map((r) => r.spot_id as string),
  );
  return { spots: deLaSala, ocupados };
}

/** «Reformer 3» se dice tal cual; un sitio que solo es un número, «Plaza 3». */
const nombreDeHueco = (s: SpotMin) => (/^\d+$/.test(s.nombre.trim()) ? `Plaza ${s.nombre.trim()}` : s.nombre);

export function PlazaEnLaReserva({ huecos, elegido, onElegir, abierta, onAbierta, falta = false, ocupado = false }: {
  huecos: Huecos;
  elegido: string | null;
  onElegir: (id: string | null) => void;
  /** La hoja con el mapa, abierta. La lleva quien la monta: «atrás» la cierra antes que la pantalla. */
  abierta: boolean;
  onAbierta: (abierta: boolean) => void;
  /** Ha querido reservar sin elegir: se marca en rojo, como lo demás que falta. */
  falta?: boolean;
  ocupado?: boolean;
}) {
  const suyo = huecos.spots.find((s) => s.id === elegido) ?? null;
  return (
    <section className="reserva__caja" data-pide="plaza" data-testid="plaza-en-la-reserva" data-falta={falta ? '' : undefined}>
      <h3>Plazas <span aria-hidden className="reserva__obligatorio">*</span></h3>
      <FilaQueAbre hecho={!!suyo} deshabilitada={ocupado} onClick={() => onAbierta(true)}>
        {suyo ? nombreDeHueco(suyo) : 'Selecciona una plaza'}
      </FilaQueAbre>
      <Sheet
        open={abierta} onClose={() => onAbierta(false)} label="Plazas"
        alta={{ titulo: 'Plazas', pie: <Button full disabled={!suyo} onClick={() => onAbierta(false)}>{suyo ? 'Usar esta plaza' : 'Selecciona una plaza'}</Button> }}
      >
        <div
          className="reserva__sala"
          style={{
            // El puente de tokens: el selector es del widget y habla su paleta.
            ['--portal-surface' as string]: 'var(--card)',
            ['--portal-surface-2' as string]: 'var(--muted)',
            ['--portal-line' as string]: 'var(--border-strong)',
            ['--portal-muted' as string]: 'var(--muted-foreground)',
            ['--portal-ink' as string]: 'var(--foreground)',
          }}
        >
          <SpotPickerPublico spots={huecos.spots} takenIds={huecos.ocupados} selected={elegido} onSelect={onElegir} primary="var(--primary)" />
        </div>
      </Sheet>
    </section>
  );
}
