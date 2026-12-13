<!-- content-sha256: 069936732ac7cf75e10bb2fd62abd14ddc9e54b33bcf74e627412d7850484e2c; original lines: 1327-1390 -->
## El captcha invisible: `appearance` NO basta, hace falta `execution`

Turnstile tiene dos parámetros que suenan igual y no lo son, y confundirlos
costó **dos despliegues fallidos seguidos** (`components/auth/turnstile-widget.tsx`):

- `appearance` → cuándo se **VE** el widget.
- `execution` → cuándo **CORRE** el desafío. Su valor por defecto (`'render'`)
  lo arranca al pintar, y entonces `appearance` no tiene nada que ocultar.

La combinación que lo deja invisible de verdad es **`execution: 'execute'` +
`appearance: 'interaction-only'`**, medida en producción (2026-08-10) contra la
site key real: en reposo 0 px y sin token; tras `execute()`, token en 3,5–7 s y
sigue midiendo 0 px. Historial: `interaction-only` a secas (#832) tumbó el
acceso entero; `appearance: 'execute'` a secas (#842) lo devolvió pero dejó el
recuadro puesto; cerrado en #843.

Consecuencias que arrastra y que hay que respetar en cualquier pantalla nueva:

- **El token se pide AL ENVIAR y tarda segundos.** Todo formulario debe encender
  su estado de carga **antes** de `await pedirToken()` (se pasó por alto en
  `/reservar/[slug]`, #843) y no dejar pulsar dos veces.
- **Nada de `mt-3`/`mb-3` alrededor del widget**: mide 0 px casi siempre y el
  margen deja aire en blanco permanente.
- **El widget se cae y no vuelve solo** (`Error: 300031`, «Turnstile Widget seem
  to have crashed»): a partir de ahí `execute()` no emite ningún token más.
  `useCaptcha` lo reinicia hasta 3 veces por carga (#852), y el reinicio va
  también en el TIMEOUT porque en el caso medido **el `error-callback` nunca se
  disparó** — el widget se quedó mudo, no dio error.

⚠️ **Verificar SIEMPRE en una pestaña limpia por prueba.** Pedir varios tokens
seguidos en la misma pestaña provoca ese 300031, y el síntoma es idéntico al de
un acceso roto en producción (30 s sin token). Por poco se revierte un
despliegue sano por esto: en pestaña nueva daba token en 5,7 s.

Quién verifica el token **no es la app**: lo valida gotrue en todas las
pantallas de auth (el captcha se exige a nivel de PROYECTO en Supabase), y eso
incluye el alta nueva de `/crear-estudio`.

⚠️ **La site key solo da token en tentare.app** (16-oct-2026, medido): en otro
hostname Turnstile contesta 110200 y no hay token. Por eso el widget sin marco,
que vive en la web del ESTUDIO, no hace ningún acceso a gotrue: abre en el clic
la ventana `/widget-auth-retorno` y le encarga entrar o mandar el correo
(`docs/auth-widget-diseno.md` §5, lo vigila `lib/widget/acceso-en-tentare.test.ts`).
Cualquier pantalla de auth que corra fuera de tentare.app va por ahí, no con un
captcha propio.

⚠️ **Quién usa `lib/auth/captcha-servidor.ts` y `lib/auth/trampa-bots.ts`.**
Corregido el 2026-09-25: este texto decía que las dos se habían quedado sin
ningún consumidor al borrar `/api/public/interes-lanzamiento`, y la trampa ya la
usaba `/api/network/interes`. Hoy la trampa la usan `/api/network/interes` y
`/api/public/descargas`; el captcha de servidor, solo `/api/public/descargas`
(#2319). Un honeypot o un captcha que nadie comprueba EN SERVIDOR es decoración,
que es literalmente el bug de #847: si se pinta un captcha en un formulario
nuevo que no pase por gotrue, hay que llamar a `verificarCaptcha()` desde el
servidor. Sin `TURNSTILE_SECRET_KEY` devuelve `'ok'` sin llamar a nadie
(fail-CLOSED en el veredicto de Cloudflare, fail-OPEN si la llamada no llega a
completarse), así que un endpoint que manda correos se cierra él mismo cuando
falta la clave en un entorno desplegado (`captchaDeServidorListo()`), como
`/api/public/descargas`, y la guía ni enseña el recuadro: aparece solo en el
primer despliegue que tenga la clave.
⚠️ Antes de fiarte de un captcha de servidor, mira que la variable exista en
Vercel: el 25-sep no estaba (solo la site key), aunque este documento contaba
más abajo que se había añadido.

<!-- verified-notes -->
