import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { EDICIONES, RUTA_ARCHIVO } from '@/lib/editions/registro';
import { aprobadasDe, estadoEdicion, VARIABLE_APROBADAS } from '@/lib/editions/publicacion';
import { claveConfigurada, COOKIE_VISTA_PREVIA, VARIABLE_CLAVE_VISTA_PREVIA, vistaPreviaValida } from '@/lib/editions/vista-previa';
import { BASE_URL, paginaDe, urlDe } from '@/lib/seo/paginas';
import { paginaLd } from '@/lib/seo/imagenes-web';
import { JsonLd } from '@/components/editions/json-ld';
import { CabeceraEditions } from '@/components/editions/cabecera';
import { AvisoVistaPrevia } from '@/components/editions/aviso-vista-previa';
import { Estanteria, type EdicionEnEstante } from '@/components/editions/estanteria';
import { CAPITULOS_2027, novedadesQueYaEstan } from '@/lib/editions/2027/contenido';
import { CAJAS_2027 } from '@/lib/editions/2027/cajas';
import { CAPITULOS as CAPITULOS_INVIERNO, EDICION as EDICION_INVIERNO } from '@/lib/edicion/invierno-26';

// El archivo de Tentare Editions. Dinámico: qué ediciones enseña depende de la hora, de la aprobación y de si quien mira
// tiene la vista previa. La puerta (proxy.ts) ya ha decidido que el archivo se puede ver; aquí solo se filtra la lista.
export const dynamic = 'force-dynamic';

const SEO = paginaDe(RUTA_ARCHIVO)!;
// La imagen de la última edición: el archivo se abre con ella, así que cuando alguien lo comparte la imagen ya es pública.
const IMAGEN_OG = EDICIONES.find((e) => e.imagenOg)?.imagenOg;

export const metadata: Metadata = {
  title: SEO.titulo,
  description: SEO.descripcion,
  alternates: { canonical: urlDe(RUTA_ARCHIVO) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', url: urlDe(RUTA_ARCHIVO), title: 'Tentare Editions', description: SEO.descripcion, images: IMAGEN_OG ? [{ url: IMAGEN_OG, width: 1200, height: 630, alt: 'Tentare Editions' }] : undefined },
  twitter: { card: 'summary_large_image', title: 'Tentare Editions', description: SEO.descripcion, images: IMAGEN_OG ? [IMAGEN_OG] : undefined },
};

const fecha = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' });

// Fuera del componente: el instante de la petición (la página es dinámica), no un valor de render.
const instante = () => Date.now();

export default async function ArchivoEditions() {
  const ahora = instante();
  const aprobadas = aprobadasDe(process.env[VARIABLE_APROBADAS]);
  const vistaPrevia = await vistaPreviaValida(
    (await cookies()).get(COOKIE_VISTA_PREVIA)?.value,
    claveConfigurada(process.env[VARIABLE_CLAVE_VISTA_PREVIA]),
    ahora,
  );
  const lista = EDICIONES.map((e) => ({ e, estado: estadoEdicion(e, ahora, aprobadas) })).filter(({ estado }) => estado === 'publicada' || vistaPrevia);

  const estante: EdicionEnEstante[] = lista.map(({ e, estado }) => ({
    slug: e.slug, ruta: e.ruta, portada: e.portada, marca: e.marca, periodo: e.periodo, lema: e.lema, logo: e.logo, url: urlDe(e.ruta),
    fecha: fecha.format(new Date(`${e.fecha}T12:00:00Z`)),
    // El año de la edición si lo lleva por nombre (2027 se abrió el 26-dic-2026); si no, el de su fecha.
    anio: /^\d{4}$/.test(e.periodo) ? e.periodo : e.fecha.slice(0, 4),
    numero: e.numero,
    estado: estado === 'publicada' ? null : `Vista previa · ${estado === 'programada' ? 'aprobada' : 'sin aprobar'}`,
    ...(e.portada === '2027'
      ? {
          titulo: e.lema,
          pegatina: `${novedadesQueYaEstan().length} novedades`,
          // El reverso: los lanzamientos de la edición, por su nombre de producto.
          reverso: CAPITULOS_2027.flatMap((c) => c.lanzamientos.map((n) => CAJAS_2027[n.id]?.producto ?? n.titulo)),
        }
      : {
          titulo: e.periodo,
          pegatina: `Más de ${EDICION_INVIERNO.actualizaciones} actualizaciones`,
          reverso: [`Más de ${EDICION_INVIERNO.actualizaciones} actualizaciones`, ...CAPITULOS_INVIERNO.map((c) => c.nombre)],
        }),
  }));

  return (
    <>
      {/* Solo las ediciones que se están enseñando: una sin publicar tampoco se cuenta aquí. */}
      <JsonLd bloques={[
        {
          '@context': 'https://schema.org', '@type': 'BreadcrumbList',
          itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Inicio', item: BASE_URL }, { '@type': 'ListItem', position: 2, name: 'Tentare Editions', item: urlDe(RUTA_ARCHIVO) }],
        },
        paginaLd(RUTA_ARCHIVO, {
          '@type': 'CollectionPage',
          mainEntity: { '@type': 'ItemList', itemListElement: lista.map(({ e }, i) => ({ '@type': 'ListItem', position: i + 1, name: `${e.marca} ${e.periodo}: ${e.lema}`, url: urlDe(e.ruta) })) },
        }),
      ]} />
      <CabeceraEditions conArchivo={false} sobreOscuro={false} />
      <main id="contenido" className="fe-archivo">
        <header className="fe-archivo-cab">
          <h1>Tentare Editions</h1>
          <p>Todo lo nuevo en Tentare,<br />edición a edición.</p>
        </header>
        <Estanteria ediciones={estante} />
      </main>
      <AvisoVistaPrevia />
    </>
  );
}
