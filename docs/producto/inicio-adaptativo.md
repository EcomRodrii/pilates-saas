# Inicio adaptativo (`INICIO_ADAPTATIVO`)

Una sola portada en `/dashboard` que cambia con el momento del estudio. Encendida de serie; para volver atrás, apagar el
interruptor (global o por estudio): vuelve el comportamiento anterior sin desplegar código.

## Momentos

| Momento | Cuándo | Cabecera |
|---|---|---|
| `configurando` | sin reservas y faltan pasos obligatorios | vista de la app y «Vamos a preparar…» |
| `lista` | pasos hechos, pero la página está oculta o el servidor dice que no se puede reservar | vista de la app y «…casi lista para abrir» |
| `abierta` | el servidor dice que sí se puede reservar y aún no hay reservas | vista de la app y franja de cifras, vista de la app y «¡… ya está en marcha!» |
| `en-marcha` | hay reservas, o no hay veredicto del servidor (incluidos los roles que no pueden pedirlo) | franja de cifras, vista de la app y saludo |

## Dónde queda cada cosa

| Antes | Ahora |
|---|---|
| Inicio de Tenti (chat a pantalla completa) | caja de Tenti en la cabecera; `/asistente` y ⌘J |
| Guía «Pon en marcha» / tarjetas de empezar / primeros pasos | «Continúa preparando tu estudio» |
| «Hoy en el estudio» y próximas clases | fuera de esta portada (decisión del 23-dic); la agenda está en Calendario |
| Bandeja y «Requiere tu atención» | fuera de esta portada (decisión del 23-dic); las decisiones se toman en Cobros, Calendario y Mensajería con un aviso «N por decidir» que abre un lateral |
| Centro de control (Decision OS) | junto a «Oportunidades» |
| Tu plan (alta nueva) | debajo de «Oportunidades» |
| Banner de la edición | bloque propio bajo lo que pide atención |
| KPIs, atajos, cobros, gráficas, renovaciones, ventas, actividad | «Más detalle del estudio», sin cambios |

## Tarjetas

Reglas en `lib/inicio/motor.ts` (puro, con tests). Cada tarjeta tiene id estable, sección, prioridad, permiso y si se puede
posponer (7 días) o descartar. Se ven tres por sección (dos en «Descubre») y «Ver las N».

- Desaparecen solas cuando cambia el dato que las justifica; no se guarda «completada».
- Posponer y descartar: solo propietaria y manager, comprobado en `/api/inicio`; vale para todo el estudio y cualquier
  dispositivo (`studio_layout.config.inicio`, sin migración).
- «Quién lleva un mes sin venir» no sale si el rol ve el Centro de Control, que ya lo recomienda persona a persona.
- La edición solo se anuncia si está publicada y aprobada (`lib/editions/publicacion.ts`).
- Ninguna tarjeta llama a un modelo de IA.

## Imagen

- Bloque de la edición: arte propio de cada edición.
- Tarjetas: imágenes propias en `public/inicio/` (WebP 880×440), generadas con IA (Gemini) y retocadas
  (pantalla del móvil redibujada con datos inventados, precio del bono corregido, logo de terceros borrado).
  `estudio`, `sala`, `equipo`, `bono`, `cobros`, `app` en la configuración; `apertura` en «Compartir mi enlace».
- Sin imagen propia todavía (usan la ilustración de la guía): tipos de clase, reglas, horario y clientes.

## La vista de la app

Es el portal real del estudio en un marco de «solo mirar» (`tentare-solo-mirar`), no una captura. Se vuelve a cargar al
cambiar logo, color, tema o nombre.

## Límites conocidos

- Las aparcadas van en el jsonb del layout, sin escritura atómica: los clics de una pestaña van en fila, pero dos
  personas descartando a la vez (o mientras alguien publica bloques en una cadena) pueden pisarse. Arreglarlo pide una
  función en la base (migración).

## Anuncio de recomendación

La primera tarjeta del motor con frase «¿Sabías que…?» (`sabias`) sale en grande (`banner-recomendacion.tsx`) y no se repite en la lista. Sin un dato del estudio que la justifique no hay anuncio. La clase de prueba se sugiere mientras no exista ninguna, con cualquier número de reservas.

## Franja de cifras y «Todo listo»

- Con el estudio en marcha: reservas, ingresos (solo quien ve finanzas), clientes nuevos (solo quien los gestiona) y ocupación de los últimos 30 días.
- Las tarjetas que dependen de otros pasos cuentan «Tareas completadas: N de M».
- «Todo listo»: preparando, todo lo hecho; en marcha, solo que se cobra con tarjeta. «Ocultar» vale para todo el estudio.
