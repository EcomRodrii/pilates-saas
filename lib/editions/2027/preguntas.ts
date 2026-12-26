import type { PreguntaFaq } from '../../seo/faq-jsonld.ts';
import { CAPITULOS_2027, novedadesQueYaEstan } from './contenido.ts';

// Las preguntas que hace un estudio al ver la edición, respondidas en la primera frase. Lo que se lee en la página es lo
// mismo que va en los datos estructurados (components/editions/2027/datos-estructurados.tsx). Cada respuesta sale de una
// novedad de contenido.ts: si allí cambia su estado o su plan, se cambia aquí (lo vigila contenido.test.ts).

export const PREGUNTAS_2027: PreguntaFaq[] = [
  {
    q: '¿Qué es Tentare Editions 2027?',
    a: `Es la edición de novedades de Tentare, la plataforma española de gestión para estudios de Pilates, yoga y barre. Reúne ${novedadesQueYaEstan().length} novedades publicadas desde el 23 de noviembre de 2026 en ${CAPITULOS_2027.length} capítulos: la app de tus clientes, el buscador de estudios, la comunidad, el día a día, las membresías y los pagos, el crecimiento, tu marca y la confianza.`,
  },
  {
    q: '¿Están en todos los planes?',
    a: 'Casi todas. Oportunidades y Autopilot entran en los planes Estudio y Cadena, o como complemento de Founding Studio, y Tenti tiene un número de consultas al mes según el plan. Cada novedad lo dice en su ficha.',
  },
  {
    q: '¿Tengo que activar algo?',
    a: 'Algunas cosas sí. Lo que pone «Para todos los estudios» ya lo tienes; lo que pone «Lo activas tú» se enciende en el panel, y su ficha dice en qué pantalla.',
  },
  {
    q: '¿Mis clientes tienen que descargar una app?',
    a: 'No. Pueden reservar desde tu web o usar la app web en cualquier móvil, también Android. Si tienen un iPhone, además pueden descargar gratis la app Tentare en el App Store.',
  },
  {
    q: '¿Cómo encuentra mi estudio alguien que no me conoce?',
    a: 'En tentare.app/estudios, sin cuenta, por ciudad o provincia y por disciplina: Pilates Reformer, Mat, yoga o barre. Y en la app Tentare, por el nombre del estudio, la ciudad o la clase. Salen los estudios con dirección, instructor y clases.',
  },
  {
    q: '¿Qué no está todavía?',
    a: 'Wellhub no está disponible ni tiene fecha. Urban Sports Club está en beta con estudios elegidos. Y Tentare Manager es una web para el móvil de tu equipo: no está en el App Store.',
  },
];
