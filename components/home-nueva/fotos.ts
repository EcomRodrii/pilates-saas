// Las fotos y las capturas de la web pública, en UN sitio: fichero, medidas, texto alternativo y título. De aquí salen el <img> (./foto.tsx),
// los datos estructurados de imagen (lib/seo/imagenes-web.ts) y el mapa del sitio. Los derivados (AVIF + WebP) viven en public/landing-nueva/.
//
// Cómo se da de alta una imagen: nombre de fichero que la describa (minúsculas y guiones), `alt` con lo que se ve, `titulo` corto y ningún
// derivado por encima de 150 KB (lo vigila lib/seo/imagenes-web.test.ts). Sin imports: lo leen también las pruebas y el mapa del sitio.
export interface DatosFoto {
  archivo: string;
  anchos: readonly number[];
  ancho: number;
  alto: number;
  /** Lo que se ve, para quien no la ve y para los buscadores. */
  alt: string;
  /** Refuerzo breve: sale al dejar el ratón encima. */
  titulo: string;
  /** Hecha por Tentare (captura del producto o fondo propio). Las fotos no lo llevan: no consta quién las hizo. */
  propia?: boolean;
  /** El fichero para pantallas de hasta 600 px. */
  movil?: { archivo: string; anchos: readonly number[]; sizes?: string };
}

/** Una pantalla del panel. En móvil, la pantalla del móvil: la de escritorio a 340 px no se lee. */
const producto = (nombre: string, titulo: string, alt: string): DatosFoto => {
  const archivo = `${nombre}-software-estudio-pilates`;
  return { archivo, anchos: [1000, 1800], ancho: 1440, alto: 895, alt, titulo, propia: true, movil: { archivo: `${archivo}-movil`, anchos: [480, 780], sizes: '78vw' } };
};

const dia = (archivo: string, titulo: string, alt: string): DatosFoto => ({ archivo, anchos: [480, 900], ancho: 900, alto: 1125, alt, titulo });

