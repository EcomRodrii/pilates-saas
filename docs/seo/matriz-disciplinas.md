# Matriz de páginas e intención por disciplina

Actualizada el 25-dic-2026. Solo inventario de lo que **ya existe** (rutas verificadas en `lib/seo/paginas.ts`) y plan de medición para el trabajo posterior. No contiene volúmenes, posiciones ni cifras de Search Console: esos datos salen de un export nuevo (ver «Medición»). No propone URLs nuevas por variante.

Criterio de Google, según la guía de Search para funciones de IA del 10-dic-2026 que el fundador ha leído íntegra (no comprobada desde este repositorio): las funciones de IA usan el índice y las señales SEO habituales; `llms.txt` no influye. Lo que cuenta es contenido original, útil y exacto, rastreo e indexación correctos, HTML legible, rendimiento y duplicados controlados.

## Matriz

| Disciplina | Intención | Páginas que ya la cubren | Hueco real |
|---|---|---|---|
| Pilates general | «programa / gestión de un centro de Pilates» (solución) y «mejor software» (guía) | `/`, `/soluciones/programa-de-gestion-para-estudio-de-pilates`, `/recursos/mejor-software-para-estudios-de-pilates`, `/recursos/software-pilates-gratis`, `/comparativa` | Ninguno estructural |
| Pilates Reformer | reservas por reformer, aforo por sala, plazas fijas, lista de espera | `/soluciones/estudio-de-pilates-reformer`, `/funcionalidades/calendario-y-salas`, `/funcionalidades/plazas-fijas`, `/funcionalidades/lista-de-espera` | Ejemplo real de sala con aforo por reformer |
| Pilates Mat o suelo | reglas y precios distintos al Reformer en el mismo estudio | Sin página propia. Se trata dentro de `/funcionalidades/reservas-online`, `/funcionalidades/cancelaciones-y-politicas`, `/funcionalidades/bonos-y-membresias`, `/funcionalidades/calendario-y-salas` y `/recursos/precio-clase-de-pilates` | Ejemplo de estudio mixto Reformer + Mat (cuota para el Mat, bono para el Reformer) |
| Yoga | reservas, bonos y mensualidades de yoga, solo o junto al Pilates | `/soluciones/estudio-de-yoga` (semana de ejemplo con estilos y un taller con precio propio, desde el 25-dic-2026), `/recursos/como-abrir-un-estudio-de-yoga`, `/recursos/mejor-software-para-estudios-de-pilates#mejor-software-para-yoga` | Ninguno estructural |
| Barre | software para estudio de barre | `/soluciones/estudio-de-barre` (creada el 25-dic-2026 por encargo del fundador: una página principal por disciplina, no variantes), `/soluciones#barre`, `/recursos/mejor-software-para-estudios-de-pilates#mejor-software-para-barre` | Medir su demanda propia en Search Console a los 28 días: hoy no hay dato |

## Oportunidades de contenido genuino (sin publicar nada nuevo todavía)

Cada una mejora una página existente; ninguna crea URLs por variante ni blogs.

1. **Ejemplos reales de reservas y cuotas**: un estudio mixto con sus tipos de clase, reglas de cancelación y precios, en `/funcionalidades/bonos-y-membresias` o en la solución de Reformer.
2. **Salas y aforos**: captura real del calendario con Reformer y Mat en salas distintas (`/funcionalidades/calendario-y-salas`).
3. **Vídeo o capturas del panel y de la app del cliente** recorriendo reserva → pago → asistencia, con datos de ejemplo identificados como tales.
4. **Casos con datos autorizados**: solo con permiso escrito del estudio y cifras que pueda comprobar. Sin reseñas, valoraciones ni número de estudios que no existan.

## Medición

1. **Export de Search Console**, propiedad de dominio, país España, Web, 28 días, por **página × consulta**, con **dispositivo** (ordenador, móvil, tablet). Referencia de formato: `docs/seo/sprint-2026-12-21/gsc-baseline.json`.
2. **Clasificar cada consulta** por disciplina (Pilates general, Reformer, Mat o suelo, yoga, barre) y por intención (comparar, precio, funcionalidad, abrir estudio). Cruzar con la tabla de arriba para ver qué página responde a cada una.
3. **Mirar CTR y posición por página**, no solo impresiones. Una posición media entre 20 y 70 no permite prometer una subida rápida.
4. **Informe de IA de Search Console**, solo cuando esté disponible para la propiedad; anotar los temas y el CTR sin atribuirlos a cambios concretos.
5. **Altas reales**: contrastar con los registros de estudios creados desde cada página de entrada (recorrido `/crear-estudio`), usando cifras agregadas, sin datos personales ni de clientes.
6. **Anotar** festivos, despliegues y cambios de texto; comparar siempre ventanas de 28 días del mismo tipo de día y dispositivo.

Orden de trabajo: primero cerrar identidad coherente y `llms.txt` (PR #3283); después, con el export en la mano, decidir qué página mejorar. Nada de optimización masiva antes.
