<!-- content-sha256: 79aa486d2090b2a1c186f1dcda8246eb0b3bb75d90b0ce1d653f6462d600d131; original lines: 2061-2091 -->
## La capa global de la app Tentare (8-dic-2026)

**Un solo camino** (decisión del fundador: «ni registrarse, ni entrar, ni buscar… todo es un caos»): `/app` (bienvenida,
iniciar sesión y crear cuenta CON contraseña, y código, según su maqueta: `components/app-entrada/AccesoNuevo.tsx`; el código
sigue siendo la salida de quien no tiene contraseña) → su estudio si es uno, o `/app/inicio` → `/app/buscar` (campo y lista) → `/app/buscar/<slug>` → tocar una
clase la abre en `/portal/<slug>`, que pide entrar o unirse y vuelve a ella. Apagado de serie:
`NEXT_PUBLIC_APP_CAPA_GLOBAL=on`, o `/app?nueva=1` en un móvil para probarlo (`lib/app-nativa/capa-global.ts`).
Al encenderlo para todos se borran la bienvenida, `/app/descubrir` y `/app/estudio/<slug>`; no añadas nada en ellas.
Cuenta nueva sin estudio (8-dic-2026, decisión del fundador): `/app/datos` (nombre y móvil opcional) y después
`/app/codigo` con tres caminos: «Unirme a mi estudio» (QR o código), «Buscar cerca de mí» y «Soy un centro»
(`/app/gestion`, sin enlace de alta ni de pago: Apple).
**Entrar a un estudio no pide nada; la ficha se crea al reservar** (8-dic-2026): sin ficha se ven inicio, horario, clase y
bonos (`abiertaSinFicha`); en la primera reserva, una casilla con las condiciones de ese estudio y el nombre/móvil de la
cuenta (`useAltaAlReservar`). Con clase de pago, la ficha se crea al ir a pagar. Lo demás sigue pidiendo el alta. El código sale del id (`codigo-estudio.ts`, sin columna; no se puede cambiar) y el panel solo lo enseña
con el interruptor en `on`. Buscar lleva el mapa de Apple (MapKit JS) solo con `NEXT_PUBLIC_MAPKIT_TOKEN` (token restringido
al dominio, lo crea el fundador); las direcciones se sitúan en el móvil, sin escribir en la BD.
**Estilo:** blanco, fotos grandes y listas; sin cajas con borde, ilustraciones ni degradados (rechazó unas maquetas «muy IA»
y, después, la versión de solo listas: «muy básico»). Un estudio solo enseña SU foto como portada; sin ella, su color.

**Dentro del estudio, la misma capa** (aprobado el 8-dic-2026 mirando Momence lado a lado): cabecera del estudio con
«Mensaje» y su QR, secciones arriba (Inicio, Clases, Bonos, Comunidad) y **sin barra abajo**; Actividad, bono, fidelidad,
favoritos, instructoras y perfil se abren desde Inicio. Va tras el mismo interruptor (`useCapaNueva`, `data-capa="nueva"`,
`student-nuevo.css`); apagado, la app de la alumna es la de siempre. Rechazó antes una capa de solo estilos sobre las
pantallas viejas: un rediseño copia la estructura de una app real y se enseña al lado antes de programar.

**Fuera del estudio solo sale lo que el estudio marca** (8-dic-2026): `posts_comunidad.visible_fuera` (de serie `false`,
solo audiencia «Todas», la escribe SOLO el servidor) y `estudios_seguidos` (seguir no crea ficha ni da datos al estudio; el
panel solo ve cuántas cuentas). En el panel, «fuera» solo aparece con `NEXT_PUBLIC_APP_CAPA_GLOBAL=on`.
**La cifra de seguidores es pública** (fundador, 8-dic-2026; quiénes, nunca) y solo se sigue con cuenta de Tentare. Lo que se
comparte de un estudio es su ficha pública `/estudios/<slug>`.

<!-- verified-notes -->
