import type { ReactNode } from 'react';
import { ESCENAS_2027, type Escena, type IdEscena } from '@/lib/editions/2027/escenas';
import { todasLasNovedades } from '@/lib/editions/2027/contenido';
import { CAJAS_2027 } from '@/lib/editions/2027/cajas';
import { Iphone, Portatil } from '../dispositivos';
import { CapturaApp, CapturaPanel } from './capturas';

// Las cinco escenas. Un solo cielo —del amanecer a la noche— y un solo hilo, que baja de la portada y une en cada escena
// el móvil del cliente con la pantalla del estudio. El hilo se dibuja con el scroll solo con CSS (animation-timeline);
// donde no exista, o con movimiento reducido, está dibujado desde el principio.

const NOVEDADES = new Map(todasLasNovedades().map((n) => [n.id, n]));

/**
 * El trazo de cada escena, de 0 a 100 en los dos ejes. Todos entran por el centro de arriba y salen por el centro de abajo:
 * así se empalman. En escritorio va del título al móvil y del móvil al portátil, por los huecos, sin pisar el texto.
 */
const TRAZOS: Record<IdEscena, string> = {
  descubrir: 'M50 0 C 50 10, 47 20, 49 34 S 60 62, 68 52 S 74 30, 84 30 S 95 40, 89 45 S 82 60, 72 62 S 57 66, 57 78 S 50 90, 50 100',
  reservar: 'M50 0 C 50 12, 62 16, 61 34 S 40 30, 30 26 S 9 22, 8 31 S 24 40, 26 52 S 36 62, 36 75 S 50 89, 50 100',
  contratar: 'M50 0 C 50 10, 45 18, 47 34 S 58 34, 68 28 S 86 18, 91 26 S 84 48, 72 54 S 57.6 62, 57.6 74 S 50 88, 50 100',
  llegar: 'M50 0 C 50 12, 50 20, 50 32 S 58 70, 64 58 S 60 34, 70 28 S 84 30, 84 44 S 68 66, 63 78 S 50 88, 50 100',
  gestionar: 'M50 0 C 50 10, 92 8, 93 22 S 80 36, 78 48 S 78 66, 72 76 S 50 86, 50 100',
};
/**
 * En el móvil baja por los márgenes y cruza siempre por detrás de los dos dispositivos, nunca por sus pies de foto. El mismo
 * para las cinco: medido de 360 a 960 px, el móvil ocupa del 25 al 47 % de la escena y el portátil del 67 al 73 %.
 */
const TRAZO_MOVIL = 'M50 0 C 50 5, 97.6 2, 97.6 8 L 97.6 26 C 97.6 33, 70 32, 50 33 S 2.4 33, 2.4 40 L 2.4 63 C 2.4 69.5, 20 69.5, 50 70 S 97.6 70.5, 97.6 76 L 97.6 93.5 C 97.6 98, 50 96, 50 100';

// El degradado del hilo va y viene: cada escena lo empieza en el color en que lo dejó la anterior.
const COLORES = ['#5fd4c4', '#8fb8f0', '#d9a3e6', '#f49ab8'];

