import { ArrowUpRight, BookOpen, Plus } from 'lucide-react';
import type { Capitulo, Novedad } from '@/lib/editions/2027/contenido';
import { CAJAS_2027 } from '@/lib/editions/2027/cajas';
import { PANEL } from '@/lib/editions/2027/etiquetas';
import { Caja } from '../caja';
import { CajaGiratoria } from '../caja-giratoria';
import { Icono } from '../iconos';
import { sinAcento } from './texto';
import { CopiarEnlace } from './copiar-enlace';
import { Disponibilidad } from './disponibilidad';
import { FotoEdicion, type ClaveFoto } from './foto';
import { Visual, esDePanel } from './visuales';
import { Carrusel } from './carrusel';

// Un capítulo: su nombre en cartel y su promesa; cada lanzamiento con su caja, el texto y sus puntos junto a la captura
// real; y las mejoras, en un carrusel de tarjetas con su (+). Las cinco escenas cuentan la historia; aquí está el detalle.

const FOTOS: Partial<Record<string, { foto: ClaveFoto; alt: string }>> = {
  'en-su-bolsillo': { foto: 'membresias', alt: 'Tres amigas se ríen sentadas en el suelo del estudio después de clase' },
  'te-encuentran': { foto: 'encuentran', alt: 'Un estudio de pilates amplio y luminoso, con las máquinas en fila' },
  comunidad: { foto: 'comunidad', alt: 'Tres amigas se ríen sentadas en el suelo del estudio, con los reformers detrás' },
  'tu-dia-a-dia': { foto: 'diadia', alt: 'Una sala con reformers y un cadillac de madera, junto a una planta' },
  'membresias-y-pagos': { foto: 'crecimiento', alt: 'Una sala de pilates luminosa, con reformers, torres de madera y plantas' },
  crecimiento: { foto: 'confianza', alt: 'Tres alumnas hacen una sentadilla con los brazos en alto, sonriendo, en una clase' },
};

/** Lo que se puede hacer con una novedad: leer su guía, abrir su pantalla y llevarse su enlace. */
function Acciones({ n, nombre }: { n: Novedad; nombre: string }) {
  return (
    <p className="fe27-acciones">
      {n.accion && <a href={`${PANEL}${n.accion}`} aria-label={`Abrir ${nombre} en tu panel`}>Abrir en tu panel <ArrowUpRight aria-hidden="true" /></a>}
      {n.ayuda && <a href={`/ayuda/${n.ayuda}`} aria-label={`Leer la guía de ${nombre}`}>Leer la guía <BookOpen aria-hidden="true" /></a>}
      <CopiarEnlace id={n.id} titulo={nombre} conTexto />
    </p>
  );
}

/** «Check-in» no se parte por el guion en un título. */
const sinPartir = (t: string) => t.split(/(\S+-\S+)/).map((trozo, i) => i % 2 ? <span key={i} className="fe27-junto">{trozo}</span> : trozo);

function Lanzamiento({ n }: { n: Novedad }) {
  const caja = CAJAS_2027[n.id]!;
  const nombre = caja.producto ?? n.titulo;
  return (
    <article id={n.id} className="fe27-lz" data-visual={n.visual ? (esDePanel(n.visual) ? 'panel' : 'movil') : undefined} aria-labelledby={`${n.id}-t`}>
      <div className="fe27-lz-texto">
        <header className="fe27-lz-cab">
          <CajaGiratoria caja={caja} className="fe27-lz-caja" />
          <h3 id={`${n.id}-t`}>{sinPartir(nombre)}</h3>
        </header>
        <div className="fe27-lz-cuerpo fe-rv">
          <p className="fe27-lz-lema">{n.titulo}</p>
          <p>{n.texto}</p>
          {n.puntos && (
            <ul className="fe27-lz-puntos">
              {n.puntos.map((p, i) => (
                <li key={p}>{caja.puntos?.[i] && <Icono nombre={caja.puntos[i]} className="fe27-lz-icono" />}<span>{p}</span></li>
              ))}
            </ul>
          )}
          <Disponibilidad d={n.disponibilidad} en={n.en} plan={n.plan} />
          {n.nota && <p className="fe27-lz-nota">{n.nota}</p>}
          <Acciones n={n} nombre={nombre} />
        </div>
      </div>
      {n.visual && <div className="fe27-lz-visual fe-rv"><Visual tipo={n.visual} /></div>}
    </article>
  );
}

function Tarjeta({ n }: { n: Novedad }) {
  return (
    <article id={n.id} className="fe27-tarjeta" aria-labelledby={`${n.id}-t`}>
      <div className="fe27-tarjeta-media"><Caja caja={CAJAS_2027[n.id]!} tam="84px" /></div>
      <div className="fe27-tarjeta-cuerpo">
        <h3 id={`${n.id}-t`}>{n.titulo}</h3>
        <div className="fe27-tarjeta-texto" id={`${n.id}-x`}>
          <p>{n.texto}</p>
          {n.nota && <p>{n.nota}</p>}
        </div>
        <Disponibilidad d={n.disponibilidad} en={n.en} plan={n.plan} />
        <div className="fe27-tarjeta-pie">
          <CopiarEnlace id={n.id} titulo={n.titulo} />
          <button type="button" className="fe27-tarjeta-mas" data-mas aria-expanded="false" aria-controls={`${n.id}-x`} aria-label={`Leer entero: ${n.titulo}`}>
            <Plus aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}

export function CapituloEdicion({ capitulo: c }: { capitulo: Capitulo }) {
  const foto = FOTOS[c.id];
  return (
    <section id={c.id} className="fe27-cap" data-tono={c.tono} aria-labelledby={`${c.id}-titulo`}>
      <header className="fe-envoltura fe27-cap-cab">
        <h2 id={`${c.id}-titulo`} className="fe27-cap-titulo">
          <span className="fe27-cap-num">{c.numero}</span> {c.nombre}
        </h2>
        <div className="fe27-cap-intro fe-rv">
          <p className="fe27-cap-promesa">{sinAcento(c.titular)}</p>
          <p className="fe27-cap-entradilla">{c.entradilla}</p>
        </div>
        <nav className="fe27-cap-indice" aria-label={`Lanzamientos de ${c.nombre}`}>
          <ul>
            {c.lanzamientos.map((n) => <li key={n.id}><a href={`#${n.id}`}>{CAJAS_2027[n.id]?.producto ?? n.titulo}</a></li>)}
          </ul>
        </nav>
        {foto && (
          <figure className="fe27-cap-foto">
            <FotoEdicion clave={foto.foto} alt={foto.alt} sizes="(min-width: 1000px) 56vw, 100vw" />
          </figure>
        )}
      </header>

      <div className="fe-envoltura fe27-cap-cuerpo">
        <div className="fe27-cap-lista">
          {c.lanzamientos.map((n) => <Lanzamiento key={n.id} n={n} />)}
        </div>
      </div>

      <div className="fe27-mas">
        <p className="fe-envoltura fe27-mas-titulo">Y mejor que antes</p>
        <Carrusel etiqueta={`Mejoras de ${c.nombre}`}>
          {c.ademas.map((n) => <Tarjeta key={n.id} n={n} />)}
        </Carrusel>
      </div>
    </section>
  );
}