export const FOTOS = {
  // El fondo del héroe. `movil`: recorte vertical (600×941 del centro) para pantallas de hasta 600 px.
  hierba: { archivo: 'textura-hierba-verde', anchos: [1280, 1672, 2400], ancho: 1672, alto: 941, alt: 'Hierba verde peinada en ondas, vista desde arriba', titulo: 'Tentare, software para estudios de Pilates, yoga y barre', movil: { archivo: 'textura-hierba-verde-movil', anchos: [400, 600] } },
  // Las del día y la del cierre las aportó el fundador el 24-dic-2026 (recortadas a 4:5 y 6:5).
  diaAntes: dia('dos-amigas-abrazadas-reformer-estudio-pilates', 'Antes de la clase de reformer', 'Dos amigas se ríen abrazadas sobre un reformer, en un estudio de Pilates con mucha luz'),
  diaClase: dia('instructora-explica-ejercicio-clase-pilates', 'Al empezar la clase', 'Una instructora explica un ejercicio a dos personas antes de empezar la clase'),
  diaDespues: dia('grupo-charlando-esterillas-despues-de-clase', 'Al terminar la clase', 'Un grupo charla y se ríe sentado en las esterillas al terminar la clase'),
  diaFuera: dia('mujer-con-bolsa-del-estudio-y-bebida', 'De camino a casa', 'Una mujer camina con una bolsa de tela al hombro y una bebida, delante de una pared rosa'),
  comunidad: { archivo: 'comida-al-aire-libre-grupo-del-estudio', anchos: [700, 1200], ancho: 1200, alto: 1000, alt: 'Un grupo con ropa de entrenar comparte una comida al aire libre', titulo: 'La gente de tu estudio' },
  retrato: { archivo: 'mujer-auriculares-ojos-cerrados-luz-natural', anchos: [800, 1600], ancho: 1672, alto: 941, alt: 'Una mujer con auriculares cierra los ojos al sol, junto a una ventana', titulo: 'Un rato para ti' },
  // Cierres de las páginas interiores.
  meditacion: { archivo: 'dos-mujeres-meditando-clase-de-yoga', anchos: [800, 1400], ancho: 1400, alto: 788, alt: 'Dos mujeres meditan sentadas en sus esterillas, con luz cálida de tarde', titulo: 'Clase de yoga al atardecer' },
  postura: { archivo: 'mujer-estirando-espalda-en-el-suelo', anchos: [640, 1100], ancho: 1100, alto: 1164, alt: 'Una mujer estira la espalda apoyada en las manos, sobre un fondo naranja', titulo: 'Estiramiento en el suelo' },
  alumna3: { archivo: 'selfie-espejo-reformer-estudio-pilates', anchos: [480, 761], ancho: 761, alto: 1280, alt: 'Una clienta se hace una foto en el espejo, de rodillas sobre un reformer', titulo: 'Foto en el espejo del estudio' },
  // El Inicio del panel, en el héroe. La misma imagen en el móvil: ahí es un detalle de la portada, no algo que haya que leer.
  panel: { archivo: 'panel-software-gestion-estudio-pilates', anchos: [1000, 1800], ancho: 1440, alto: 800, titulo: 'El panel de Tentare', propia: true,
    alt: 'El Inicio del panel de Tentare, con datos de ejemplo: reservas, ingresos, clientes nuevos y ocupación de los últimos 30 días' },
  // Capturas del panel (e2e/landing-panel-capturas.spec.ts → scripts/landing-panel-capturas.mjs).
  productoCalendario: producto('calendario-clases', 'Calendario de clases', 'Calendario semanal del panel de Tentare: las clases de cada día con sus plazas, su instructor y la ocupación arriba'),
  productoCobros: producto('cobros-cuotas', 'Cobros y cuotas', 'Pantalla de cobros del panel de Tentare: lo cobrado este mes, lo que deben los clientes y las próximas cuotas'),
  productoClientes: producto('clientes-bonos', 'Clientes y bonos', 'Listado de clientes del panel de Tentare: el plan de cada persona, lo que le queda, su última clase y la próxima'),
  productoInformes: producto('informes-ingresos-ocupacion', 'Informes de ingresos y ocupación', 'Informes del panel de Tentare: lo cobrado en el mes, la ocupación y el desglose por cuotas y bonos'),
  productoEquipo: producto('equipo-instructores', 'Equipo de instructores', 'Pantalla de equipo del panel de Tentare: cada instructor con sus clases de la semana y su ocupación'),
  productoFicha: producto('ficha-cliente', 'Ficha de cliente', 'Ficha de un cliente en el panel de Tentare: su plan, sus reservas, su asistencia y sus pagos'),
  productoPlanes: producto('bonos-membresias', 'Bonos y membresías', 'Membresías del panel de Tentare: cada cuota, bono y clase suelta con sus sesiones y su precio'),
  productoCaja: producto('tpv-caja', 'TPV y caja', 'La Caja del panel de Tentare: el catálogo de bonos y productos y el ticket con el IVA desglosado'),
  productoFichajes: producto('control-horario', 'Control horario', 'Control horario del panel de Tentare: las jornadas del equipo y las horas de cada clase'),
  traerDatos: { archivo: 'importar-clientes-excel-software-estudio-pilates', anchos: [760, 1200], ancho: 1560, alto: 1380, titulo: 'Traer los datos de otro programa', propia: true,
    alt: 'Pantalla «Traer mis datos» del panel de Tentare: se arrastran los archivos, se revisa el plan, se confirma y se puede deshacer',
    movil: { archivo: 'importar-clientes-excel-software-estudio-pilates-movil', anchos: [480, 780], sizes: '78vw' } },
} satisfies Record<string, DatosFoto>;

export type NombreFoto = keyof typeof FOTOS;

export const rutaFoto = (archivo: string, ancho: number, ext: 'avif' | 'webp') => `/landing-nueva/${archivo}-${ancho}.${ext}`;
