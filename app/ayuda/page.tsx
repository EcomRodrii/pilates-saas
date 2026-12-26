import { OrganizationStructuredData } from '@/components/OrganizationStructuredData';
import { PortadaAyuda } from '@/components/ayuda/PortadaAyuda';
import { ArticleFaq } from '@/components/recursos/ArticleFaq';
import { FaqStructuredData, PageBreadcrumb, PaginaStructuredData } from '@/components/recursos/ArticleStructuredData';
import { FAQ_AYUDA } from '@/lib/seo/faq-hubs';

// La portada del Centro de Ayuda. El buscador es de cliente (components/ayuda/PortadaAyuda.tsx); lo que describe la página
// para buscadores y asistentes, y las preguntas frecuentes, los pinta el servidor.
export default function AyudaHomePage() {
  return (
    <>
      <OrganizationStructuredData />
      <PageBreadcrumb path="/ayuda" name="Centro de Ayuda" />
      <PaginaStructuredData path="/ayuda" tipo="CollectionPage" />
      <FaqStructuredData items={FAQ_AYUDA} />
      <PortadaAyuda>
        <h2 className="ay-titulo-temas" id="preguntas-frecuentes">Preguntas frecuentes</h2>
        <div className="ay-preguntas"><ArticleFaq items={FAQ_AYUDA} abiertas /></div>
      </PortadaAyuda>
    </>
  );
}
