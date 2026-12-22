<!-- content-sha256: ed3e3b0d85addf6ab81a9577f85144fac1d08c354556433b361cfa648f287a8b; original lines: 1897-1919 -->
## Tentare Academy y Centro de ayuda (14-nov-2026, decisiones del fundador)

**Academy ENSEÑA, dentro del panel, con tus datos; el Centro de ayuda RESUELVE.** Academy es un CURSO para quien ya está dentro: `/primeros-pasos`
(el curso «Conoce Tentare», `lib/guia/curriculo.ts`, progreso calculado de datos reales con `lib/guia/progreso.ts`) y el curso **«Cambiar a
Tentare»** (`/primeros-pasos/cambiar-de-software`, `lib/migracion/recorrido.ts`: 11 pasos y 5 estados). La `/academy` pública es solo un
escaparate (`components/academy/EscaparateAcademy.tsx`): no tiene contenido propio. Las guías siguen siendo un solo registro (`lib/ayuda/registro.ts`).
- **No hay «leído» ni «hecha en el navegador»**: el progreso es lo que existe en el estudio (salas, clases, alumnas…), nunca un check de lectura.
  En «Cambiar a Tentare» los pasos de DATOS (alumnas, bonos, horario) se marcan solos con los datos del estudio; el resto lo marca la propietaria
  (`migracion_checklist`, solo servidor, con `puedeGestionarClientas`). «Completado» a mano nunca lo escribe el servidor por su cuenta.
- **Lo que no se puede traer se dice** (`LIMITES_DE_LA_MIGRACION`): las tarjetas guardadas no se mueven entre plataformas, y no se promete migración
  asistida (el concierge se retiró el 21-oct-2026).
- **Guías de exportación por software de origen**: solo con pasos si constan en su ayuda pública, con enlace y fecha (`FECHA_COMPROBACION`). Hoy
  TIMP y Eversports; bsport, Mindbody y Momence dicen «no consta» y mandan a su soporte. Nunca de memoria; revisar la fecha al tocarlo.
- **El texto vive en código**, con sus pruebas. Sin CMS: un CMS de texto deja publicar guías que mienten. **Solo los vídeos y sus metadatos viven en
  Supabase** (`ayuda_videos`, global, solo servidor; clave `categoria/slug` o `primeros-pasos/<capítulo>`), gestionados desde `/interno/ayuda`
  (permiso `content.write`). Un vídeo sin `publicado` no se ve en ninguna parte.
- **Vídeo en Vimeo, con fachada** (`components/ayuda/VideoFachada.tsx`): hasta pulsar reproducir no se pide nada a Vimeo, y el reproductor
  lleva `dnt=1`. Es lo que sostiene la política de cookies. Nunca un `<iframe>` a pelo.
- **Búsquedas sin resultado: anonimizadas, 90 días, con su frecuencia** (`ayuda_busquedas`; `lib/ayuda/busquedas-sin-resultado.ts`). Lo que
  parece un dato personal (correo, enlace, cinco o más cifras, frase larga) se DESCARTA, no se «limpia». Sin usuario, estudio ni IP. La purga es
  `pg_cron` en SQL directo (`purgar-ayuda-busquedas`). Se apuntan desde `/ayuda` y la ayuda del panel.
- La duración de un vídeo solo la pone un vídeo real: nunca se inventa.

<!-- verified-notes -->
