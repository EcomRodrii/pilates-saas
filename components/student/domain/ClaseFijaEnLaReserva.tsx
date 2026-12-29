'use client';

import { useCallback, useId } from 'react';
import { useAsync } from '@/lib/student/useAsync';
import { getClasesFijas } from '@/lib/student/datos';
import { autoReservableDe } from '@/lib/student/auto-reservable';
import { TEXTOS_PLAZA_FIJA as T } from '@/lib/student/plaza-fija-textos';
import { hoyEnEstudio } from '@/lib/utils';
import { InterruptorAuto } from '@/components/student/ui/InterruptorAuto';

/**
 * «Clase fija» en la «Reserva»: si esta clase se repite y el estudio deja pedirla, se elige aquí y se activa con la plaza ya
 * confirmada (`AutoReservable` en «Reservada», con la vista previa de las fechas y su propio botón: nada se reserva cada
 * semana sin que ella lo vea). La regla no cambia: solo con una cuota (sus reservas no gastan bono). Con otra opción
 * elegida se dice qué haría falta, y se puede ir a elegirla.
 */
export function ClaseFijaEnLaReserva({ slug, fecha, hora, salaId, cuota, alConfirmar, quiere, ocupado, onQuiere, onVerCuotas }: {
  slug: string; fecha: string; hora: string; salaId: string;
  /**
   * La membresía con la que viene: la cuota que ya tiene (`la-suya`: si la da lo dicen sus datos), o la que está comprando,
   * que la da, no la da (las que reparten las clases por actividad) o no es una cuota.
   */
  cuota: 'la-suya' | 'la-da' | 'no-la-da' | 'ninguna'; quiere: boolean; ocupado: boolean;
  /** Qué pasa al marcarla: aún no se ha pagado ni confirmado nada. */
  alConfirmar: string;
  onQuiere: (si: boolean) => void;
  /** Hay alguna cuota que comprar aquí: a elegirla. */
  onVerCuotas?: () => void;
}) {
  const cargar = useCallback(
    async () => autoReservableDe(await getClasesFijas(slug), { fecha, hora, salaId }, hoyEnEstudio()),
    [slug, fecha, hora, salaId],
  );
  const { data } = useAsync(cargar, (d) => !d);
  const id = useId();
  // Sin poder pedirla (no se repite, el estudio no lo ofrece, no se ha podido saber) o si ya la tiene: nada que decir aquí.
  if (!data || data.visual !== 'apagado') return null;
  if (cuota === 'la-suya' && data.accion?.tipo !== 'PEDIR') return null;
  const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  return (
    <section className="reserva__caja" data-testid="clase-fija-en-la-reserva">
      <h3>{T.autoTitulo}</h3>
      {cuota === 'la-da' || cuota === 'la-suya' ? (
        <label className="reserva__fila-gris reserva__fila-gris--interruptor">
          <span>
            {T.autoPuede(dia, hora)}
            <small id={id}>{alConfirmar}</small>
          </span>
          <InterruptorAuto
            testId="clase-fija-en-la-reserva-interruptor" estado={quiere ? 'encendido' : 'apagado'} label={T.autoTitulo} describedBy={id}
            disabled={ocupado} onClick={() => onQuiere(!quiere)}
          />
        </label>
      ) : (
        <>
          <p className="reserva__detalle">{cuota === 'no-la-da' ? T.autoEstaCuotaNo : T.autoSoloConCuota}</p>
          {onVerCuotas && <button type="button" className="reserva__enlace" disabled={ocupado} onClick={onVerCuotas}>Ver las membresías</button>}
        </>
      )}
    </section>
  );
}
