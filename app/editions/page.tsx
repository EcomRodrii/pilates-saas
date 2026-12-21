import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { EDICIONES, RUTA_ARCHIVO } from '@/lib/editions/registro';
import { aprobadasDe, estadoEdicion, VARIABLE_APROBADAS } from '@/lib/editions/publicacion';
import { claveConfigurada, COOKIE_VISTA_PREVIA, VARIABLE_CLAVE_VISTA_PREVIA, vistaPreviaValida } from '@/lib/editions/vista-previa';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import { CabeceraEditions } from '@/components/editions/cabecera';
import { AvisoVistaPrevia } from '@/components/editions/aviso-vista-previa';
import { Estanteria, type EdicionEnEstante } from '@/components/editions/estanteria';
import { CAPITULOS_2027 } from '@/lib/editions/2027/contenido';
import { CAJAS_2027, CAJAS_PORTADA_2027, type Caja } from '@/lib/editions/2027/cajas';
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

// Las cajas de la portada de Invierno 26: sus seis capítulos (lib/edicion/invierno-26.ts).
const CAJAS_INVIERNO: Caja[] = [
  { etiqueta: ['App'], icono: 'movil', tono: 'azul' },
  { etiqueta: ['Calendario'], icono: 'calendario', tono: 'turquesa' },
  { etiqueta: ['Cobros'], icono: 'tarjeta', tono: 'violeta' },
  { etiqueta: ['Equipo'], icono: 'usuarios', tono: 'rosa' },
  { etiqueta: ['Tu', 'web'], icono: 'mundo', tono: 'lima' },
  { etiqueta: ['250+'], icono: 'chispas', tono: 'sol' },
  { etiqueta: ['Seguridad'], icono: 'escudo', tono: 'azul' },
];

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
    slug: e.slug, ruta: e.ruta, portada: e.portada, marca: e.marca, periodo: e.periodo, lema: e.lema, url: urlDe(e.ruta),
    fecha: fecha.format(new Date(`${e.fecha}T12:00:00Z`)),
    estado: estado === 'publicada' ? null : `Vista previa · ${estado === 'programada' ? 'aprobada' : 'sin aprobar'}`,
    ...(e.portada === '2027'
      ? {
          titulo: e.lema,
          cajas: CAJAS_PORTADA_2027.map((id) => CAJAS_2027[id]),
          // El reverso: los lanzamientos de la edición, por su nombre de producto.
          reverso: CAPITULOS_2027.flatMap((c) => c.lanzamientos.map((n) => CAJAS_2027[n.id]?.producto ?? n.titulo)),
        }
      : {
          titulo: e.periodo,
          cajas: CAJAS_INVIERNO,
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
