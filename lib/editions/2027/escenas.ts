// ─────────────────────────────────────────────────────────────────────────────
// Tentare Editions · 2027 — las cinco escenas: un martes de una clienta y del estudio al que llega.
//
// La historia es de ejemplo (Lucía, Estudio Alma y sus datos son inventados) y la página lo dice; las pantallas son
// capturas reales de Tentare. Cada escena enseña las dos puntas de la conexión —lo que ve ella y lo que ve el estudio— y
// enlaza a las novedades que la hacen posible: su texto exacto, su disponibilidad y su prueba viven en contenido.ts.
// ─────────────────────────────────────────────────────────────────────────────

export type IdEscena = 'descubrir' | 'reservar' | 'contratar' | 'llegar' | 'gestionar';

export interface Escena {
  /** Ancla: /editions/2027#<id>. */
  id: IdEscena;
  hora: string;
  /** El titular en cartel. */
  titulo: string;
  texto: string;
  /** Las dos puntas del hilo: qué se ve en cada pantalla. */
  ella: string;
  tu: string;
  /** Novedades de contenido.ts que la hacen posible, en orden. */
  novedades: string[];
}

export const ESCENAS_2027: Escena[] = [
  {
    id: 'descubrir',
    hora: '08:10',
    titulo: 'Te descubre',
    texto: 'Lucía quiere empezar esta semana. En tentare.app/estudios escribe su ciudad, elige su disciplina y ve qué estudios la dan, con su foto, su dirección y sus clases. El tuyo es uno de ellos.',
    ella: 'El buscador de estudios en la web, sin cuenta y sin descargar nada.',
    tu: 'Qué campaña, qué página y qué widget te traen clientes nuevos.',
    novedades: ['estudios-por-ciudad-y-disciplina', 'seguir-a-tu-estudio', 'de-donde-llega-cada-cliente'],
  },
  {
    id: 'reservar',
    hora: '08:12',
    titulo: 'Reserva',
    texto: 'Elige la clase de las siete de la tarde en tu página de reservas. Antes de confirmar ve dónde está tu sala y cómo llegar; después le llega el correo con la hora, la dirección y el plazo para cancelar.',
    ella: 'Tu página de reservas, con tu dirección y cómo llegar.',
    tu: 'Su plaza, en tu calendario.',
    novedades: ['mapa-al-reservar', 'correo-reserva-confirmada', 'pagina-de-reservas-a-tu-manera', 'crear-clase-en-una-pagina'],
  },
  {
    id: 'contratar',
    hora: '08:14',
    titulo: 'Se queda',
    texto: 'Un bono, una cuota al mes o su clase fija de los martes. Ve el precio, para qué clases sirve y hasta cuándo, y paga sin salir de la app.',
    ella: 'La tienda de tu estudio, con el precio por clase.',
    tu: 'Quién tiene qué, cuánto le queda y cuándo se cobra.',
    novedades: ['membresias', 'cuotas-con-tus-reglas', 'clase-fija-con-cuota-repartida', 'pausar-una-membresia'],
  },
  {
    id: 'llegar',
    hora: '18:52',
    titulo: 'Llega',
    texto: 'En la puerta enseña su código. Tú lo lees con tu móvil, compruebas su reserva y la asistencia queda apuntada. Sin lista de papel y sin teclear su nombre.',
    ella: 'Su código QR. En el iPhone, el brillo se sube solo.',
    tu: 'Tentare Manager lo lee, te dice si puede pasar y apunta que ha venido.',
    novedades: ['check-in-con-un-escaneo', 'tentare-manager', 'pasar-lista'],
  },
  {
    id: 'gestionar',
    hora: '21:05',
    titulo: 'Y tú, a casa',
    texto: 'El día cabe en una pantalla: lo que ha entrado, lo que falta por cobrar y lo que pide tu atención. Si usas Autopilot, te deja los mensajes preparados y espera a que digas que sí.',
    ella: 'Lo que ha entrado este mes y quién te debe.',
    tu: 'Tu Inicio, con los últimos 30 días y lo que falta por decidir.',
    novedades: ['rendimiento', 'campanas-y-autopilot', 'tenti-en-inicio', 'mes-a-mes'],
  },
];
