import { NextResponse, type NextRequest } from 'next/server';
import { edicionPorSlug, RUTA_ARCHIVO } from '@/lib/editions/registro';
import {
  claveConfigurada, claveCorrecta, firmarVistaPrevia,
  COOKIE_VISTA_PREVIA, COOKIE_AVISO_VISTA_PREVIA, DURACION_VISTA_PREVIA_MS, VARIABLE_CLAVE_VISTA_PREVIA,
} from '@/lib/editions/vista-previa';

// La entrada a la vista previa privada de Tentare Editions (lib/editions/vista-previa.ts).
//   Entrar:  GET  /api/editions/vista-previa?edicion=2027  → formulario; la clave se envía por POST, nunca en la URL.
//            POST /api/editions/vista-previa (clave, edicion)  → cookie firmada y 303 a la URL limpia de la edición.
//   Salir:   GET  /api/editions/vista-previa?salir=1
// La clave nunca va en una URL: ahí quedaría en el historial, en los registros de acceso y en los Referer. Por eso un
// GET que la trae (el enlace antiguo `?clave=…`) responde 404 sin abrir nada, sea buena o mala. Ninguna rama registra el
// valor recibido. Una clave incorrecta, o sin clave configurada, responde lo mismo que una ruta que no existe.

export const dynamic = 'force-dynamic';

function sinRastro(res: NextResponse) {
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  // same-origin y no no-referrer: con no-referrer el navegador manda `Origin: null` al enviar el formulario y la
  // comprobación de origen del POST lo rechazaba (404 aun con la clave buena). same-origin no da Referer a terceros.
  res.headers.set('Referrer-Policy', 'same-origin');
  return res;
}

const noEncontrado = () => sinRastro(new NextResponse('No encontrado', { status: 404 }));

/** Solo slugs del registro llegan al formulario: el valor no sale nunca tal cual de la URL. */
function slugConocido(valor: string | null): string {
  const edicion = edicionPorSlug(valor ?? '');
  return edicion && edicion.lanzamiento !== null ? edicion.slug : '';
}

function formulario(slug: string, error: boolean, status: number) {
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Vista previa privada · Tentare Editions</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d0d0b;color:#f6f1ea;font:16px/1.5 system-ui,-apple-system,sans-serif}
  form{width:min(92vw,380px);display:grid;gap:12px}
  h1{margin:0 0 4px;font-size:22px} p{margin:0;color:#b9b3aa;font-size:14px}
  label{font-size:14px} input{font:inherit;padding:12px 14px;border-radius:10px;border:1px solid #3b3a36;background:#171714;color:inherit}
  button{font:inherit;font-weight:600;padding:12px;border-radius:999px;border:0;background:#f6f1ea;color:#0d0d0b;cursor:pointer}
  .error{color:#ffb4a6}
</style></head>
<body><form method="post" action="/api/editions/vista-previa" autocomplete="off">
  <h1>Vista previa privada</h1>
  <p>Tentare Editions, antes de publicarse.</p>
  ${error ? '<p class="error" role="alert">Esa clave no abre la vista previa.</p>' : ''}
  <label for="clave">Clave</label>
  <input id="clave" name="clave" type="password" required autofocus autocomplete="off" spellcheck="false">
  <input type="hidden" name="edicion" value="${slug}">
  <button type="submit">Entrar</button>
</form></body></html>`;
  return sinRastro(new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;

  if (q.has('salir')) {
    const res = NextResponse.redirect(new URL('/', req.url), 303);
    res.cookies.delete(COOKIE_VISTA_PREVIA);
    res.cookies.delete(COOKIE_AVISO_VISTA_PREVIA);
    return sinRastro(res);
  }

  // Sin vista previa configurada no hay nada que enseñar; con la clave en la URL (enlace antiguo) tampoco se abre nada.
  if (!claveConfigurada(process.env[VARIABLE_CLAVE_VISTA_PREVIA]) || q.has('clave')) return noEncontrado();

  return formulario(slugConocido(q.get('edicion')), false, 200);
}

export async function POST(req: NextRequest) {
  const clave = claveConfigurada(process.env[VARIABLE_CLAVE_VISTA_PREVIA]);
  if (!clave) return noEncontrado();

  // Solo formularios de este mismo sitio (un navegador siempre manda Origin en un POST).
  const origen = req.headers.get('origin');
  if (origen !== null && origen !== req.nextUrl.origin) return noEncontrado();

  let datos: FormData;
  try {
    datos = await req.formData();
  } catch {
    return noEncontrado();
  }
  const recibida = datos.get('clave');
  const slug = slugConocido(typeof datos.get('edicion') === 'string' ? (datos.get('edicion') as string) : null);

  if (typeof recibida !== 'string' || !(await claveCorrecta(recibida, clave))) {
    return formulario(slug, true, 401);
  }

  // El destino sale del registro, nunca del formulario tal cual: sin redirecciones abiertas, y la URL queda limpia.
  const edicion = slug ? edicionPorSlug(slug) : null;
  const destino = edicion ? edicion.ruta : RUTA_ARCHIVO;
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
