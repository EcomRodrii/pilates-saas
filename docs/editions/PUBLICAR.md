# Tentare Editions — cómo se publica una edición

Una edición con fecha (`lanzamiento` en `lib/editions/registro.ts`) **no existe para nadie** hasta que se cumplen las dos
llaves a la vez:

1. **La fecha**: el instante de `lanzamiento` (2027: `2027-01-01T00:00:00+01:00`, medianoche peninsular).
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
3. Abre `https://tentare.app/api/editions/vista-previa?clave=<tu clave>&edicion=2027`. Deja una cookie privada de 30
   días en ese navegador y te lleva a `/editions/2027`.
4. Mientras la ves así, cada respuesta lleva `X-Robots-Tag: noindex, nofollow, noarchive` y `Cache-Control: private,
   no-store`, y abajo aparece el aviso «Vista previa privada · Pendiente de tu aprobación».
5. Para salir: `/api/editions/vista-previa?salir=1`.

La clave mal escrita responde 404, como si la ruta no existiera.

## Aprobar

1. En Vercel → Settings → Environment Variables → Production: `TENTARE_EDITIONS_APROBADAS=2027`.
2. Vuelve a desplegar producción **antes del 31 de diciembre** (las variables solo llegan con un despliegue).
3. En la vista previa, el aviso pasa a «Aprobada · se publica sola el 1 de enero de 2027, 0:00». A esa hora se abre sola,
   sin desplegar nada más. El sitemap la incluye en su siguiente regeneración (cada hora).

## Retirarla (interruptor de emergencia)

Quita `2027` de `TENTARE_EDITIONS_APROBADAS` y vuelve a desplegar: la página, sus imágenes y el archivo vuelven a dar
404. La vista previa sigue funcionando para quien tenga la cookie.

## Después del lanzamiento

- Enlazar la edición desde la web (banner, pie, `/ayuda/novedades`) **solo después** del 1 de enero: hasta entonces,
  cualquier enlace apuntaría a un 404 y adelantaría la edición.
- La imagen para redes es `public/editions/2027/og.jpg` (1200×630).

## Añadir la siguiente edición

Sigue los cuatro pasos del comentario de `lib/editions/registro.ts`. Cada edición tiene su propia dirección de arte en
`components/editions/<slug>/`; lo común (cabecera, barra de capítulos, dispositivos, enlaces, archivo) ya está en
`components/editions/` y `app/editions/editions.css`.

## Capturas del producto

Las capturas de la app y del panel salen de `e2e/editions-capturas.spec.ts`, con datos inventados (el repositorio es
público): `EDITIONS_CAPTURAS=<carpeta> npx playwright test e2e/editions-capturas.spec.ts --project=chromium --workers=1`,
y `node scripts/editions-capturas.mjs <carpeta>` las pasa a WebP en `public/editions/2027/capturas/`.
