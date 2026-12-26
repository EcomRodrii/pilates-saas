import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { EDICIONES, RUTA_ARCHIVO } from '@/lib/editions/registro';
import { aprobadasDe, estadoEdicion, VARIABLE_APROBADAS } from '@/lib/editions/publicacion';
import { claveConfigurada, COOKIE_VISTA_PREVIA, VARIABLE_CLAVE_VISTA_PREVIA, vistaPreviaValida } from '@/lib/editions/vista-previa';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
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

export const metadata: Metadata = {
  title: SEO.titulo,
  description: SEO.descripcion,
  alternates: { canonical: urlDe(RUTA_ARCHIVO) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', url: urlDe(RUTA_ARCHIVO), title: 'Tentare Editions' },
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
    anio: e.fecha.slice(0, 4),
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
