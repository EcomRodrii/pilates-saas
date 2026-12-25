// Las tres fotos de disciplina que dio el fundador (25-dic-2026), recortadas sobre blanco. Aparte de ./piezas.tsx para que las lean también
// los datos estructurados de imagen y el mapa del sitio (lib/seo/imagenes-web.ts). Las cuadradas de tarjetas y miniaturas llevan el mismo
// nombre en public/producto/portadas/ (scripts/funcionalidades-portadas.mjs).
export const DISCIPLINAS = {
  pilates: {
    path: '/soluciones/programa-de-gestion-para-estudio-de-pilates',
    archivo: 'gestion-estudio-pilates-reformer', anchos: [560, 975], ancho: 975, alto: 1236,
    titulo: 'Gestión de un estudio de Pilates',
    alt: 'Una clienta de rodillas sobre un reformer de madera, con las manos en la barra de pies, en un estudio de Pilates',
  },
  yoga: {
    path: '/soluciones/estudio-de-yoga',
    archivo: 'gestion-estudio-yoga', anchos: [380, 570], ancho: 570, alto: 1010,
    titulo: 'Gestión de un estudio de yoga',
    alt: 'Una clienta de espaldas, sentada con las piernas cruzadas y las manos juntas por encima de la cabeza, en una clase de yoga',
  },
  barre: {
    path: '/soluciones/estudio-de-barre',
    archivo: 'gestion-estudio-barre', anchos: [560, 930], ancho: 930, alto: 1200,
    titulo: 'Gestión de un estudio de barre',
    alt: 'Una clienta de puntillas con las manos en la barra y una pelota sujeta tras la rodilla, en una clase de barre',
  },
} as const;

export type Disciplina = keyof typeof DISCIPLINAS;
export const rutaDisciplina = (d: Disciplina, ancho: number, ext: 'avif' | 'webp') => `/producto/disciplinas/${DISCIPLINAS[d].archivo}-${ancho}.${ext}`;
export const disciplinaDe = (path: string) => (Object.keys(DISCIPLINAS) as Disciplina[]).find((d) => DISCIPLINAS[d].path === path);
