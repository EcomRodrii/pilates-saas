import type { Capitulo, Novedad } from '@/lib/editions/2027/contenido';
import { EnlaceNovedad } from '../enlace-novedad';
import { sinAcento } from './texto';
import { Disponibilidad } from './disponibilidad';
import { FotoEdicion, type ClaveFoto } from './foto';
import { IndiceCapitulo } from './indice-capitulo';
import { Visual } from './visuales';

// Un capítulo, con la gramática de una edición: el nombre en cartel a todo el ancho («01. EN SU BOLSILLO»), su promesa y
// su entradilla; una fotografía a sangre con un detalle del producto encima; y debajo, el índice lateral fijo junto a los
// lanzamientos grandes (titular, filete, visual y texto) y la rejilla de «además» a dos columnas.

const FOTOS: Partial<Record<string, { foto: ClaveFoto; alt: string; chip?: { ceja: string; titulo: string; detalle: string } }>> = {
  'en-su-bolsillo': { foto: 'membresias', alt: 'Tres amigas se ríen sentadas en el suelo del estudio después de clase', chip: { ceja: 'Tentare · ahora', titulo: 'Reserva confirmada', detalle: 'Reformer · mañana a las 9:00' } },
  'te-encuentran': { foto: 'encuentran', alt: 'Un estudio de pilates amplio y luminoso, con las máquinas en fila', chip: { ceja: 'Cerca de ti', titulo: 'Estudio Alma', detalle: 'Pilates reformer · 1,2 km · Seguir' } },
  comunidad: { foto: 'comunidad', alt: 'Una instructora acompaña a una cliente que estira en la barra', chip: { ceja: 'Invitación', titulo: 'Marta va a Mat el jueves', detalle: '¿Te apuntas? · Voy · No puedo' } },
  'tu-dia-a-dia': { foto: 'diadia', alt: 'Una sala con reformers y un cadillac de madera, junto a una planta', chip: { ceja: 'Check-in', titulo: 'Asistencia marcada', detalle: 'Reformer 9:00 · Sala Luz' } },
  'membresias-y-pagos': { foto: 'crecimiento', alt: 'Una sala de pilates luminosa, con reformers, torres de madera y plantas' },
  crecimiento: { foto: 'confianza', alt: 'Tres alumnas hacen una sentadilla con los brazos en alto, sonriendo, en una clase' },
};

const ANCHOS = new Set(['app-capturas', 'membresias', 'demo-repetir', 'demo-origen']);

function Lanzamiento({ n, i }: { n: Novedad; i: number }) {
  const ancho = Boolean(n.visual && ANCHOS.has(n.visual));
  return (
    <article id={n.id} className="fe27-lz" data-ancho={ancho} data-lado={i % 2 ? 'izquierda' : 'derecha'} aria-labelledby={`${n.id}-t`}>
      <header className="fe27-lz-cab fe-rv">
        <h3 id={`${n.id}-t`}>{n.titulo}</h3>
        <EnlaceNovedad id={n.id} titulo={n.titulo} />
      </header>
      <div className="fe27-lz-cuerpo">
        {n.visual && (
          <div className="fe27-lz-visual fe-rv">
            <Visual tipo={n.visual} />
          </div>
        )}
        <div className="fe27-lz-texto fe-rv" style={{ '--rv-retraso': '0.08s' } as React.CSSProperties}>
          <Disponibilidad d={n.disponibilidad} />
          <p className="fe27-lz-entrada">{n.texto}</p>
          {n.puntos && (
            <ul className="fe27-lz-puntos">
              {n.puntos.map((p) => <li key={p}>{p}</li>)}
            </ul>
          )}
          {n.nota && <p className="fe27-lz-nota">{n.nota}</p>}
        </div>
      </div>
    </article>
  );
}

export function CapituloEdicion({ capitulo: c }: { capitulo: Capitulo }) {
  const foto = FOTOS[c.id];
  const todas = [...c.lanzamientos, ...c.ademas].map(({ id, titulo }) => ({ id, titulo }));
  return (
    <section id={c.id} className="fe-cap fe27-cap" data-tono={c.tono} aria-labelledby={`${c.id}-titulo`}>
      <header className="fe-envoltura fe27-cap-cab">
        <h2 id={`${c.id}-titulo`} className="fe-cartel fe27-cap-titulo">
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
          {foto.chip && (
            <figcaption className="fe27-chip" aria-hidden="true">
              <span className="fe27-chip-icono" />
              <span>
                <small>{foto.chip.ceja}</small>
                <b>{foto.chip.titulo}</b>
                <span>{foto.chip.detalle}</span>
              </span>
            </figcaption>
          )}
        </figure>
      )}

      <div className="fe-envoltura fe27-cap-cuerpo">
        <IndiceCapitulo nombre={c.nombre} novedades={todas} />
        <div className="fe27-cap-novedades">
          {c.lanzamientos.map((n, i) => <Lanzamiento key={n.id} n={n} i={i} />)}

          {c.ademas.length > 0 && (
            <div className="fe27-rejilla" aria-label={`Más novedades de ${c.nombre}`} role="group">
              {c.ademas.map((n) => (
                <article key={n.id} id={n.id} className="fe27-pieza fe-rv" aria-labelledby={`${n.id}-t`}>
                  <h3 id={`${n.id}-t`}>{n.titulo}</h3>
                  <p>{n.texto}</p>
                  <div className="fe27-pieza-pie">
                    <Disponibilidad d={n.disponibilidad} />
                    <EnlaceNovedad id={n.id} titulo={n.titulo} />
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