function Hilo({ id, vuelta }: { id: IdEscena; vuelta: boolean }) {
  const colores = vuelta ? [...COLORES].reverse() : COLORES;
  return (
    <svg className="fe27-hilo fe27-escena-hilo" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`hilo-${id}`} x1="0" x2="0" y1="0" y2="1">
          {colores.map((c, i) => <stop key={c} offset={i / 3} stopColor={c} />)}
        </linearGradient>
      </defs>
      <path className="fe27-hilo-ancho" stroke={`url(#hilo-${id})`} d={TRAZOS[id]} vectorEffect="non-scaling-stroke" />
      <path className="fe27-hilo-movil" stroke={`url(#hilo-${id})`} d={TRAZO_MOVIL} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const DISCIPLINAS = [
  { id: 'reformer', nombre: 'Reformer' }, { id: 'mat', nombre: 'Mat' }, { id: 'yoga', nombre: 'Yoga' }, { id: 'barre', nombre: 'Barre' },
] as const;

/** Las disciplinas del buscador, para tocar: cada una enseña su captura. Son radios nativos: funciona sin JavaScript. */
function Buscador() {
  return (
    <fieldset className="fe27-disciplinas">
      <legend>Prueba a buscar</legend>
      <div className="fe27-disciplinas-fila">
        {DISCIPLINAS.map((d, i) => (
          <label key={d.id}><input type="radio" name="disciplina" value={d.id} defaultChecked={i === 0} /><span>{d.nombre}</span></label>
        ))}
      </div>
      <Iphone ancho={300}>
        {DISCIPLINAS.map((d) => (
          <CapturaApp key={d.id} nombre={`web-estudios-${d.id}`} dato={d.id} alt={`tentare.app/estudios con «${d.nombre}» elegido: estudios de ejemplo con su foto, su dirección y sus clases`} />
        ))}
      </Iphone>
    </fieldset>
  );
}

const PANTALLAS: Record<IdEscena, { ella: ReactNode; tu: ReactNode }> = {
  descubrir: {
    ella: <Buscador />,
    tu: <Portatil><CapturaPanel nombre="panel-origen" alt="Campañas y atribución en el panel: cada campaña con las visitas, las reservas y los clientes nuevos que ha traído" /></Portatil>,
  },
  reservar: {
    ella: (
      <>
        <Iphone ancho={300}><CapturaApp nombre="web-asegura" alt="La página de reservas de un estudio de ejemplo: la clase elegida, la dirección del estudio y el enlace «Cómo llegar»" /></Iphone>
        <span className="fe27-correo"><CapturaApp nombre="correo-reserva" alto={1100} alt="El correo «Reserva confirmada», con la marca del estudio, la clase, la hora, la dirección y el plazo de cancelación" /></span>
      </>
    ),
    tu: <Portatil><CapturaPanel nombre="panel-semana" alt="El calendario del panel en vista semana, con clases de Reformer, Mat, Yoga y Barre y sus plazas ocupadas" /></Portatil>,
  },
  contratar: {
    ella: <Iphone ancho={300}><CapturaApp nombre="app-tienda" alt="La tienda de la app: una cuota y un bono de ejemplo, con su precio, su precio por clase y para qué clases sirven" /></Iphone>,
    tu: <Portatil><CapturaPanel nombre="panel-contratadas" alt="Membresías contratadas en el panel: cada cliente con su cuota o bono, su saldo y su próximo cobro" /></Portatil>,
  },
  llegar: {
    ella: <Iphone ancho={300}><CapturaApp nombre="app-qr" alt="El código QR de acceso de una clienta de ejemplo en la app" /></Iphone>,
    tu: <Iphone ancho={300}><CapturaApp nombre="manager-acceso" alt="Tentare Manager en el móvil del estudio: el código leído, la clase de la clienta y su asistencia registrada" /></Iphone>,
  },
  gestionar: {
    ella: <Iphone ancho={300}><CapturaApp nombre="manager-negocio" alt="Tentare Manager en el móvil: lo cobrado este mes frente al anterior y quién debe dinero" /></Iphone>,
    tu: <Portatil><CapturaPanel nombre="panel-inicio" alt="El Inicio del panel de un estudio de ejemplo: las cifras de los últimos 30 días y lo que pide atención" /></Portatil>,
  },
};

function UnaEscena({ e, i }: { e: Escena; i: number }) {
  const p = PANTALLAS[e.id];
  return (
    <section id={e.id} className="fe27-escena" data-escena={e.id} aria-labelledby={`${e.id}-t`}>
      <Hilo id={e.id} vuelta={i % 2 === 1} />
      <div className="fe-envoltura fe27-escena-rejilla">
        <header className="fe27-escena-cab">
          <p className="fe27-escena-hora"><span className="fe-oculto">Escena {i + 1} de {ESCENAS_2027.length}. </span><time>{e.hora}</time></p>
          <h2 id={`${e.id}-t`} className="fe-cartel">{e.titulo}</h2>
        </header>
        <p className="fe27-escena-texto fe-rv">{e.texto}</p>
        <figure className="fe27-punta" data-punta="ella">
          {p.ella}
          <figcaption><b>{e.id === 'gestionar' ? 'En tu móvil' : 'Lo que ve ella'}</b> {e.ella}</figcaption>
        </figure>
        <figure className="fe27-punta" data-punta="tu">
          {p.tu}
          <figcaption><b>{e.id === 'gestionar' ? 'En tu ordenador' : 'Lo que ves tú'}</b> {e.tu}</figcaption>
        </figure>
        <div className="fe27-escena-pie">
          <h3>Lo hace posible</h3>
          <ul>
            {e.novedades.map((id) => {
              const n = NOVEDADES.get(id)!;
              return <li key={id}><a href={`#${id}`}>{CAJAS_2027[id]?.producto ?? n.titulo}</a></li>;
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function Escenas() {
  return (
    <div className="fe27-dia">
      {ESCENAS_2027.map((e, i) => <UnaEscena key={e.id} e={e} i={i} />)}
    </div>
  );
}
