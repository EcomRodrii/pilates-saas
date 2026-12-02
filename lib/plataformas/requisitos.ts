// Qué tiene que hacer un estudio para empezar con Wellhub o con Urban Sports Club (USC): UNA sola lista que leen el cuadro
// que sale al conectar y el correo que se le manda. (El bloque «Quiero probar la beta» de USC y «Cómo pedir la conexión» de Wellhub
// siguen con sus propios textos; si cambias un paso aquí, mira también esos.)
//
// ⚠️ Solo lo que CONSTA por escrito: los correos de USC (Tara Harvey, 9 y 16-nov-2026), la ayuda de Wellhub («How to set up your
// CMS integration?») y lo que ya decía esta pantalla. NO se dice nada del coste del alta ni de lo que paga la plataforma por visita:
// eso lo fija cada plataforma y no consta, y el estudio lo ve en su propio portal. Cambiar un paso es comprobarlo antes.
//
// Sin alias `@/`: lo leen `node --test` y el servidor.

import type { Plataforma } from './catalogo.ts';

/** Las plataformas con requisitos propios. ClassPass no tiene conexión: se apuntan sus reservas a mano. */
export type PlataformaConRequisitos = 'URBAN_SPORTS_CLUB' | 'WELLHUB';

export interface PasoRequisito {
  texto: string;
  enlace?: { href: string; texto: string };
}

export interface RequisitosPlataforma {
  plataforma: PlataformaConRequisitos;
  /** Titular del cuadro y del correo. */
  titulo: string;
  /** Una o dos frases: dónde está hoy la conexión. Sin prometer plazos. */
  situacion: string;
  /** Lo que el estudio necesita ANTES de empezar. */
  necesitas: string[];
  /** Lo que hace el estudio, en orden. */
  pasos: PasoRequisito[];
  /** Lo que no se puede pasar por alto. */
  avisos: string[];
}

export const ENLACE_PARTNERS_USC = 'https://partners.urbansportsclub.com/';

const USC: RequisitosPlataforma = {
  plataforma: 'URBAN_SPORTS_CLUB',
  titulo: 'Para empezar con Urban Sports Club',
  situacion:
    'La conexión técnica con USC está aprobada y ahora se prueba con estudios partner. Hasta que USC confirme el lanzamiento, '
    + 'no está activa para todos: mientras tanto puedes apuntar sus reservas a mano desde la clase.',
  necesitas: [
    'Que tu estudio sea partner de Urban Sports Club: darse de alta y firmar con ellos lo hace cada estudio, con USC.',
    'Que USC active Tentare como tu software de reservas: lo hace su equipo de soporte, no es automático.',
    'Los dos IDs que te dará USC: el de proveedor y el de ubicación.',
  ],
  pasos: [
    {
      texto: 'Si todavía no eres partner, date de alta en el portal de partners de USC.',
      enlace: { href: ENLACE_PARTNERS_USC, texto: 'Portal de partners de USC' },
    },
    {
      texto: 'Si ya eres partner y quieres participar en la beta, pídelo desde Conexiones → Urban Sports Club → «Quiero probar la beta». '
        + 'Seleccionaremos los estudios participantes y coordinaremos contigo los siguientes pasos.',
    },
    {
      texto: 'Tentare comunicará a USC los estudios elegidos. USC compartirá por una hoja de Google el ID de proveedor y los IDs de '
        + 'ubicación; la activación se programa para el día siguiente.',
    },
    {
      texto: 'Antes de la activación coordinaremos el uso de las credenciales de producción y te indicaremos cómo configurar las '
        + 'plazas de USC por tipo de clase. El horario se publica con hasta 14 días de antelación.',
    },
    { texto: 'Pega en Tentare los dos IDs que te dé USC (Conexiones → Urban Sports Club) y guarda.' },
    {
      texto: 'La beta dura como máximo una semana completa desde la activación y debe terminar sin errores reportados. '
        + 'USC puede acordar acortarla si todo va bien.',
    },
  ],
  avisos: [
    'Hasta que USC confirme el lanzamiento, la integración no está activa para el resto de estudios: no la anuncies ni programes '
    + 'migraciones. Tras el lanzamiento, USC asumirá la incorporación de futuros partners.',
  ],
};

const WELLHUB: RequisitosPlataforma = {
  plataforma: 'WELLHUB',
  titulo: 'Para empezar con Wellhub',
  situacion:
    'Wellhub activa la conexión de un software cuando sus estudios se la piden desde su portal, y Tentare todavía no tiene la '
    + 'conexión abierta. Mientras tanto puedes apuntar sus reservas a mano desde la clase.',
  necesitas: [
    'Que tu estudio tenga acceso al Partner Portal de Wellhub.',
    'Pedir la integración desde ese portal: es un trámite con Wellhub, no con Tentare.',
  ],
  pasos: [
    { texto: 'Entra en tu Partner Portal de Wellhub.' },
    { texto: 'En el menú, abre Integraciones y elige tu sede.' },
    { texto: 'En el sistema de gestión elige «Others» y escribe Tentare.' },
    { texto: 'Pulsa «Request integration».' },
    { texto: 'Wellhub se pone en contacto con Tentare para activarla. Hasta entonces, apunta tú sus reservas desde la clase.' },
  ],
  avisos: [
    'No hay plazo prometido: lo que ocurre después de pedirla lo decide Wellhub. Cuantos más estudios la pidan, antes la abren.',
  ],
};

const POR_PLATAFORMA: Record<PlataformaConRequisitos, RequisitosPlataforma> = {
  URBAN_SPORTS_CLUB: USC,
  WELLHUB,
};

export function tieneRequisitos(p: Plataforma): p is PlataformaConRequisitos {
  return p === 'URBAN_SPORTS_CLUB' || p === 'WELLHUB';
}

/** Los requisitos de la plataforma, o `null` si no los tiene (ClassPass). */
export function requisitosDe(p: Plataforma): RequisitosPlataforma | null {
  return tieneRequisitos(p) ? POR_PLATAFORMA[p] : null;
}
