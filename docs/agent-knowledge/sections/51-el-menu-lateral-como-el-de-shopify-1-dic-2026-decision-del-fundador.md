<!-- content-sha256: dd39f3e91d5438955b0685d1d7fe2e50afcef5e9928e201bc55d0fa8a9f38b2b; original lines: 2034-2043 -->
## El menú lateral como el de Shopify (1-dic-2026, decisión del fundador)

Con `SHELL_NUEVO`, la columna se comporta como la del admin de Shopify, con medidas tomadas en vivo: 220 px abierta y 60 plegada,
filas de 30 px pegadas, ⌘B / Ctrl B para plegar, tarjeta de vistas o rótulo al lado con el menú plegado
(`components/layout/menu-flotante.tsx`) y las vistas desplegadas en línea al entrar en un módulo o al recorrerlo con el teclado.
- **La vista de serie de un módulo no se repite debajo de él** (es la propia fila, como «Productos»); el móvil sí las lista todas.
- En una vista, el relleno es de la vista y la fila del módulo queda solo encendida (regla CSS con `:has`).
- No se copian iconos, fuentes ni hojas de estilo de Shopify: solo medidas y comportamiento, con recursos propios.
- Lo vigilan `e2e/menu-lateral.spec.ts` y `e2e/shell-nuevo-captura.spec.ts`. La vista de Configuración va aparte.

<!-- verified-notes -->
