'use client';

// ─────────────────────────────────────────────────────────────────────────────
// Lo que se va montando al lado de la pregunta: la app del estudio (con su
// nombre, su color, su logo, su sitio) y, mientras se elige el horario, «Tu
// calendario». Es un dibujo de la app, no la app: en la cuenta todavía no hay
// estudio que enseñar y aquí tiene que responder a cada tecla sin cargar nada.
// Lo que el estudio aún no tiene lo dice («Ejemplo», «Aquí irán tus clases»).
//
// Va siempre dentro de un `aria-hidden`: no hay nada aquí que no diga la hoja.
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from 'react';
import { DIAS_ALTA, aHoraCorta } from '@/lib/alta/tu-estudio';
import { contrasteDeBotones, PALETAS_CON_DE_SERIE } from '@/lib/apariencia/paletas';
import { hoyEnEstudio, masDias } from '@/lib/utils';

export type VistaEscena = 'inicio' | 'lugar' | 'clases' | 'semana';

export interface DatosEscena {
  nombre: string;
  logoUrl?: string | null;
  /** Sin elegir, el de serie: el que lleva la app de un estudio recién creado. */
  color?: string | null;
  ciudad?: string;
  direccion?: string;
  codigoPostal?: string;
  dias?: readonly boolean[];
  franja?: { apertura: string; cierre: string } | null;
  resumen?: string;
  sala?: string;
  plazas?: number;
}

const COLOR_DE_SERIE = PALETAS_CON_DE_SERIE[0].color;

/** El eje del calendario: de 6:00 a 23:00. */
const INICIO = 6 * 60;
const LARGO = 17 * 60;
const minutos = (h: string) => { const [a, b] = h.split(':').map(Number); return a * 60 + (b || 0); };
const tope = (n: number) => Math.min(100, Math.max(0, n));

/** Dónde empieza y cuánto ocupa una franja en el eje, en %. La misma cuenta en el calendario y en las opciones. */
export function enElEje(f: { apertura: string; cierre: string }): { desde: number; largo: number } {
  const desde = tope((minutos(f.apertura) - INICIO) / LARGO * 100);
  return { desde, largo: Math.max(0, tope((minutos(f.cierre) - INICIO) / LARGO * 100) - desde) };
}

/** «7:00», sin el cero de delante. */
export function horaCorta(h: string): string {
  return aHoraCorta(h).replace(/^0/, '');
}

export function EscenaAlta({ vista, datos, vuelta }: { vista: VistaEscena; datos: DatosEscena; vuelta: number }) {
  const semana = vista === 'semana';
  const par = vuelta % 2 ? 'a' : 'b';
  return (
    <>
      <div
        className={`al-tel${semana ? ' al-fuera' : ''}`}
        style={{ animation: vuelta ? `al-mece-${par} 820ms var(--al-firme)` : 'al-sube 1000ms var(--al-firme) backwards' }}
      >
        <Telefono vista={vista} datos={datos} />
      </div>
      <Calendario fuera={!semana} datos={datos} />
    </>
  );
}

function Telefono({ vista, datos }: { vista: VistaEscena; datos: DatosEscena }) {
  const color = datos.color || COLOR_DE_SERIE;
  const sobre = contrasteDeBotones(color)?.texto ?? '#ffffff';
  const nombre = datos.nombre.trim();
  const enClases = vista === 'clases' || vista === 'semana';
  const marca = { backgroundColor: color, color: sobre };
  return (
    <div className="al-pant">
      <div className="al-arr">
        <div className="al-bus">
          <span><svg width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6.5 1.5L2 6l4.5 4.5" /></svg></span>
          <span><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="7" /><path d="M16 16l5 5" /></svg>Buscar en Tentare</span>
        </div>
        <div className="al-quien">
          <div className="al-av" style={marca}><Logo nombre={nombre} logoUrl={datos.logoUrl} /></div>
          <div>
            <div className="al-nom" style={{ color: nombre ? '#1a1a1e' : '#75757c' }}>{nombre || 'Tu estudio'}</div>
            <div className="al-ciu">{datos.ciudad?.trim() || (vista === 'lugar' ? 'Tu ciudad' : '')}</div>
          </div>
        </div>
        <div className="al-pes">
          <span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></svg>Inicio</span>
          <span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="4" /><path d="M3 10h18M8 2.5V6M16 2.5V6" /></svg>Clases</span>
          <span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 11h18" /></svg>Bonos</span>
          <span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.5c2 .8 3.2 2.7 3.5 5.5" /></svg>Comunidad</span>
          <i style={{ transform: `translateX(${enClases ? 100 : 0}%)`, backgroundColor: color }} />
        </div>
      </div>
      {vista === 'lugar' ? <Lugar datos={datos} color={color} /> : enClases ? <Clases datos={datos} /> : <Inicio datos={datos} marca={marca} />}
    </div>
  );
}

