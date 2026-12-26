import type { Visual as TipoVisual } from '@/lib/editions/2027/contenido';
import { Iphone, Portatil } from '../dispositivos';
import { CapturaApp, CapturaPanel } from './capturas';

// Cada lanzamiento declara su visual en el contenido; aquí se resuelve a su pieza. Un tipo nuevo sin pieza no compila.
// TODO lo que sale aquí es una captura real de Tentare (la app del cliente, el panel o Tentare Manager), hecha con
// e2e/editions-capturas.spec.ts sobre datos inventados: ninguna pantalla está redibujada a mano. Lo que ya se ve en una
// de las cinco escenas no se repite.

function Moviles({ pantallas }: { pantallas: { nombre: string; alt: string }[] }) {
  return (
    <div className="fe27-moviles" data-n={pantallas.length}>
      {pantallas.map((p) => <Iphone key={p.nombre} ancho={280}><CapturaApp nombre={p.nombre} alt={p.alt} /></Iphone>)}
    </div>
  );
}
const Panel = ({ nombre, alt }: { nombre: string; alt: string }) => <Portatil><CapturaPanel nombre={nombre} alt={alt} /></Portatil>;

const PIEZAS: Record<TipoVisual, () => React.ReactNode> = {
  'app-inicio': () => <Moviles pantallas={[{ nombre: 'app-inicio', alt: 'El Inicio de la app Tentare en un estudio de ejemplo: la próxima clase reservada, su hora, su sala y las reservas completadas' }]} />,
  'app-capturas': () => (
    <Moviles pantallas={[
      { nombre: 'app-clases', alt: 'La pestaña Clases de la app: la semana en una fila y cada clase con su instructor, su sala y sus plazas' },
      { nombre: 'app-membresias', alt: '«Mis membresías»: el bono con las sesiones que quedan, los próximos momentos y los recibos' },
    ]} />
  ),
  'demo-buscador': () => <Moviles pantallas={[{ nombre: 'app-buscar', alt: 'El buscador de estudios de la app Tentare: cada estudio de ejemplo con su foto, su logo y sus próximas horas para reservar' }]} />,
  'demo-amigas': () => <Moviles pantallas={[{ nombre: 'app-amigas', alt: 'Amigas en la app: una solicitud para conectar, una invitación a ir juntas a Reformer y la lista de amigas' }]} />,
  constancia: () => <Moviles pantallas={[{ nombre: 'app-ranking', alt: 'Constancia en la app: el reto del mes, el marco que se gana y las semanas activas' }]} />,
  'crear-clase': () => <Panel nombre="panel-crear-clase" alt="Crear clase en el panel: el tipo elegido con lo que trae, el horario y cada cuánto se repite" />,
  manager: () => (
    <Moviles pantallas={[
      { nombre: 'manager-llegadas', alt: 'Tentare Manager para recepción: las llegadas de la clase de ahora y el botón de escanear' },
      { nombre: 'manager-instructor', alt: 'Tentare Manager para un instructor: sus clases de hoy, con la hora, la sala y las plazas' },
    ]} />
  ),
  membresias: () => <Panel nombre="panel-membresias" alt="Membresías en el panel: el catálogo de cuotas y bonos con su precio" />,
  'reglas-cuota': () => <Panel nombre="panel-cuota" alt="Las condiciones de una cuota en el panel: dos clases por semana, qué pasa si cancela fuera de plazo, la matrícula y las clases incluidas" />,
  rendimiento: () => <Panel nombre="panel-rendimiento" alt="Rendimiento en el panel: el resumen del estudio, los clientes que vienen menos y las clases con hueco" />,
  'demo-autopilot': () => <Panel nombre="panel-autopilot" alt="Autopilot en el panel: en pausa hasta activarlo, con sus límites y cada tipo de mensaje con o sin aprobación" />,
  'demo-apariencia': () => <Panel nombre="panel-apariencia" alt="Apariencia de tu app en el panel: el estilo, la tipografía y la vista previa de la app del cliente" />,
  'demo-firma': () => <Panel nombre="panel-altas" alt="Firma de acuerdos al reservar, en Configuración: activada, con cuándo se firma y el texto que escribe el estudio" />,
};

/** Las que llevan móviles caben en una columna estrecha; las del panel piden la ancha. */
export const esDePanel = (t: TipoVisual) => ['crear-clase', 'membresias', 'reglas-cuota', 'rendimiento', 'demo-autopilot', 'demo-apariencia', 'demo-firma'].includes(t);

export function Visual({ tipo }: { tipo: TipoVisual }) {
  const Pieza = PIEZAS[tipo];
  return <Pieza />;
}
