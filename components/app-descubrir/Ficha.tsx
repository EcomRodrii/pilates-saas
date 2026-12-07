'use client';

// La ficha de un estudio y de una clase suya. Es UNA pantalla para las dos caras: la
// clienta la mira; quien administra ve la misma con sus botones de editar (`editar`).
import Link from 'next/link';
import { BarChart3, DoorOpen, Navigation, Users } from 'lucide-react';
import { Flecha } from '@/components/app-descubrir/piezas';
import type { ClaseFicha, FichaEstudio } from '@/lib/descubrir/modelo';
import { diaEnEstudio } from '@/lib/calendario-hora-estudio';
import { horaEstudio, masDias, TZ_ESTUDIO } from '@/lib/utils';
import { imagenDeClase } from '@/lib/imagenes-por-defecto';
import { etiquetaSeAbre } from '@/lib/reservar/apertura-texto';

const NIVELES: Record<string, string> = { PRINCIPIANTE: 'Iniciación', INICIACION: 'Iniciación', INTERMEDIO: 'Intermedio', AVANZADO: 'Avanzado', TODOS: 'Todos los niveles' };
const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const fecha = (dia: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { ...o, timeZone: TZ_ESTUDIO }).format(new Date(`${dia}T12:00:00Z`));

function Retrato({ nombre, foto, className }: { nombre: string; foto: string | null; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- Foto en Storage, ya servida por URL.
  if (foto) return <img className={className} src={foto} alt="" />;
  return <span className={`${className} dsc-inicial`} aria-hidden>{nombre.trim().charAt(0).toUpperCase()}</span>;
}

export interface Edicion {
  portada?: React.ReactNode;
  arriba?: React.ReactNode;
  textos?: React.ReactNode;
  pieDia: (dia: string) => React.ReactNode;
}

export function VistaFicha({ ficha, acciones, dia, onDia, hrefClase, editar, barra }: {
  ficha: FichaEstudio; acciones: React.ReactNode; dia: string | null; onDia: (d: string) => void;
  hrefClase: (id: string) => string; editar?: Edicion; barra?: React.ReactNode;
}) {
  const { estudio, clases } = ficha;
  const hoy = diaEnEstudio(new Date());
  const dias = Array.from({ length: 14 }, (_, i) => masDias(hoy, i));
  const conClases = new Set(clases.map((c) => diaEnEstudio(c.inicio)));
  const elegido = dia ?? dias.find((d) => conClases.has(d)) ?? hoy;
  const delDia = clases.filter((c) => diaEnEstudio(c.inicio) === elegido);
  const profes = [...new Map(clases.filter((c) => c.instructora).map((c) => [c.instructora as string, c.instructoraFoto])).entries()].slice(0, 5);
  const direccion = [estudio.direccion, estudio.ciudad].filter(Boolean).join(', ');

  return (
    <main className="dsc-ficha dsc-conbarra">
      <div className="dsc-portada" style={estudio.foto ? { backgroundImage: `url(${estudio.foto})` } : { background: estudio.color ?? undefined }}>
        {!estudio.foto && <span aria-hidden>{estudio.nombre.trim().charAt(0).toUpperCase()}</span>}
        {acciones}
        {editar?.portada}
      </div>
      <div className="dsc-cuerpo">
        {editar?.arriba}
        <h1>{estudio.nombre}</h1>
        {editar?.textos ?? (
          <>
            {direccion && <p className="dsc-dir">{direccion}</p>}
            {estudio.descripcion && <p className="dsc-dir">{estudio.descripcion}</p>}
          </>
        )}
        {!editar && <div className="dsc-acciones">
          {direccion && (
            <a href={`https://maps.apple.com/?q=${encodeURIComponent(`${estudio.nombre}, ${direccion}`)}`} target="_blank" rel="noreferrer">
              <Navigation size={16} strokeWidth={1.75} aria-hidden /> Cómo llegar
            </a>
          )}
          <Link href={`/app?estudio=${estudio.slug}`}><DoorOpen size={16} strokeWidth={1.75} aria-hidden /> Ya voy aquí</Link>
        </div>}
        {profes.length > 0 && (
          <ul className="dsc-profes">
            {profes.map(([nombre, foto]) => (
              <li key={nombre}><Retrato nombre={nombre} foto={foto} className="dsc-retrato" />{nombre.split(' ')[0]}</li>
            ))}
          </ul>
        )}

        {clases.length === 0 && !editar ? (
          <div className="dsc-aviso">
            <p>Este estudio no ha publicado clases para las próximas dos semanas.</p>
            <Link className="dsc-btn" href={`/reservar/${estudio.slug}`}>Ver su página <Flecha /></Link>
          </div>
        ) : (
          <>
            <p className="dsc-mes">{fecha(elegido, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <div className="dsc-dias">
              {dias.map((d) => (
                <button key={d} type="button" aria-pressed={d === elegido} data-vacio={!conClases.has(d) || undefined} onClick={() => onDia(d)}
                  aria-label={fecha(d, { weekday: 'long', day: 'numeric', month: 'long' })}>
                  <small>{fecha(d, { weekday: 'short' }).replace('.', '')}</small>
                  {Number(d.slice(8))}
                </button>
              ))}
            </div>
            {elegido === hoy && <p className="dsc-ahora">Ahora · {horaEstudio(new Date().toISOString())}<i /></p>}
            {delDia.length === 0 && <p className="dsc-sub">No quedan clases este día.</p>}
            <ul className="dsc-clases">
              {delDia.map((c) => (
                <li key={c.id}>
                  <Link href={hrefClase(c.id)} data-completa={c.libres === 0 || undefined}>
                    <span className="dsc-hora">{horaEstudio(c.inicio)}<small>{horaEstudio(c.fin)}</small></span>
                    <p><b>{c.nombre}</b>{c.instructora && <span>con {c.instructora}</span>}</p>
                    <em>{c.libres === 0 ? 'Completa' : c.libres === 1 ? '1 libre' : `${c.libres} libres`}</em>
                  </Link>
                </li>
              ))}
            </ul>
            {editar?.pieDia(elegido)}
          </>
        )}
      </div>
      {barra}
    </main>
  );
}

export function VistaClase({ clase, estudio, acciones, sobreFoto, pie }: {
  clase: ClaseFicha; estudio: FichaEstudio['estudio']; acciones: React.ReactNode;
  /** Quien administra: cambiar la foto, y sus botones en lugar de «Reservar». */
  sobreFoto?: React.ReactNode; pie?: React.ReactNode;
}) {
  const minutos = Math.round((new Date(clase.fin).getTime() - new Date(clase.inicio).getTime()) / 60_000);
  const reservar = `/reservar/${estudio.slug}?sesion=${encodeURIComponent(clase.id)}&directo=1`;
  const nivel = clase.nivel ? NIVELES[clase.nivel] ?? null : null;
  return (
    <main className="dsc-ficha dsc-conpie">
      <div className="dsc-portada dsc-alta" style={{ backgroundImage: `url(${clase.foto ?? estudio.foto ?? imagenDeClase({ nombre: clase.nombre })})` }}>
        {acciones}
        {sobreFoto}
      </div>
      <div className="dsc-cuerpo">
        {nivel && <p className="dsc-lab">{nivel}</p>}
        <h1>{clase.nombre}</h1>
        <p className="dsc-con">
          {clase.instructora && <Retrato nombre={clase.instructora} foto={clase.instructoraFoto} className="dsc-retrato dsc-peq" />}
          {[clase.instructora, estudio.nombre].filter(Boolean).join(' · ')}
        </p>
        <div className="dsc-tiempo">
          <div><span className="dsc-lab">{fecha(diaEnEstudio(clase.inicio), { weekday: 'long', day: 'numeric' })}</span><b>{horaEstudio(clase.inicio)}</b></div>
          <i aria-hidden />
          <div><span className="dsc-lab">{minutos} min</span><b>{horaEstudio(clase.fin)}</b></div>
        </div>
        {clase.descripcion && <p className="dsc-desc">{clase.descripcion}</p>}
        <dl className="dsc-datos">
          <div>
            <dt><Users size={18} strokeWidth={1.75} aria-hidden /> Plazas libres</dt>
            <dd>
              {clase.aforo <= 14 && (
                <span className="dsc-aforo" aria-hidden>
                  {Array.from({ length: clase.aforo }, (_, i) => <i key={i} data-ocupada={i < clase.aforo - clase.libres || undefined} />)}
                </span>
              )}
              {clase.libres} de {clase.aforo}
            </dd>
          </div>
          {nivel && <div><dt><BarChart3 size={18} strokeWidth={1.75} aria-hidden /> Nivel</dt><dd>{nivel}</dd></div>}
          {clase.sala && <div><dt><DoorOpen size={18} strokeWidth={1.75} aria-hidden /> Sala</dt><dd>{clase.sala}</dd></div>}
        </dl>
      </div>
      {pie ?? (
        <div className="dsc-reservar">
          {clase.precio != null && clase.precio > 0 && <p><span>Clase suelta</span><b>{euros.format(clase.precio)}</b></p>}
          <Link className="dsc-btn" href={reservar} data-testid="reservar">
            {clase.abreEl ? etiquetaSeAbre(clase.abreEl) : clase.libres === 0 ? 'Ver la clase' : 'Reservar'} <Flecha />
          </Link>
        </div>
      )}
    </main>
  );
}
