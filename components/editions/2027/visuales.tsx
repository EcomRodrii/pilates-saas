import type { Visual as TipoVisual } from '@/lib/editions/2027/contenido';
import { AppCapturas, MovilReal, PanelReal } from './capturas';

// Cada lanzamiento declara su visual en el contenido; aquí se resuelve a su pieza. Un tipo nuevo sin pieza no compila.
// TODO lo que sale aquí es una captura real de Tentare (la app del cliente o el panel), hecha con
// e2e/editions-capturas.spec.ts sobre datos inventados: ninguna pantalla está redibujada a mano.
const PIEZAS: Record<TipoVisual, () => React.ReactNode> = {
  'iphone-bloqueo': () => <MovilReal nombre="app-inicio" alt="El Inicio de la app Tentare en un estudio de ejemplo: la próxima clase reservada, su hora y su sala" />,
  'app-capturas': AppCapturas,
  'demo-reserva': () => <MovilReal nombre="app-clases" alt="La pestaña Clases de la app: la semana en una fila y la clase reservada, con su instructora y su sala" />,
  'demo-buscador': () => <MovilReal nombre="app-buscar" alt="El buscador de estudios de la app Tentare: cada estudio de ejemplo con su foto, su logo y sus próximas horas para reservar" />,
  'demo-amigas': () => <MovilReal nombre="app-amigas" alt="Amigas en la app: una solicitud para conectar, una invitación a ir juntas a Reformer y la lista de amigas" />,
  constancia: () => <MovilReal nombre="app-ranking" alt="Constancia en la app: el reto del mes, el marco que se gana y las semanas activas" />,
  'demo-repetir': () => <PanelReal nombre="panel-calendario" alt="El calendario del panel en vista semana, con la ocupación de cada día y las clases por sala" />,
  'demo-checkin': () => <MovilReal nombre="app-qr" alt="El código QR de acceso de una cliente en la app, para enseñarlo al llegar al estudio" />,
  membresias: () => <PanelReal nombre="panel-membresias" alt="Membresías en el panel: cuotas activas, bonos vendidos, ingreso recurrente y el catálogo de tarifas" />,
  'reglas-cuota': () => <PanelReal nombre="panel-cuota" alt="Editar una tarifa en el panel: tipo de tarifa, nombre y cómo la verá el cliente" />,
  'demo-origen': () => <PanelReal nombre="panel-crecimiento" alt="«Cómo le va a tu página»: clientes nuevos por origen, con cuántos reservaron, compraron y lo que ingresaron en 30 días" />,
  'demo-autopilot': () => <PanelReal nombre="panel-autopilot" alt="Autopilot en el panel: en pausa hasta activarlo, con sus límites y cada tipo de mensaje con o sin aprobación" />,
  'demo-apariencia': () => <PanelReal nombre="panel-apariencia" alt="«Tu app» en Configuración: el estilo, la tipografía y la vista previa de la app del cliente" />,
  'demo-firma': () => <PanelReal nombre="panel-altas" alt="Altas en Configuración: contrato y privacidad, firma de acuerdos al reservar y lo que se pregunta al cliente" />,
  privacidad: () => <PanelReal nombre="panel-proteccion" alt="Protección de datos en Configuración: los controles opcionales del estudio sobre los datos de sus clientes" />,
};

export function Visual({ tipo }: { tipo: TipoVisual }) {
  const Pieza = PIEZAS[tipo];
  return <Pieza />;
}
