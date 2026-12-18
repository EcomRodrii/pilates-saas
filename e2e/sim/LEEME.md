# Probar la app de la alumna con datos ficticios (iPhone o simulador)

Los mocks de los e2e son rutas de Playwright y solo viven dentro de ese navegador. `servidor-ficticio.ts` es un proxy que reutiliza **los mismos mocks** (`e2e/referencia-datos.ts`) y los sirve por HTTP. Solo datos inventados (alumna Lucía, tres estudios); ninguna llamada llega a Supabase ni a Stripe con credenciales reales (claves `dummy-*` y `pk_test_dummy_e2e_key`).

## Aislamiento (lo que garantiza el código, `proxy.ts`)

- **Local por defecto.** Escucha solo en `127.0.0.1`. No es accesible desde la red salvo que se pida el modo LAN.
- **Backend solo con mock explícito.** `/api`, `/rest` y `/auth` solo los contesta un mock registrado. Sin mock, con mock que falla o que pide `continue()`: respuesta 501/500 y **nada se reenvía a Next**.
- **A Next solo llegan GET/HEAD de páginas de la app** (`/app`, `/portal`, `/reservar`, `/soporte`), `/_next`, `/icono-estudio` y ficheros estáticos. Un POST (acciones de servidor), una ruta desconocida o un `upgrade` que no sea el HMR se rechazan.
- **Modo LAN = opt-in y con un solo dispositivo.** Exige `PROXY_LAN=1` **y** `PROXY_DISPOSITIVO=<IP del iPhone>`; sin la IP, no arranca. Cualquier otra IP (salvo este Mac) ve su conexión cerrada antes de leer nada.
- **Prueba:** `node --import ./scripts/register-test-hooks.mjs --test --experimental-strip-types e2e/sim/proxy.test.ts` (también corre en `npm test`). Usa un backend espía y demuestra que las rutas sin mock no le llegan, que una página sí (control) y que el filtro de IP corta a un dispositivo no autorizado.

⚠️ **`next dev` escucha por defecto en todas las interfaces** (`Network: http://<IP>:3111`), y eso se salta el proxy. Arráncalo siempre con `-H 127.0.0.1` (abajo).

## Uso en el propio Mac (simulador o navegador)

1. `next dev` solo en loopback, con Supabase apuntando al proxy:

```bash
PORT=3111 E2E_TEST=1 E2E_PLAZA_FIJA_APP=1 ALTA_NUEVA_REGISTRO=parametro NEXT_PUBLIC_SUPABASE_URL=http://localhost:3200 NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy-anon-key-for-ci SUPABASE_SERVICE_ROLE_KEY=dummy-service-role-key-for-ci NEXT_PUBLIC_APP_URL=http://localhost:3200 NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_dummy_e2e_key HOME_PREVIEW_TOKEN_SECRET=e2e-test-home-preview-secret DEMO_PERSONALIZADA=on SUSTITUCION_TOKEN_SECRET=e2e-test-demo-secret ANTHROPIC_API_KEY= npm run dev -- -H 127.0.0.1
```

2. Proxy (otra terminal):

```bash
node_modules/.bin/esbuild e2e/sim/servidor-ficticio.ts --bundle --platform=node --format=esm --target=node20 --external:@playwright/test --outfile=node_modules/.cache/servidor-ficticio.mjs && node node_modules/.cache/servidor-ficticio.mjs
```

3. Abre `http://localhost:3200/app/inicio` (la capa nueva y la sesión ficticia se inyectan en cada página). Estudio: `http://localhost:3200/portal/tentare`.

## Modo LAN (iPhone real): solo cuando Marcos lo decida

No lo uses sin que se haya acordado. Mismos pasos, cambiando:

- `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_APP_URL` a `http://<IP del Mac>:3200` (el iPhone no ve `localhost`); `next dev` **sigue con `-H 127.0.0.1`**.
- Proxy: `PROXY_LAN=1 PROXY_DISPOSITIVO=<IP del iPhone> node node_modules/.cache/servidor-ficticio.mjs`. IP del Mac: `ipconfig getifaddr en0`; la del iPhone, en Ajustes → Wi-Fi → (i).
- Abrir en Safari del iPhone `http://<IP del Mac>:3200/app/inicio`. Al terminar, parar el proxy.
- Limitación: la IP puede cambiar entre redes/sesiones, y un dispositivo con la misma IP lo parecería; no es autenticación fuerte, solo una barrera acotada para datos ficticios en una red de confianza.

## Qué NO está verificado (a 18-dic-2026)

- **iPhone y simulador: pendiente.** El proxy y su aislamiento están probados con `node --test` y con Chrome de escritorio (`/app/inicio` y `/portal/tentare/reservar` cargan con datos, sin 5xx). No se ha abierto desde un iPhone ni un simulador, ni se ha ejercitado el modo LAN contra un dispositivo real.
- `next dev` puede bloquear peticiones desde otro origen (`allowedDevOrigins` en `next.config.ts`) en modo LAN; si el iPhone carga sin datos, es lo primero que mirar.
- Es Safari de iOS, **no** el shell nativo de Capacitor (que carga `https://www.tentare.app/app` y exige compilar con Xcode): no cubre el puente nativo (push, cámara, Apple Pay).
- La hora de la app se desplaza al 12-ago-2026 08:00 (la de los datos), con desfase constante, no congelada.

## Simulador de iOS: lo que falta

Este Mac tiene Xcode 26.6 pero **ningún runtime de iOS** (`xcrun simctl list runtimes` vacío). Instalarlo es una decisión pendiente de Marcos:

- Comando: `xcodebuild -downloadPlatform iOS` (descarga oficial de Apple). Estimación: ~8–9 GB, sin medir el tamaño exacto de la versión actual.
- Con el runtime: crear un iPhone 16 Pro, seguir «Uso en el propio Mac» y abrir `http://localhost:3200/app/inicio` en su Safari (`xcrun simctl openurl booted ...`). En simulador no hace falta el modo LAN.
