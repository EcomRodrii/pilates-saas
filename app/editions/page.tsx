import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { EDICIONES, RUTA_ARCHIVO } from '@/lib/editions/registro';
import { aprobadasDe, estadoEdicion, VARIABLE_APROBADAS } from '@/lib/editions/publicacion';
import { claveConfigurada, COOKIE_VISTA_PREVIA, VARIABLE_CLAVE_VISTA_PREVIA, vistaPreviaValida } from '@/lib/editions/vista-previa';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import { CabeceraEditions } from '@/components/editions/cabecera';
import { AvisoVistaPrevia } from '@/components/editions/aviso-vista-previa';
import { Portada } from '@/components/editions/portadas';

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

  return (
    <>
      <CabeceraEditions conArchivo={false} />
      <main id="contenido" className="fe-archivo">
        <div className="fe-envoltura">
          <header className="fe-archivo-cab">
            <p className="fe-mono" style={{ color: '#f0b58a', marginBottom: 22 }}>El archivo</p>
            <h1>Tentare <span className="fe-serifa">Editions</span></h1>
            <p>Las grandes actualizaciones de Tentare, contadas edición a edición.</p>
          </header>
          <ul className="fe-revistero">
            {lista.map(({ e, estado }) => (
              <li key={e.slug}>
                <Link href={e.ruta} className="fe-revista">
                  <Portada edicion={e} />
                  <span className="fe-revista-pie">
                    <strong>{e.periodo}</strong>
                    <span className="fe-mono">
                      {estado === 'publicada'
                        ? fecha.format(new Date(`${e.fecha}T12:00:00Z`))
                        : <span className="fe-revista-estado">Vista previa · {estado === 'programada' ? 'aprobada' : 'sin aprobar'}</span>}
                    </span>
                  </span>
                  <span className="fe-revista-descripcion">{e.descripcion}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </main>
      <AvisoVistaPrevia />
    </>
  );
}
