import type { Metadata } from 'next';
import Link from 'next/link';
import { HubShell } from '@/components/web/hub/Hub';
import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { FaqStructuredData, PageBreadcrumb } from '@/components/recursos/ArticleStructuredData';
import { FAQ_DESARROLLADORES } from '@/lib/seo/faq-hubs';
import { paginaDe, urlDe } from '@/lib/seo/paginas';
import { RUTAS } from '@/lib/api-publica/openapi';
import './guia.css';

const pagina = paginaDe('/desarrolladores')!;
const url = urlDe('/desarrolladores');
export const metadata: Metadata = {
  title: pagina.titulo, description: pagina.descripcion,
  alternates: { canonical: url },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url },
  twitter: { card: 'summary_large_image', title: pagina.titulo, description: pagina.descripcion },
};

export default function Desarrolladores() {
  const schema = { '@context': 'https://schema.org', '@type': 'TechArticle', '@id': `${url}#guia`,
    headline: pagina.titulo, description: pagina.descripcion, url, inLanguage: 'es-ES',
    dateModified: '2026-12-12', publisher: { '@id': `${urlDe('/')}/#organizacion` },
    author: { '@id': `${urlDe('/')}/#organizacion` },
    about: { '@id': `${urlDe('/')}/#software` },
  };
  return <HubShell fija="producto">
    <article className="api-guia">
      <OrganizationStructuredData />
      <PageBreadcrumb path="/desarrolladores" name="API y desarrolladores" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, '\\u003c') }} />
      <nav aria-label="Migas de pan"><Link href="/">Inicio</Link><span aria-hidden="true"> / </span><span>API y desarrolladores</span></nav>
      <h1>API de Tentare para desarrolladores</h1>
      <p>La API v1 permite a programas externos acceder a datos de un estudio de Tentare con autorización y permisos limitados. La documentación es pública; los datos de los clientes, reservas y cobros requieren una credencial.</p>
      <p>Revisado el <time dateTime="2026-12-12">12 de diciembre de 2026</time>. <a href="/api/v1/openapi.json">Descargar la especificación OpenAPI 3.1</a>.</p>
      <h2 id="autenticacion">Autenticación y permisos</h2>
      <p>Cada petición usa <code>Authorization: Bearer &lt;credencial&gt;</code>. El propietario puede crear claves de API de lectura en Configuración → Integraciones. Las aplicaciones autorizadas con OAuth usan sus permisos concedidos; algunas operaciones de escritura requieren OAuth. La credencial no concede más acceso que la persona que la autorizó. No existe un permiso para mover dinero.</p>
      <p>Usa el origen <code>{urlDe('/api/v1')}</code> directamente: una redirección entre dominios puede eliminar la cabecera de autorización. Guarda las claves en tu servidor.</p>
      <h2 id="identificadores">Sedes e identificadores</h2>
      <p>Una petición opera sobre una sede. Con una clave de cadena, consulta <code>GET /estudios</code> y envía el identificador de la sede en <code>Tentare-Estudio</code>. Conserva los campos <code>id</code> devueltos por la API para relacionar recursos; los nombres de personas y estudios pueden cambiar. Las URL de documentación y los identificadores de operación de OpenAPI permiten referenciar cada operación.</p>
      <h2 id="operaciones">Operaciones disponibles</h2>
      <p>Esta lista se obtiene del mismo contrato que sirve la API. Consulta en OpenAPI los parámetros, permisos y respuestas de cada operación.</p>
      <ul className="space-y-2">{Object.entries(RUTAS).flatMap(([path, item]) => Object.entries(item as Record<string, { summary?: string }>).filter(([method]) => ['get','post','put','patch','delete'].includes(method)).map(([method, op]) => <li key={`${method}-${path}`} id={`${method}_${path.replace(/[{}]/g, '').split('/').filter(Boolean).join('_')}`}><code>{method.toUpperCase()} /api/v1{path}</code> — {op.summary}</li>))}</ul>
      <h2 id="formatos">Paginación, fechas e importes</h2>
      <p>Los listados devuelven un array JSON. Usa <code>limite</code> (50 por defecto, máximo 200) y continúa con el valor de <code>X-Siguiente-Cursor</code> mientras <code>X-Hay-Mas</code> sea true. Las fechas de día usan AAAA-MM-DD en la zona horaria del estudio; los instantes, ISO 8601. Los importes se expresan en céntimos enteros y llevan moneda.</p>
      <h2 id="errores">Errores y reintentos</h2>
      <p>Un 401 indica una credencial inválida; un 403, acceso o permisos insuficientes. Un 429 requiere esperar el plazo de <code>Retry-After</code>. Conserva <code>X-Request-Id</code> para soporte. En operaciones POST compatibles, reutiliza la misma <code>Idempotency-Key</code> y el mismo cuerpo al reintentar: la clave dura 24 horas. Un 409 puede indicar que la operación sigue en curso; un 422, que la clave ya se usó con otra petición.</p>
      <h2 id="agentes">Agentes y Tentare B2Agents</h2>
      <p>La base disponible hoy es la API v1 y su contrato OpenAPI. Un agente necesita las mismas credenciales y permisos que cualquier integración. Tentare B2Agents es un proyecto futuro: esta guía no anuncia un servicio B2Agents disponible ni nuevos permisos. Las escrituras deben respetar la autorización de la persona responsable del estudio.</p>
      <h2 id="preguntas-frecuentes">Preguntas frecuentes</h2>
      <FaqStructuredData items={FAQ_DESARROLLADORES} />
      <ArticleFaq items={FAQ_DESARROLLADORES} />
      <p><Link href="/ayuda">Centro de Ayuda</Link> · <Link href="/seguridad">Seguridad</Link> · <Link href="/soporte">Soporte técnico</Link></p>
    </article>
  </HubShell>;
}
