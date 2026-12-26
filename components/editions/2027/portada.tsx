import { edicionPorSlug } from '@/lib/editions/registro';
import { FotoEdicion } from './foto';
import { Pegatina } from './pegatina';

const EDICION = edicionPorSlug('2027')!;

// La portada: el título pintado en la pared del estudio y un hilo —el degradado de Tentare— que lo subraya, se enchufa al
// móvil que descansa en el reformer y sigue hacia abajo, por las cinco escenas. Foto, título e hilo comparten un mismo
// lienzo (.fe27-mural, con la proporción de la foto), así que a cualquier ancho cada cosa cae en su sitio.
export function PortadaEdicion({ novedades }: { novedades: number }) {
  return (
    <section id="portada" className="fe27-portada" aria-labelledby="fe27-titulo">
      <div className="fe27-escenario">
        <div className="fe27-mural">
          <FotoEdicion clave="portada" prioridad sizes="(max-width: 700px) 230vw, 100vw" className="fe27-mural-foto" alt="Un estudio con reformers de madera al atardecer; en el carro del primero descansa un móvil" />
          {/* Dos tramos: el que llega al móvil y el que sale de él. Entre medias, el móvil lo tapa. */}
          <svg className="fe27-hilo fe27-mural-hilo" viewBox="0 0 1672 941" aria-hidden="true">
            <defs>
              <linearGradient id="fe27-hilo-p" x1="0" x2="1" y1="0" y2="0.6">
                <stop offset="0" stopColor="#5fd4c4" /><stop offset="0.42" stopColor="#8fb8f0" /><stop offset="0.74" stopColor="#d9a3e6" /><stop offset="1" stopColor="#f49ab8" />
              </linearGradient>
              <linearGradient id="fe27-hilo-m" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#f49ab8" /><stop offset="0.5" stopColor="#8fb8f0" /><stop offset="1" stopColor="#5fd4c4" /></linearGradient>
            </defs>
            <path pathLength={1} stroke="url(#fe27-hilo-p)" d="M58 432 C 260 424, 560 440, 780 430 C 980 420, 1010 330, 960 318 C 905 306, 890 420, 985 500 C 1080 580, 1190 560, 1184 690" />
            <path pathLength={1} stroke="url(#fe27-hilo-p)" className="fe27-hilo-2" d="M1142 768 C 1120 850, 836 850, 836 960" />
            {/* En el móvil se ve otro trozo de la foto: su centro está más a la derecha. */}
            <path pathLength={1} stroke="url(#fe27-hilo-m)" className="fe27-hilo-2 fe27-hilo-2-movil" d="M1142 768 C 1130 850, 1034 850, 1034 960" />
          </svg>
        </div>
        <h1 id="fe27-titulo" className="fe27-mural-titulo">
          <span>Conecta</span> <span>a tu cliente</span>
        </h1>
        <Pegatina className="fe27-portada-sello" />
      </div>
      <div className="fe27-portada-pie">
        <svg className="fe27-hilo fe27-pie-hilo" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="fe27-hilo-ancho" stroke="#5fd4c4" vectorEffect="non-scaling-stroke" d="M50 0 V100" />
          <path className="fe27-hilo-movil" stroke="#5fd4c4" vectorEffect="non-scaling-stroke" d="M50 0 C 50 18, 97.6 6, 97.6 30 L 97.6 74 C 97.6 96, 50 82, 50 100" />
        </svg>
        <p><b>{EDICION.marca} <span aria-hidden="true">|</span> {EDICION.periodo}</b></p>
        <p>Cinco escenas, ocho capítulos y {novedades} novedades para que tu estudio esté donde están tus clientes.</p>
        <a href="#descubrir" className="fe27-portada-baja">Empezar por la primera escena</a>
      </div>
    </section>
  );
}
