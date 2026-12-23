'use client';

// Dos secciones del detalle de una membresía (Membresías → Contratadas, 21-dic-2026):
// - Reservas: las próximas de la persona y qué derecho las cubre, y las últimas que gastaron de esta membresía.
//   Es lo que una pausa, una baja o un cambio de tarifa puede dejar sin derecho, así que se ve antes de tocar nada.
// - Libro del saldo: cada sesión que entra o sale de un bono, del mismo libro que ve la alumna en su app.
// Las dos solo LEEN. Quién paga cada reserva lo decidió el servidor al reservar (`lib/membresias/detalle.ts`).

import { useEffect, useState } from 'react';
import { CalendarDays, ListOrdered } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import type { Suscripcion } from '@/lib/types';
import { cn, hoyEnEstudio, horaEstudio } from '@/lib/utils';
import { fechaCorta } from '@/lib/student/formato';
import { AVISO_HISTORIAL, COBERTURA_TEXTO, estadoHistorial, estadoReservaTexto, reservasDeMembresia, textoMovimientoEquipo, type EstadoHistorial, type ReservaDeMembresia } from '@/lib/membresias/detalle';
import { leerMovimientosMembresia, type PaginaMovimientosMembresia } from '@/lib/api-client';

// Día y hora en la zona del estudio (un instante UTC cerca de medianoche cambiaría de día con `slice`).
const diaYHora = (iso: string) => `${fechaCorta(hoyEnEstudio(new Date(iso)))} · ${horaEstudio(iso)}`;

function FilaReserva({ r, conCobertura }: { r: ReservaDeMembresia; conCobertura: boolean }) {
  const estado = estadoReservaTexto(r.estado, null, r.sinComprobar === true);
  return (
    <li className="flex items-center gap-3 px-3 py-2" data-testid="reserva-membresia">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] text-foreground">{r.clase}</span>
        <span className="block text-[12px] text-muted-foreground">{diaYHora(r.inicio)}</span>
      </span>
      <span className="text-right text-[11.5px] font-semibold">
        {conCobertura && (
          <span className={cn('block', r.cubre === 'esta' ? 'text-foreground' : 'text-muted-foreground')}>{COBERTURA_TEXTO[r.cubre]}</span>
        )}
        {estado && estado !== 'Reservada' && <span className="block text-muted-foreground">{estado}</span>}
      </span>
    </li>
  );
}

export function ReservasDeMembresia({ suscripcion }: { suscripcion: Pick<Suscripcion, 'id' | 'socioId'> }) {
  const { reservas, sesiones, tiposClase } = useStudio();
  const [ahoraMs] = useState(() => Date.now());
  const { proximas, gastadas } = reservasDeMembresia({ suscripcion, reservas, sesiones, tiposClase, ahoraMs });
  return (
    <div data-testid="reservas-de-membresia">
      <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-foreground"><CalendarDays size={14} aria-hidden /> Próximas reservas</h3>
      {proximas.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">No tiene clases reservadas.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {proximas.slice(0, 8).map(r => <FilaReserva key={r.id} r={r} conCobertura />)}
        </ul>
      )}
      {proximas.length > 8 && <p className="mt-1 text-[12px] text-muted-foreground">Y {proximas.length - 8} más.</p>}
      {gastadas.length > 0 && (
        <>
          {/* No es la lista completa de lo gastado: solo asistencias y faltas recientes. Una cancelación fuera de plazo
              puede haber gastado saldo y no sale aquí (sin `bono_devuelto_en` no se sabe si se devolvió). */}
          <h4 className="mb-2 mt-3 text-[12.5px] font-semibold text-muted-foreground">Clases recientes con gasto confirmado</h4>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {gastadas.map(r => <FilaReserva key={r.id} r={r} conCobertura={false} />)}
          </ul>
          <p className="mt-1 text-[12px] text-muted-foreground" data-testid="gastadas-no-exhaustiva">
            No están todas: las cancelaciones, también las fuera de plazo que gastan saldo, se ven en el historial registrado.
          </p>
        </>
      )}
    </div>
  );
}

