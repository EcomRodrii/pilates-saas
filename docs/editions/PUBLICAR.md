# Tentare Editions — cómo se publica una edición

Una edición con fecha (`lanzamiento` en `lib/editions/registro.ts`) **no existe para nadie** hasta que se cumplen las dos
llaves a la vez:

1. **La fecha**: el instante de `lanzamiento` (2027: `2026-12-26T00:00:00+01:00`, medianoche peninsular; iba a ser el
   1 de enero y el fundador la adelantó el 26-dic-2026 para que los buscadores la lean antes).
2. **La aprobación del fundador**: el slug de la edición en la variable `TENTARE_EDITIONS_APROBADAS` de Vercel
   (Production), separada por comas si hay varias (`2027`).

Sin las dos, `proxy.ts` responde 404 en la página, en sus imágenes (`public/editions/<slug>/…`) y en el archivo
`/editions`; el sitemap no la incluye y nada de la web la enlaza. La lógica está en `lib/editions/publicacion.ts` y
`lib/editions/puerta.ts`, con sus tests en `lib/editions/publicacion.test.ts` y `e2e/editions.spec.ts`.

## Vista previa privada (antes de aprobar)

1. En Vercel, crea `TENTARE_EDITIONS_VISTA_PREVIA` con una clave aleatoria de **32 caracteres o más** (la pones tú; no
   la compartas ni la escribas en ningún sitio del repositorio). Ejemplo para generarla en tu Mac:
   `openssl rand -base64 36`.
2. Despliega (o vuelve a desplegar) para que la variable llegue al servidor.
3. Abre `https://tentare.app/api/editions/vista-previa?edicion=2027`, escribe la clave en el formulario y pulsa
   «Entrar». La clave viaja por POST y nunca aparece en la URL; te lleva a `/editions/2027` (URL limpia) y deja una
   cookie privada firmada de 30 días en ese navegador.
4. Mientras la ves así, cada respuesta lleva `X-Robots-Tag: noindex, nofollow, noarchive` y `Cache-Control: private,
   no-store`, y abajo aparece el aviso «Vista previa privada · Pendiente de tu aprobación».
5. Para salir: `/api/editions/vista-previa?salir=1`.

Nunca pongas la clave en una URL ni la compartas como enlace: quedaría en el historial del navegador, en los registros
de acceso y en las cabeceras Referer. Por eso el enlace antiguo `…/vista-previa?clave=…` ya no abre nada (responde
404, aunque la clave sea buena). Una clave mal escrita en el formulario no deja cookie y la edición sigue en 404.
El formulario solo acepta envíos desde el propio sitio, y ninguna rama registra el valor recibido.

La vista previa no cambia la doble condición de publicación: la edición sigue cerrada para todo el público hasta su
fecha **y** su aprobación.

## Aprobar

1. En Vercel → Settings → Environment Variables → Production: `TENTARE_EDITIONS_APROBADAS=2027`.
2. Vuelve a desplegar producción (las variables solo llegan con un despliegue). Como la fecha de 2027 ya ha pasado, la
   edición y el archivo quedan abiertos para todo el mundo **en cuanto ese despliegue esté en marcha**.
3. El sitemap la incluye en su siguiente regeneración (cada hora).

Con una edición de fecha futura, el aviso de la vista previa pasa a «Aprobada · se publica sola» y se abre a esa hora sin
desplegar nada más.

## Retirarla (interruptor de emergencia)

Quita `2027` de `TENTARE_EDITIONS_APROBADAS` y vuelve a desplegar: la página, sus imágenes y el archivo vuelven a dar
404. La vista previa sigue funcionando para quien tenga la cookie.

Antes de volver a desplegar, quita también su enlace del pie (`PIE_PUBLICO`, en `lib/seo/navegacion-publica.ts`): está en
todas las páginas públicas y llevaría a un 404.

## Después del lanzamiento

- Enlazar la edición desde la web (banner, pie, `/ayuda/novedades`) **solo cuando** la edición esté abierta: hasta entonces,
  cualquier enlace apuntaría a un 404.
- La imagen para redes es `public/editions/2027/og.jpg` (1200×630).

### Que la encuentren Google y los asistentes de IA (cuando esté abierta, en este orden)

Lo que depende solo de la página ya va dentro y se abre con ella: título, descripción, canónica, imagen para redes, sitemap,
datos estructurados y preguntas con respuesta. Lo que sigue apunta a la edición desde fuera, así que antes de abrirla
llevaría a un 404:

1. Comprobar que `https://www.tentare.app/editions/2027` responde 200 sin cookie y que sale en `/sitemap.xml`.
2. Añadir la edición a `public/llms.txt`, junto a «Novedades».
3. Enlazarla desde el pie y desde `/ayuda/novedades`: sin enlaces internos, un buscador la trata como página suelta.
4. Avisar con `scripts/indexnow.mjs` (Bing y los buscadores que usan IndexNow).
5. Pedir la indexación en Google Search Console, a mano, y pasarla por la prueba de resultados enriquecidos.

## Añadir la siguiente edición

Sigue los cuatro pasos del comentario de `lib/editions/registro.ts`. Cada edición tiene su propia dirección de arte en
`components/editions/<slug>/`; lo común (cabecera, barra de capítulos, dispositivos, enlaces, archivo) ya está en
`components/editions/` y `app/editions/editions.css`.

## Capturas del producto

Las capturas de la web, la app, Tentare Manager, el panel y el correo salen de `e2e/editions-capturas.spec.ts`, con datos
inventados (el repositorio es público):

```bash
NEXT_PUBLIC_APP_CAPA_GLOBAL=on NODE_OPTIONS="--import ./e2e/editions-directorio.mjs" EDITIONS_CAPTURAS=<carpeta> npx playwright test e2e/editions-capturas.spec.ts --project=chromium --workers=1
```

El `NODE_OPTIONS` siembra el directorio de `/estudios`, que se lee en el servidor. `NEXT_PUBLIC_APP_CAPA_GLOBAL=on` enseña la página
de reservas como en producción (la suite la apaga). Si Playwright no tiene su navegador, `E2E_CANAL=chrome` usa el Chrome instalado. Con `EDITIONS_SOLO=app-qr,panel-semana` se
rehacen solo esas. Después, `node scripts/editions-capturas.mjs <carpeta>` las pasa a WebP en `public/editions/2027/capturas/`.

## Qué más hay de la edición 2027

- `2027-verificacion.md`: con qué se comprobó cada novedad, su estado y lo que se deja fuera a propósito.
- `2027-lanzamiento.md`: cinco historias, guion del vídeo, demo, medición y la propuesta de comunidad. Nada enviado.
