// La tarjeta de la clase en la pantalla de reserva, con la composición de Momence: foto, título, fecha / hora /
// duración, la sala en una caja y la descripción. Color, letra y radios salen de Apariencia.
import type { ReactNode } from 'react';
import { CalendarDays, Clock, MapPin, Timer } from 'lucide-react';
import { fmtLong, fmtTime } from '@/lib/reservar/formato';
import { serif, pesoTitular } from '@/lib/reservar-publico-tokens';
import { MapaFicha } from '@/components/student/domain/MapaFicha';
import { consultaMapa } from '@/lib/student/ficha-clase-textos';
import { urlComoLlegar } from '@/lib/student/enlaces-clase';

export interface SedeEnElMapa { slug: string; nombre: string; direccion: string; ciudad: string }

export const CAJA_MOMENCE = 'color-mix(in oklab, var(--portal-ink) 5%, var(--portal-surface))';

/** El mapa del estudio con «Cómo llegar». Solo con dirección escrita: sin ella no se pinta (nunca se adivina dónde está). */
export function MapaComoLlegar({ sede }: { sede: SedeEnElMapa }) {
  if (!sede.direccion.trim()) return null;
  const comoLlegar = urlComoLlegar(consultaMapa(sede.direccion, sede.ciudad), sede.nombre, typeof navigator === 'undefined' ? '' : navigator.userAgent);
  if (!comoLlegar) return null;
  return (
    <div className="ficha-mapa-web">
      <MapaFicha estudio={sede} alTocar={() => window.open(comoLlegar, '_blank', 'noopener')} />
      <p><strong>{sede.nombre}</strong><span>{[sede.direccion, sede.ciudad].filter(Boolean).join(', ')}</span></p>
      <a href={comoLlegar} target="_blank" rel="noopener noreferrer">Cómo llegar<span className="sr-only"> a {sede.nombre} (abre Mapas)</span></a>
    </div>
  );
}

export function FichaClaseMomence({ foto, nombre, nivel, inicio, duracionMinutos, sala, direccion, sede, filas, descripcion }: {
  foto: ReactNode; nombre: string; nivel?: string | null; inicio: string; duracionMinutos?: number | null;
  sala?: string | null; direccion: string; sede?: SedeEnElMapa | null; filas: { clave: string; valor: string }[]; descripcion?: string | null;
}) {
  const dato = { display: 'flex', alignItems: 'center', gap: 8 } as const;
  const lugar = sala || direccion;
  return (
    <div className="pantalla-reserva-heroe kit-tarjeta" style={{
      minWidth: 0, padding: 'calc(20px * var(--reservar-densidad-esc, 1))', background: 'var(--portal-surface)',
      border: '1px solid var(--portal-line)', borderRadius: 'var(--reservar-radio-tarjeta, 16px)',
      display: 'flex', flexDirection: 'column', gap: 16, color: 'var(--portal-ink)',
    }}>
      <div style={{ aspectRatio: '2 / 1', overflow: 'hidden', borderRadius: 10 }}>{foto}</div>
      <div>
        {nivel && <p style={{ margin: '0 0 4px', fontSize: 11, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--portal-muted)' }}>{nivel}</p>}
        <h1 style={{ margin: 0, fontFamily: serif, fontWeight: pesoTitular(700), fontSize: 28, lineHeight: 1.15 }}>{nombre}</h1>
      </div>
      <ul style={{ margin: 0, padding: '0 0 16px', listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14, borderBottom: '1px solid var(--portal-line)' }}>
        <li style={dato}><CalendarDays size={16} aria-hidden />{fmtLong(new Date(inicio))}</li>
        <li style={dato}><Clock size={16} aria-hidden />{fmtTime(inicio)}</li>
        {duracionMinutos != null && <li style={dato}><Timer size={16} aria-hidden />{duracionMinutos} minutos</li>}
      </ul>
      {lugar && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16, background: CAJA_MOMENCE, borderRadius: 8 }}>
          <MapPin size={18} aria-hidden style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>{lugar}</p>
            {sala && direccion && <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--portal-muted)' }}>{direccion}</p>}
          </div>
        </div>
      )}
      {sede && <MapaComoLlegar sede={sede} />}
      {filas.length > 0 && (
        <dl style={{ margin: 0, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
          {filas.map((f) => (
            <div key={f.clave} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <dt style={{ color: 'var(--portal-muted)' }}>{f.clave}</dt>
              <dd style={{ margin: 0, fontWeight: 700, textAlign: 'right' }}>{f.valor}</dd>
            </div>
          ))}
        </dl>
      )}
      {descripcion && (
        <div>
          <h2 style={{ margin: '0 0 6px', fontFamily: serif, fontWeight: pesoTitular(700), fontSize: 17 }}>Descripción</h2>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6, color: 'var(--portal-muted-2)' }}>{descripcion}</p>
        </div>
      )}
    </div>
  );
}