export function LibroDeSaldo({ suscripcionId, saldoVigente }: { suscripcionId: string; saldoVigente: number | null }) {
  const [pagina, setPagina] = useState<PaginaMovimientosMembresia | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [estado, setEstado] = useState<EstadoHistorial | null>(null);

  useEffect(() => {
    let vivo = true;
    void leerMovimientosMembresia(suscripcionId).then(r => {
      if (!vivo) return;
      if (!r.ok) { setError(r.error); return; }
      setPagina(r.pagina);
      // Se clasifica con la PRIMERA página: «sin registro» es que no hay ninguno, no que no se hayan cargado más.
      setEstado(estadoHistorial({ movimientosCargados: r.pagina.movimientos.length, hayMas: r.pagina.hayMas, cuadra: r.pagina.cuadra, historialCompleto: r.pagina.historialCompleto }));
    });
    return () => { vivo = false; };
  }, [suscripcionId]);

  async function verMas() {
    const ultimo = pagina?.movimientos.at(-1);
    if (!pagina || !ultimo || cargandoMas) return;
    setCargandoMas(true);
    const r = await leerMovimientosMembresia(suscripcionId, { creadoEn: ultimo.fecha, id: ultimo.id });
    setCargandoMas(false);
    if (r.ok) setPagina({ ...r.pagina, movimientos: [...pagina.movimientos, ...r.pagina.movimientos] });
    else setError(r.error);
  }

  const aviso = estado ? AVISO_HISTORIAL[estado] : null;
  return (
    <div data-testid="libro-saldo">
      {/* El saldo vigente es el del contrato y se enseña aparte: nunca sale de sumar el historial. */}
      <div className="mb-3 flex items-baseline justify-between rounded-xl border border-border px-3 py-2" data-testid="saldo-vigente">
        <span className="text-[13px] font-semibold text-foreground">Saldo vigente</span>
        <span className="text-[13px] tabular-nums text-foreground">
          {saldoVigente === null ? 'No lleva saldo de sesiones' : `${saldoVigente} ${saldoVigente === 1 ? 'sesión' : 'sesiones'}`}
        </span>
      </div>
      <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-foreground"><ListOrdered size={14} aria-hidden /> Historial registrado</h3>
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">{error}</p>
      ) : !pagina ? (
        <p className="text-[13px] text-muted-foreground" aria-busy="true">Cargando…</p>
      ) : (
        <>
          {aviso && (
            <p role="status" className="mb-2 rounded-xl bg-muted px-3 py-2 text-[12.5px] text-foreground" data-testid={`historial-${estado}`}>{aviso}</p>
          )}
          {pagina.movimientos.length > 0 && (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {pagina.movimientos.map(m => {
                const t = textoMovimientoEquipo(m);
                return (
                  <li key={m.id} className="flex items-center gap-3 px-3 py-2" data-testid="movimiento-saldo">
                    <span className={cn('w-9 shrink-0 text-right text-[13px] font-semibold tabular-nums', m.delta < 0 ? 'text-foreground' : 'text-[color:var(--success)]')}>{t.cifra}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-foreground">{t.titulo}</span>
                      <span className="block text-[12px] text-muted-foreground">{[t.detalle, fechaCorta(hoyEnEstudio(new Date(m.fecha)))].filter(Boolean).join(' · ')}</span>
                    </span>
                    {/* Lo que quedaba en ese momento, según el registro; no es el saldo de hoy. */}
                    {m.saldoDespues !== null && <span className="text-[12px] tabular-nums text-muted-foreground" title="Saldo registrado tras este movimiento">Quedaban {m.saldoDespues}</span>}
                  </li>
                );
              })}
            </ul>
          )}
          {pagina.hayMas && (
            <button type="button" onClick={() => void verMas()} disabled={cargandoMas} className="mt-2 text-[12.5px] font-semibold text-foreground underline underline-offset-2 disabled:opacity-60">
              {cargandoMas ? 'Cargando…' : 'Ver movimientos anteriores'}
            </button>
          )}
          {pagina.movimientos.length > 0 && !pagina.historialCompleto && !pagina.hayMas && (
            <p className="mt-2 text-[12px] text-muted-foreground">Lo anterior a {pagina.desde ? fechaCorta(hoyEnEstudio(new Date(pagina.desde))) : 'esa fecha'} no está registrado: empieza con el saldo que tenía.</p>
          )}
        </>
      )}
    </div>
  );
}
