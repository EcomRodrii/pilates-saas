import type { CSSProperties } from 'react';
import { Plus } from 'lucide-react';
import type { Capitulo, Novedad } from '@/lib/editions/2027/contenido';
import { CAJAS_2027 } from '@/lib/editions/2027/cajas';
import { Caja } from '../caja';
import { CajaGiratoria } from '../caja-giratoria';
import { IndiceLanzamientos } from './indice-lanzamientos';
import { Icono } from '../iconos';
import { sinAcento } from './texto';
import { Disponibilidad } from './disponibilidad';
import { FotoEdicion, type ClaveFoto } from './foto';
import { Visual } from './visuales';
import { Carrusel } from './carrusel';

// Un capítulo, con la gramática de Shopify Editions: el nombre en cartel («01. EN SU BOLSILLO») y su promesa; cada
// lanzamiento con su nombre de producto, su caja y la frase que lo resume, la captura real, el texto y sus puntos con
// icono; y las novedades menores en un carrusel de tarjetas con su (+).

const FOTOS: Partial<Record<string, { foto: ClaveFoto; alt: string }>> = {
  'en-su-bolsillo': { foto: 'membresias', alt: 'Tres amigas se ríen sentadas en el suelo del estudio después de clase' },
  'te-encuentran': { foto: 'encuentran', alt: 'Un estudio de pilates amplio y luminoso, con las máquinas en fila' },
  comunidad: { foto: 'comunidad', alt: 'Tres amigas se ríen sentadas en el suelo del estudio, con los reformers detrás' },
  'tu-dia-a-dia': { foto: 'diadia', alt: 'Una sala con reformers y un cadillac de madera, junto a una planta' },
  'membresias-y-pagos': { foto: 'crecimiento', alt: 'Una sala de pilates luminosa, con reformers, torres de madera y plantas' },
  crecimiento: { foto: 'confianza', alt: 'Tres alumnas hacen una sentadilla con los brazos en alto, sonriendo, en una clase' },
};

function Lanzamiento({ n }: { n: Novedad }) {
  const caja = CAJAS_2027[n.id];
  // Como en Shopify Editions: el objeto grande a la izquierda (gira al pasar), el nombre, el texto y los puntos a la
  // derecha, y la captura debajo, a todo el ancho.
  return (
    <article id={n.id} className="fe27-lz" aria-labelledby={`${n.id}-t`}>
      {caja && (
        <div className="fe27-lz-objeto">
          <CajaGiratoria caja={caja} className="fe27-lz-caja" />
        </div>
      )}
      <div className="fe27-lz-cab fe-rv">
        <h3 id={`${n.id}-t`}>{caja?.producto ?? n.titulo}</h3>
        {caja && <p className="fe27-lz-lema">{n.titulo}</p>}
      </div>
      <div className="fe27-lz-cuerpo fe-rv">
        <p className="fe27-lz-texto">{n.texto}</p>
        <Disponibilidad d={n.disponibilidad} />
        {n.nota && <p className="fe27-lz-nota">{n.nota}</p>}
        {n.puntos && (
          <ul className="fe27-lz-puntos">
            {n.puntos.map((p, i) => (
              <li key={p}>{caja?.puntos?.[i] && <Icono nombre={caja.puntos[i]} className="fe27-lz-icono" />}<span>{p}</span></li>
            ))}
          </ul>
        )}
      </div>
      {n.visual && (
        <div className="fe27-lz-visual fe-rv">
          <Visual tipo={n.visual} />
        </div>
      )}
    </article>
  );
}

function Tarjeta({ n }: { n: Novedad }) {
  const caja = CAJAS_2027[n.id];
  return (
    <article id={n.id} className="fe27-tarjeta" aria-labelledby={`${n.id}-t`}>
      <div className="fe27-tarjeta-media">{caja && <Caja caja={caja} tam="92px" />}</div>
      <div className="fe27-tarjeta-cuerpo">
        <h3 id={`${n.id}-t`}>{n.titulo}</h3>
        <p className="fe27-tarjeta-texto" id={`${n.id}-x`}>{n.texto}</p>
        <div className="fe27-tarjeta-pie">
          <Disponibilidad d={n.disponibilidad} />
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
          <span className="fe27-cap-num">{c.numero}.</span> {c.nombre}
        </h2>
        <div className="fe27-cap-intro fe-rv">
          <p className="fe27-cap-promesa">{sinAcento(c.titular)}</p>
          <p className="fe27-cap-entradilla">{c.entradilla}</p>
        </div>
      </header>

      {foto && (
        <figure className="fe27-cap-foto">
          <FotoEdicion clave={foto.foto} alt={foto.alt} sizes="100vw" />
        </figure>
      )}

      <div className="fe-envoltura fe27-cap-cuerpo">
        {c.lanzamientos.length > 1 && (
          <IndiceLanzamientos
            etiqueta={`Lanzamientos de ${c.nombre}`}
            items={c.lanzamientos.map((n) => ({ id: n.id, nombre: CAJAS_2027[n.id]?.producto ?? n.titulo }))}
          />
        )}
        <div className="fe27-cap-lista">
          {c.lanzamientos.map((n) => <Lanzamiento key={n.id} n={n} />)}
        </div>
      </div>

      {c.ademas.length > 0 && (
        <div className="fe27-mas" style={{ '--n': c.ademas.length } as CSSProperties}>
          <p className="fe-envoltura fe27-mas-titulo">Y además</p>
          <Carrusel etiqueta={`Más novedades de ${c.nombre}`}>
            {c.ademas.map((n) => <Tarjeta key={n.id} n={n} />)}
          </Carrusel>
        </div>
      )}
    </section>
  );
}
