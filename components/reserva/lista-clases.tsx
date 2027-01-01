'use client';

// La lista de clases de la hoja de reserva: la semana arriba y, del día elegido, una tarjeta por clase.
// Estilos en `student.css` (`.lista-clases`), dentro de `.student-app`.

import { useState, type CSSProperties } from 'react';
import { Icono } from '@/components/student/ui/Icono';
import type { ReservaSlot } from '@/components/reserva/reserva-calendario';
import { TarjetaClaseLista } from '@/components/reservar/tarjeta-clase-lista';
import type { ModoTokens } from '@/lib/portal-modo';
import { sans } from '@/lib/reservar-publico-tokens';
import { cn, horaEstudio, TZ_ESTUDIO } from '@/lib/utils';

const FOTO_DE_SERIE = '/por-defecto/clase-reformer.webp';
// El día del estudio como `AAAA-MM-DD`; las cuentas de semanas se hacen a mediodía UTC para no saltar con el horario.
const clave = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ_ESTUDIO }).format(new Date(iso));
const fecha = (k: string) => new Date(`${k}T12:00:00Z`);
const mover = (k: string, dias: number) => new Date(fecha(k).getTime() + dias * 86_400_000).toISOString().slice(0, 10);
const lunes = (k: string) => mover(k, -((fecha(k).getUTCDay() + 6) % 7));
const en = (k: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', ...o }).format(fecha(k));
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export const fechaLarga = (iso: string) => mayuscula(en(clave(iso), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
export const minutos = (s: ReservaSlot) => Math.round((Date.parse(s.fin) - Date.parse(s.inicio)) / 60000);

/** Foto, horario, quién la da y dónde: lo mismo en la lista y en la cabecera de la reserva. */
export function DatosClase({ slot, lugar, conFecha }: { slot: ReservaSlot; lugar: string; conFecha?: boolean }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- la foto de la clase, de cualquier origen */}
      <img src={slot.claseFotoUrl || FOTO_DE_SERIE} alt="" loading="lazy" className="lista-clases__foto" />
      <span className="lista-clases__datos">
        <strong>{slot.claseNombre}</strong>
        {conFecha && <span className="lista-clases__fecha">{fechaLarga(slot.inicio)}</span>}
        <span className="t-num"><b>{horaEstudio(slot.inicio)} – {horaEstudio(slot.fin)}</b> · {minutos(slot)} min</span>
        <span className="lista-clases__quien">
          {slot.instructorNombre && <span><Icono nombre="perfil" tamano={16} aria-hidden />{slot.instructorNombre}</span>}
          <span><Icono nombre="ubicacion" tamano={16} aria-hidden />{lugar}</span>
        </span>
      </span>
    </>
  );
}

export function ListaClases({ slots, t, onElegir }: { slots: ReservaSlot[]; t: ModoTokens; onElegir: (s: ReservaSlot) => void }) {
  const hoy = clave(new Date().toISOString());
  const conClase = new Set(slots.map((s) => clave(s.inicio)));
  const [elegido, setElegido] = useState<string | null>(null);
  const dia = elegido ?? [...conClase].sort()[0] ?? hoy;
  const semana = lunes(dia);
  const ultima = lunes([...conClase].sort().at(-1) ?? hoy);
  const cambiarSemana = (n: number) => {
    const inicio = mover(semana, 7 * n);
    const dias = [0, 1, 2, 3, 4, 5, 6].map((i) => mover(inicio, i));
    setElegido(dias.find((d) => conClase.has(d)) ?? inicio);
  };
  const delDia = slots.filter((s) => clave(s.inicio) === dia);

  return (
    <div className="lista-clases">
      <nav className="lista-clases__semana" aria-label="Elegir día">
        <button type="button" className="lista-clases__flecha" aria-label="Semana anterior" disabled={semana <= lunes(hoy)} onClick={() => cambiarSemana(-1)}><Icono nombre="chevron-izquierda" tamano={18} aria-hidden /></button>
        {[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const d = mover(semana, i);
          return (
            <button key={d} type="button" aria-pressed={d === dia} aria-label={en(d, { weekday: 'long', day: 'numeric', month: 'long' })}
              className={cn('lista-clases__dia', d === hoy && 'lista-clases__dia--hoy', d < hoy && 'lista-clases__dia--pasado')} onClick={() => setElegido(d)}>
              <span>{en(d, { weekday: 'short' }).toUpperCase()}</span>
              <b>{en(d, { day: 'numeric' })}</b>
              <i aria-hidden data-hay={conClase.has(d) || undefined} />
            </button>
          );
        })}
        <button type="button" className="lista-clases__flecha" aria-label="Semana siguiente" disabled={semana >= ultima} onClick={() => cambiarSemana(1)}><Icono nombre="chevron-derecha" tamano={18} aria-hidden /></button>
      </nav>
      <h3 className="lista-clases__titulo">{mayuscula(en(dia, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}</h3>
      {!delDia.length && <p className="t-meta">No hay clases este día.</p>}
      {/* La misma tarjeta que `/reservar` (fundador, 1-ene-2027). */}
      {/* Con la letra de `/reservar` (Jakarta), que es quien define estas variables allí. */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, fontFamily: sans, '--font-ui': 'var(--font-jakarta)', '--portal-heading-font': 'var(--font-jakarta)' } as CSSProperties}>
        {delDia.map((s) => <TarjetaClaseLista key={s.id} t={t} slot={s} onOpen={() => onElegir(s)} ocultarPrecio />)}
      </div>
    </div>
  );
}
