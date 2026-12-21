import { NextResponse, type NextRequest } from 'next/server';
import { edicionPorSlug, RUTA_ARCHIVO } from '@/lib/editions/registro';
import {
  claveConfigurada, claveCorrecta, firmarVistaPrevia,
  COOKIE_VISTA_PREVIA, COOKIE_AVISO_VISTA_PREVIA, DURACION_VISTA_PREVIA_MS, VARIABLE_CLAVE_VISTA_PREVIA,
} from '@/lib/editions/vista-previa';

// La entrada a la vista previa privada de Tentare Editions (lib/editions/vista-previa.ts).
//   Entrar:  /api/editions/vista-previa?clave=<clave>&edicion=2027
//   Salir:   /api/editions/vista-previa?salir=1
// GET a propósito: es un enlace que el fundador abre en el iPhone, el iPad o el ordenador. Una clave incorrecta (o sin
// clave configurada) responde 404, igual que una ruta que no existe: no se confirma que haya algo detrás.

export const dynamic = 'force-dynamic';

function sinRastro(res: NextResponse) {
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  // La clave va en la URL: que no viaje en ningún Referer.
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;

  if (q.has('salir')) {
    const res = NextResponse.redirect(new URL('/', req.url), 303);
    res.cookies.delete(COOKIE_VISTA_PREVIA);
    res.cookies.delete(COOKIE_AVISO_VISTA_PREVIA);
    return sinRastro(res);
  }

  const clave = claveConfigurada(process.env[VARIABLE_CLAVE_VISTA_PREVIA]);
  if (!(await claveCorrecta(q.get('clave'), clave)) || !clave) {
    return sinRastro(new NextResponse('No encontrado', { status: 404 }));
  }

  // El destino sale del registro, nunca de la URL: sin redirecciones abiertas.
  const edicion = edicionPorSlug(q.get('edicion') ?? '');
  const destino = edicion && edicion.lanzamiento !== null ? edicion.ruta : RUTA_ARCHIVO;
  const caduca = Date.now() + DURACION_VISTA_PREVIA_MS;
  const res = NextResponse.redirect(new URL(destino, req.url), 303);
  res.cookies.set(COOKIE_VISTA_PREVIA, await firmarVistaPrevia(clave, caduca), {
    httpOnly: true,
    secure: req.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    expires: new Date(caduca),
  });
  // La señal legible del aviso de la página: no abre nada (la puerta solo mira la firmada); sirve para que una visita
  // normal no pregunte al servidor por el estado de la edición.
  res.cookies.set(COOKIE_AVISO_VISTA_PREVIA, '1', {
    secure: req.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/',
    expires: new Date(caduca),
  });
  return sinRastro(res);
}
