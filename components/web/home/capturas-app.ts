// Las pantallas de la app del cliente que enseña la web. Datos aparte de ./piezas.tsx para que los lean también los datos estructurados de
// imagen y el mapa del sitio (lib/seo/imagenes-web.ts).
// Las de public/landing/capturas, hechas con e2e/landing-capturas.spec.ts sobre
// el estudio de muestra «Estudio Alma» (datos 100 % inventados del andamiaje de
// los e2e) y optimizadas con scripts/capturas-landing.mjs.
export const CAPTURAS_APP = {
  inicio: {
    n: 'app-alumna-inicio-v4',
    titulo: 'App del cliente: inicio',
    alt: 'Inicio de la app del cliente: la marca de su estudio, el botón de mensaje, su próxima clase, las que ha completado y accesos a su actividad y su bono',
    tinta: 'oscura',
  },
  reservar: {
    n: 'app-alumna-reservar-v4',
    titulo: 'App del cliente: reservar una clase',
    alt: 'Clases en la app del cliente: las clases de mañana con su hora, su sala, su instructor y las plazas que quedan',
    tinta: 'oscura',
  },
  miPlan: {
    n: 'app-alumna-mi-plan-v4',
    titulo: 'App del cliente: su bono y sus recibos',
    alt: 'Membresías en la app del cliente: las sesiones que le quedan y hasta cuándo, su próxima clase, la tienda y sus recibos',
    tinta: 'oscura',
  },
  elegirReformer: {
    n: 'app-alumna-elegir-reformer-v4',
    titulo: 'App del cliente: elegir el reformer',
    alt: 'El cliente reserva en la app: la clase, el bono con el que viene y el mapa de la sala para elegir su reformer',
    tinta: 'oscura',
  },
  perfil: {
    n: 'app-alumna-perfil-v4',
    titulo: 'App del cliente: su perfil',
    alt: 'Perfil en la app del cliente: sus clases, las sesiones que le quedan, sus amigas, su trayectoria y su clase fija',
    tinta: 'oscura',
  },
} as const;

/** Medidas del derivado mayor (780 px). */
export const MEDIDAS_CAPTURA_APP = { ancho: 780, alto: 1696 } as const;
export const rutaCapturaApp = (n: string, ancho: 390 | 780, ext: 'avif' | 'webp') => `/landing/capturas/${n}-${ancho}.${ext}`;
