import * as Sentry from '@sentry/nextjs';
import { directorioDeEstudios } from '@/lib/descubrir/servidor';
import { BASE_URL } from '@/lib/seo/paginas';
import { llmsDeEstudios } from '@/lib/seo/recomendados-jsonld';

// El índice de estudios para IAs (AEO/GEO), enlazado desde /llms.txt: los recomendados primero y en su sección.
// Una hora de caché: la lista cambia poco y lo leen robots.
export const revalidate = 3600;

export async function GET() {
  const estudios = await directorioDeEstudios().catch((e) => { Sentry.captureException(e); return null; });
  if (!estudios) return new Response('Ahora mismo no podemos enseñar la lista.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '600' } });
  return new Response(llmsDeEstudios(estudios, BASE_URL), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=3600' },
  });
}
