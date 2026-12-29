import 'server-only';
import { resolverApariencia, type AparienciaApp } from '@/lib/student/apariencia';
import type { BannerApp } from '@/lib/banner-app';
import { getStudioSeoResultado } from '@/lib/studio-seo';
import { imagenDeEstudio } from '@/lib/imagenes-por-defecto';
import type { StudioConfig } from '@/lib/student/tipos';

// Carga del estudio para la Student PWA, EN SERVIDOR y sin god-context.
//
// El paquete de diseño resuelve esto con una constante (`config/studio.ts`) y
// su propio comentario dice qué hay que hacer: «en producción la sirve el
// backend (por slug/dominio) … mantener la forma de StudioConfig». Eso es lo
// que hace esta función.
//
// ⚠️ Deliberadamente NO pasa por `StudioProvider` (lib/studio-context.tsx, 4.973
// líneas, compartido con el panel). La app de la alumna necesita seis campos
// del estudio, no ciento cincuenta, y heredar ese contexto significaba heredar
// su ciclo de carga, su polling y sus escrituras de administración. `getStudioSeo`
// ya está cacheada por request con `React.cache`, así que el layout y
// `generateMetadata` comparten una sola consulta.

/** Campos del diseño que hoy NO tienen columna propia en `studios`. */

export interface EstudioStudent extends StudioConfig {
  /** Su app de la App Store, si está publicada (la pone el layout: `appDeTiendaPublicada`). */
  appTienda?: { id: string; url: string } | null;
  /** Id interno. NO se manda al cliente como autorización: la identidad sale
   *  siempre del JWT (ver `socioAutenticado`). Viaja porque las rutas públicas
   *  lo piden en el body como dato de enrutado, igual que hace /reservar. */
  id: string;
  /** Color de marca del estudio. Alimenta la familia de acento del diseño
   *  (lib/student/tema.ts); ningún componente lo lee directo. */
  colorPrimario: string;
  /** Estilo, tipografía, botón y encuadre que eligió el estudio (lib/student/apariencia.ts). */
  apariencia: AparienciaApp;
  /** El banner que el estudio ha puesto en Inicio, si lo ha puesto. */
  banner?: BannerApp | null;
  /** ¿Se pinta lo elegido en «Apariencia»? Ausente = sí. Ver `aparienciaAplicada`. */
  aparienciaAplicada?: boolean;
  /** Gate de página oculta, que el layout tiene que respetar igual que /reservar.
   *  La huella de la clave NO va aquí: este objeto llega al cliente
   *  (`StudentProvider`), y el layout la lee de `getStudioSeo` en servidor. */
  paginaOculta: boolean;
}

/**
 * Devuelve `null` si el slug no existe — el layout lo convierte en `notFound()`.
 *
 * `colorPrimario` alimenta la familia de acento (lib/student/tema.ts). El resto
 * de tokens del diseño son fijos y viven en `student.css`.
 */
/**
 * `null` = este slug no es de ningún estudio → 404 legítimo.
 * `'no-disponible'` = no hemos podido preguntarlo → error, NUNCA 404.
 *
 * La diferencia importa: un 404 le dice a la clienta que su estudio no existe,
 * se comparte y se indexa. Un parpadeo de la base de datos no puede producir
 * eso. Ver `getStudioSeoResultado`.
 */
