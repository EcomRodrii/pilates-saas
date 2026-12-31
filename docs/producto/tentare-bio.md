# Tentare Bio

Estado: construida y **apagada** (31-dic-2026). Sin commit, sin migración aplicada y sin `BIO_ESTUDIO` en
producción: las rutas y `/bio/<slug>` contestan 404 y el editor no la ofrece.

## Qué es

La página de «enlace en bio» de un estudio (`/bio/<slug>`), editada como cuarta página del editor de
`/configuracion/editor-web`, junto a Página de reservas, Widgets y App. No hay menú nuevo.

## Qué se guarda y qué no

| Se guarda (documento de Bio) | Sale de lo ya publicado, no se copia |
|---|---|
| Texto bajo el nombre | Nombre, logo y color (`getStudioSeo`, tema publicado) |
| Enlaces: cuáles, en qué orden, etiqueta, visibles | Redes y WhatsApp (`redesSociales`, `canalesDelEstudio`) |
| Enlaces propios (solo `https`) | Teléfono, correo y dirección (`studios`) |
| Ver u ocultar redes | Destinos de reserva, planes y app |

Un enlace al que le falta el dato no se pinta.

## Diseño que controla el estudio

Esto es todo lo que se toca; ni más ni menos.

| Grupo | Opciones |
|---|---|
| Fondo | Color plano, degradado, imagen propia, vídeo en bucle |
| Cabecera | Foto circular o logo/banner; tamaño del título |
| Botones: forma | Rectos, redondeados, píldora, contorno fino |
| Botones: sombra | Ninguna, suave, sólida desplazada |
| Botones: color | Fondo y texto del botón |
| Destacado | Botón alto con foto grande, o miniatura a la izquierda |
| Tipografía | Una de las fuentes que ya tiene la app (`TIPOGRAFIAS`) y color del texto |
| Bloques | Enlace, destacado, cuadrícula de fotos, carrusel, vídeo de YouTube o TikTok, Spotify |
| Marca | Ocultar «Hecho con Tentare» en la página y en el QR: solo Estudio y Cadena, nunca Founding Studio |

Editor: bloques a la izquierda, vista previa en el centro, diseño a la derecha, con el estilo del panel.
La regla de la marca se comprueba en el servidor al pintar la página y el QR, no solo en el interruptor:
si un estudio baja de plan, la marca vuelve a salir.

Imágenes y vídeo van al bucket `bio-media` (8 MB, sin SVG), cada estudio en su carpeta; una URL de fuera
de esa carpeta se descarta. Los reproductores son de terceros y no se cargan hasta que se pulsan. El vídeo
de fondo, con «reducir movimiento», deja el color. De Taplink (guía pública, 31-dic-2026) coinciden fondo,
botones, fuentes, carrusel, vídeo y música; no se ha podido confirmar vídeo de fondo ni cuadrícula.

## Lo que sale solo en la cabecera

El estudio no lo escribe ni lo puede inventar.

- **Dirección:** la de `studios` (dirección y ciudad). Sin dirección, no sale.
- **Valoraciones:** media y número de `valoraciones` (las que dejan las alumnas tras una clase), solo del
  estudio entero: sin comentarios, nombres ni notas por instructora. Se calcula en servidor, sin filtrar
  por nota. Propuesta: mostrarla a partir de 5 valoraciones.
- **Perfil verificado (tick azul):** decidido (31-dic-2026). Lo llevan los estudios con Stripe conectado
  **y** pagando Tentare. «Conectado» es con los cobros ya activos; «pagando» es una suscripción de pago
  al día (ni el Founding gratis ni la prueba). Lo calcula el servidor al pintar: si deja de cumplir
  una de las dos, el tick desaparece.

## Flujo

1. El editor carga borrador y publicado (`GET /api/bio`).
2. Cada cambio se ve en la vista previa, que es el mismo componente `PaginaBio` de la página pública.
3. «Guardar borrador» (`PUT /api/bio`) escribe `borrador`. La página pública no cambia.
4. «Publicar» (`POST /api/bio/publicar`) guarda y copia `borrador` a `publicado`.
5. `/bio/<slug>` lee solo `publicado`, en servidor. Sin publicar, o con el interruptor apagado: 404.

Permisos: `puedeGestionarPortalHome` (propietaria y gerencia), comprobado en la ruta y en RLS.
Página oculta: `/bio` respeta el mismo `veredictoPagina` que `/reservar`.
Los enlaces a la reserva llevan `?ref=bio`, así que aparecen en «Reservas por origen» sin medir nada nuevo.

## Por qué una tabla propia

- `studio_theme`: publicar el tema desde otro editor publicaría de paso el borrador de Bio.
- `bloques` del layout: se comparte entre las sedes de una cadena, y Bio es de cada sede.

SQL: `supabase/migrations/20261231140000_studio_bio.sql` (**sin aplicar**). RLS encendida y sin políticas permisivas.

Antes de aplicarlo: revisar que la copia de seguridad, la exportación y el borrado de estudio la incluyen
(el borrado en cascada quita la fila, no los archivos de `bio-media`).

## Archivos: cuándo dejan de existir

- **Subida:** el archivo no sale del navegador hasta «Guardar borrador» o «Publicar».
- **Quitar o cambiar:** tras guardar se borra de `bio-media/<estudio>/` todo lo que no citen ni el borrador ni lo
  publicado, sin margen. Lo publicado sigue en pie mientras solo se quite del borrador. Si el borrado falla, se
  avisa, el botón queda activo y el siguiente guardado lo reintenta.
- **Guardados a la vez:** nadie escribe encima de una versión más nueva, y no se guarda un documento que cite un
  archivo que ya no está (409 en ambos casos). Queda una ventana de milisegundos entre esa comprobación y la
  escritura en la que la limpieza de otro guardado podría llevarse un archivo.
- **Guardado fallido:** el editor borra lo que acababa de subir. Si se corta la red o se cierra la pestaña a
  medias, el archivo queda hasta el siguiente guardado.
- **Supresión del estudio:** `borrarFicherosDelEstudio` (purga de estudios vencidos o a petición) quita la fila
  de `studio_bio` y toda la carpeta. Tolera que la migración no esté aplicada.
- **Fuera de alcance del bucket:** el logo y las fotos compartidas viven en `avatars` y Bio no los borra.
- **Límites:** un borrado manual de la fila de `studios` en la base no toca Storage, y la URL puede seguir en
  la caché de la CDN hasta 5 minutos (`cacheControl: 300`). Guardar vacía «deshacer».

## Para encenderla

1. Aplicar la migración.
2. `BIO_ESTUDIO=estudios:<id>` en Vercel (o `on`).
3. Sin probar todavía: el editor en navegador, la subida de archivos y las políticas del bucket contra una
   base real, el tick contra Stripe, y la página a 320 px.

## Pendiente

- Las redes salen como texto, no como iconos.
- La media de valoraciones y el estado de Stripe se recuerdan 10 minutos.
- El QR es SVG y apunta al host actual sin `admin.`.

## Decisiones pendientes

1. El botón principal: «Reservar una clase» (`/reservar`, sin cuenta) o la app (`/portal`). Se propone
   reservar, porque quien llega de una red social suele no tener cuenta; la app va como segundo enlace.
2. Dirección pública: `tentare.app/bio/<slug>`.
3. Indexación: se deja en `noindex` hasta que se decida otra cosa.

## Fuera de alcance

Estadísticas por botón, temas prefabricados, valoraciones, productos o cobros dentro de la página.
