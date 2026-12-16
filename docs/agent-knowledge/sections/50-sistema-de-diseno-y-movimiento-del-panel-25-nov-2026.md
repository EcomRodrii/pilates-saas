<!-- content-sha256: 038df051d34d98a47dcfe5893f845497822b0c888533a5d5713d00f7d59465ed; original lines: 2005-2033 -->
## Sistema de diseño y movimiento del panel (25-nov-2026)

`app/estilos/panel-sistema.css` es la ÚNICA fuente de duraciones, curvas, radios, escala de letra, sombras y neutros
del marco nuevo (`--pn-*`, valores del admin de Shopify). Un valor se cambia ahí, nunca a mano en una regla o un
componente (`lib/panel-sistema.test.ts`). Lo que pinta va dentro de `.panel-app[data-shell-nuevo]`; las animaciones,
solo `opacity`/`translate`/`scale`, con `backwards` y tras `prefers-reduced-motion: no-preference`.
Las pantallas vacías (`PantallaVacia` con `imagen`) llevan escenas 3D (`components/ilustraciones/hero-3d.tsx`, iconos de
3dicons.co, CC0, en `public/ilustraciones/3d/`); `docs/diseno/ilustraciones/ENCARGO-HERO.md` queda por si se crean propias.
Desde el 26-nov-2026 también `EmptyState escena=…` y las tarjetas de paso pintan esas escenas (`escenas.tsx` y
`pasos.tsx` solo eligen cuál): una escena nueva se añade en `hero-3d.tsx`, sin repetir pieza dentro de ella.
El marco (`data-marco-vivo`) va por encima de lo pegado (z 38). El brillo animado del menú **se queda** (fundador,
25-nov-2026) y sigue por la esquina y la franja de abajo con una segunda copia encima del marco (`.shell-brillo-ventana`,
z 39). ⚠️ Lienzo (`rounded-[16px]`), marco y máscara del brillo comparten la curva de 16 px. En el menú nada pinta negro
sobre el brillo: «Configuración» va fuera de la lista que se desplaza y el final de la lista se desvanece con máscara. Y el menú del marco
nuevo **no lleva la puesta en marcha** (ni «Configuración inicial» ni «Siguiente: …»): vive en Inicio. Las campanas se
mueven (la de avisos al llegar uno y al acercarse; la de las imágenes 3D, cada 4 s): `pn-campana*` en `panel-sistema.css`.

⚠️ **En CSS, nunca `translate`/`scale`/`rotate` junto a `transform` en la misma regla** (26-nov-2026): el minificador de
producción se queda con una y en `next dev` no se ve. Así salió la bola de todos los interruptores de Configuración fuera
de su pista solo en tentare.app. Lo vigilan `lib/panel-sistema.test.ts` y un e2e contra el build. Un cambio visual del
panel se da por bueno mirando el build o producción, no solo en local.

**Colores de estado de Shopify en el panel (30-nov-2026, decisión del fundador).** Dentro del marco nuevo y solo en
claro, `--success`, `--info`, `--warning`, `--destructive`, `--ring` y el texto apuntan a valores medidos en su admin
(`panel-sistema.css`), por encima de lo que pone `brand/legacy-bridge.css`; web, app de las clientas y modo oscuro no
cambian. Van en PAREJA: ese color es el del texto; el relleno es otro (`bg-*/10` = aviso suave; píldora con `px-` y
`text-*` = insignia viva; `bg-*` lleno = punto o barra, con su tono más claro). Una pantalla nueva usa las clases de
siempre, nunca el hex.

<!-- verified-notes -->
