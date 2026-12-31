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

## Archivos: cuándo son públicos y cuándo dejan de existir

- **Borrador:** se sube al guardar, a `bio-borrador/<estudio>/`, que es **privado**. El editor lo ve con enlaces
  temporales.
- **Publicar:** el servidor copia a `bio-media/<estudio>/` (público) solo lo que la página enseña, con un nombre
  nuevo en cada publicación. Lo retirado no se vuelve a citar nunca, así que borrarlo no compite con ningún guardado.
- **Retirar:** al publicar se borran en el momento las copias de la publicación anterior.
- **Limpieza programada** (`/api/cron/bio-limpiar`, cada hora, no depende de que nadie guarde): borra lo que no cita
  nadie, pasada 1 h en lo público (borrado fallido, publicación a medias) y 24 h en el borrador (pestaña cerrada,
  archivo quitado).
- **Guardados a la vez:** nadie escribe encima de una versión más nueva (409). Un archivo aún sin guardar que está
  a punto de cumplir las 24 h no se admite, así que la limpieza nunca borra uno que se esté guardando.
- **Supresión del estudio:** la purga quita la fila de `studio_bio` y sus carpetas en los dos almacenes. Funciona
  sin la migración aplicada.
- **Límites:** hasta que se aplique la migración no hay limpieza programada (tampoco archivos); un borrado manual de
  `studios` en la base no toca Storage; y la URL pública puede seguir en la caché de la CDN hasta 5 minutos.

## Para encenderla

**Piloto:** la subida de borradores solo está permitida a `studio-1` (política `bio_borrador_del_estudio`). Para otro
estudio hacen falta las dos cosas: una migración que lo añada a esa lista y su id en `BIO_ESTUDIO`.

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