export async function cargarEstudio(slug: string): Promise<EstudioStudent | null | 'no-disponible'> {
  const r = await getStudioSeoResultado(slug);
  if (!r.estudio) return r.causa === 'no-disponible' ? 'no-disponible' : null;
  const s = r.estudio;

  return {
    id: s.id,
    slug: s.slug,
    nombre: s.nombre,
    ciudad: s.ciudad ?? '',
    direccion: s.direccion ?? '',
    // `logoUrl: null` es significativo en el diseño: activa el monograma con
    // las iniciales (`StudioHeader`). No se rellena con un placeholder.
    logoUrl: s.logoUrl,
    iconoMarcaUrl: s.faviconUrl,
    // Foto de portada del estudio o, si no ha subido ninguna, una de las diez
    // del repo (`lib/imagenes-por-defecto.ts`). Sin esto, el héroe de la
    // pantalla de acceso sale en negro para todo estudio recién dado de alta —
    // que es justo el primer contacto de su primera clienta. La `semilla` es
    // el slug: así cada estudio recibe SIEMPRE la misma, y no una distinta en
    // cada carga.
    // ⚠️ `imagenBienvenidaUrl`, NO `fotoUrl`. Esto pintaba
    // `studios.foto_url`, que es la foto de perfil de LA PROPIETARIA: la sube
    // en Configuración → Mi perfil, se guarda en el bucket `avatars` como
    // `admin-studio-…` y de ahí salía a la portada de la app de sus alumnas.
    //
    // Lo vio el fundador abriendo la app en su iPhone: el héroe era un primer
    // plano de una cara. En producción le pasaba a los dos únicos estudios con
    // `foto_url` puesta.
    //
    // Y el propio `lib/types.ts` ya lo avisaba, palabra por palabra:
    // «Deliberadamente separada de `fotoUrl` (foto de perfil de la propietaria,
    // solo panel): compartir un campo hacía que subir una selfie para el
    // sidebar la enseñara de golpe a toda socia del estudio». La separación
    // existía; lo que faltaba es que esta capa leyera el campo bueno — que ni
    // siquiera viajaba, porque `studio-seo` no lo seleccionaba.
    fotoPortada: imagenDeEstudio('portada', s.imagenBienvenidaUrl, s.slug),
    telefono: s.telefono ?? '',
    email: s.email ?? '',
    // El backend no clasifica el estudio por disciplina: `tipos_clase` es libre
    // por estudio. El diseño usa esto solo como etiqueta, así que se deja vacío
    // en vez de inventar una clasificación que no existe.
    disciplinas: [],
    // La del estudio, no una constante: la app la enseña («gratis hasta X h
    // antes»). Sigue siendo el TRAMO BASE de la cascada — un tipo de clase
    // puede tener la suya, y esa viaja en `Clase.ventanaCancelacionHoras` —, y
    // quien decide al cancelar es siempre el servidor.
    politicaCancelacionHoras: s.cancelacionVentanaHoras,
    devuelveBonoTarde: s.cancelacionDevolverBonoTardia === true,
    // Igual: base del estudio; `permite_lista_espera` admite override por tipo
    // de clase y la disponibilidad real la devuelve `reservar_plaza`.
    soportaListaEspera: s.permiteListaEspera,
    // Plaza fija desde la app: solo si el estudio lo permite (Configuración →
    // «Peticiones desde su app»). Nada más que el botón; el servidor decide.
    puedePedirPlazaFija: s.plazaFijaSolicitarDesdeApp,
    puedePedirPausa: s.plazaFijaPausaDesdeApp,
    plazaFijaAutomatica: s.plazaFijaAprobacionAutomatica,
    // Solo decide si la app pregunta; la puerta es `/api/public/preguntas-alta`.
    pideDatosExtra: s.preguntasAltaActivas,
    // Solo decide si se enseña la sección; el QR lo da `/api/public/qr-acceso`.
    qrAcceso: s.controlAccesoQr,
    ondemandActivo: s.ondemandActivo === true,
    aperturaSuaveHasta: s.aperturaSuaveHasta,
    // Se pasa CRUDO (puede ser null): el respaldo lo pone `nombreCreditos`
    // en el momento de pintar, para que panel y portal usen la misma palabra.
    creditosNombre: s.creditosNombre,
    // Los escribe el estudio en Configuración; vacío = la home no los pinta.
    lema: s.lema,
    fraseHeroe: s.fraseHeroe,
    fraseManuscrita: s.fraseManuscrita,
    subtituloHeroe: s.subtituloHeroe,
    tituloAcceso: s.tituloAcceso,
    normasTexto: s.normasTexto,
    avisoLegal: s.avisoLegal ?? null,
    politicaDevoluciones: s.politicaDevoluciones ?? null,
    muestraProgreso: s.appMuestraProgreso,
    pideValoracion: s.appPideValoracion,
    tema: {},
    colorPrimario: s.colorPrimario,
    apariencia: resolverApariencia(s.aparienciaApp),
    banner: s.bannerApp ?? null,
    aparienciaAplicada: s.aparienciaAplicada !== false,
    paginaOculta: s.paginaOculta,
  };
}