/** El logo, o la inicial mientras no hay. También lo usa la pantalla de la marca, en grande. */
export function Logo({ nombre, logoUrl, alt = '' }: { nombre: string; logoUrl?: string | null; alt?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- el logo que acaba de subir (Storage): sin optimizar, se ve al momento.
  if (logoUrl) return <img src={logoUrl} alt={alt} />;
  return <span>{(nombre.trim() || 'Tu estudio').charAt(0).toUpperCase()}</span>;
}

function Inicio({ datos, marca }: { datos: DatosEscena; marca: { backgroundColor: string; color: string } }) {
  const plazas = datos.plazas ?? 8;
  return (
    <div className="al-zona">
      <h2>Próximamente para ti</h2>
      <div className="al-tj al-clase">
        <div>
          <i><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M2 16h20M4 16v3M20 16v3M6 12h9M17 12V8" /></svg></i>
          <b>Reformer</b><span className="al-ejem">Ejemplo</span>
        </div>
        <div className="al-datos"><span>Mañana, 10:00</span><span>{datos.sala?.trim() || 'Sala 1'}</span><span>50 min</span><span>{plazas === 1 ? '1 plaza' : `${plazas} plazas`}</span></div>
        <div className="al-bapp" style={marca}>Reservar</div>
      </div>
      <h2>Reservas anteriores</h2>
      <div className="al-tj al-centro">
        <h2>Todavía no hay reservas anteriores</h2>
        <p style={{ margin: '3px 0 11px' }}>Tus reservas anteriores aparecerán aquí.</p>
        <div className="al-bapp" style={{ background: '#e6e6ea' }}>Buscar una clase</div>
      </div>
    </div>
  );
}

function Lugar({ datos, color }: { datos: DatosEscena; color: string }) {
  const sitio = [datos.direccion, [datos.codigoPostal, datos.ciudad].map(x => x?.trim()).filter(Boolean).join(' ')].map(x => x?.trim()).filter(Boolean).join(', ');
  return (
    <div className="al-zona">
      <div className="al-tj al-mapa">
        <svg viewBox="0 0 252 150">
          <path d="M-5 38L260 12M-5 96L260 70M-5 140L260 122M52 -5L78 160M132 -5L150 160M212 -5L222 160" stroke="#fff" strokeWidth="9" fill="none" />
          <path d="M-5 66C60 58 100 120 260 98" stroke="#fff" strokeWidth="15" fill="none" />
          <rect x="160" y="28" width="42" height="34" rx="5" fill="#d3e0d2" />
          <g><path d="M126 92c-13-15-19-24-19-33a19 19 0 0 1 38 0c0 9-6 18-19 33z" fill={color} /><circle cx="126" cy="59" r="7" fill="#fff" /></g>
        </svg>
        <div><h2>Cómo llegar</h2><p>{sitio || 'Tu dirección, con el mapa.'}</p></div>
      </div>
    </div>
  );
}

function Clases({ datos }: { datos: DatosEscena }) {
  // Esta semana, de lunes a domingo, en el día del estudio.
  const [lunes] = useState(() => {
    const hoy = hoyEnEstudio();
    return masDias(hoy, -((new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7));
  });
  return (
    <div className="al-zona">
      <div className="al-tj al-tira">
        {DIAS_ALTA.map((d, i) => (
          <div key={d.nombre} style={{ color: datos.dias?.[i] ? '#1a1a1e' : '#b4b4ba' }}>
            <div>{d.letra}</div><b>{Number(masDias(lunes, i).slice(8))}</b>
          </div>
        ))}
      </div>
      <div className="al-tj al-centro"><h2>Aquí irán tus clases</h2>{datos.resumen && <p style={{ marginTop: 4 }}>{datos.resumen}</p>}</div>
    </div>
  );
}

function Calendario({ fuera, datos }: { fuera: boolean; datos: DatosEscena }) {
  const { franja, dias } = datos;
  const eje = franja ? enElEje(franja) : null;
  return (
    <div className={`al-sem${fuera ? ' al-fuera' : ''}`}>
      <div><b>Tu calendario</b><span>{franja ? `${horaCorta(franja.apertura)} – ${horaCorta(franja.cierre)}` : ''}</span></div>
      <div className="al-cols"><span />{DIAS_ALTA.map(d => <span key={d.nombre} className="al-dl">{d.letra}</span>)}</div>
      <div className="al-cols">
        <div className="al-hrs"><span style={{ top: '5.9%' }}>7:00</span><span style={{ top: '35.3%' }}>12:00</span><span style={{ top: '64.7%' }}>17:00</span><span style={{ top: '94.1%' }}>22:00</span></div>
        {DIAS_ALTA.map((d, i) => {
          const abre = !!dias?.[i] && !!eje && !fuera;
          return (
            <div key={d.nombre} className="al-col">
              <i style={{ top: `${eje?.desde ?? 0}%`, height: abre ? `${eje?.largo ?? 0}%` : '0%', opacity: abre ? 1 : 0, transitionDelay: `${i * 34}ms` }} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
