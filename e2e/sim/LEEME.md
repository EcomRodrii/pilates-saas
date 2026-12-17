# Probar la app de la alumna en un iPhone con datos ficticios

Los mocks de los e2e son rutas de Playwright y solo viven dentro de ese navegador. `servidor-ficticio.ts` es un proxy que reutiliza **los mismos mocks** (`e2e/referencia-datos.ts`) y los sirve por HTTP, para abrir la app desde Safari de un iPhone real (o de un simulador) sin backend real.

Qué garantiza: ninguna llamada sale a Supabase ni a Stripe con credenciales reales. Las claves son de relleno (`dummy-*`, `pk_test_dummy_e2e_key`), `/rest/v1`, `/auth/v1` y `/api/*` los contesta el proxy, y `/api/public/checkout-embebido` devuelve error de «Pagos en pruebas» en las capturas. La sesión es una alumna inventada (Lucía, tres estudios).

## Pasos (iPhone en la misma Wi-Fi que el Mac)

1. Averigua la IP del Mac: `ipconfig getifaddr en0` (aquí salió `192.168.1.11`).
2. Arranca `next dev` apuntando Supabase y la URL de la app al proxy, **con esa IP** (no `localhost`, el iPhone no la vería):

```bash
PORT=3111 E2E_TEST=1 E2E_PLAZA_FIJA_APP=1 ALTA_NUEVA_REGISTRO=parametro NEXT_PUBLIC_SUPABASE_URL=http://IP:3200 NEXT_PUBLIC_SUPABASE_ANON_KEY=dummy-anon-key-for-ci SUPABASE_SERVICE_ROLE_KEY=dummy-service-role-key-for-ci NEXT_PUBLIC_APP_URL=http://IP:3200 NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_dummy_e2e_key HOME_PREVIEW_TOKEN_SECRET=e2e-test-home-preview-secret DEMO_PERSONALIZADA=on SUSTITUCION_TOKEN_SECRET=e2e-test-demo-secret ANTHROPIC_API_KEY= npm run dev
```

3. Empaqueta y arranca el proxy (otra terminal):

```bash
node_modules/.bin/esbuild e2e/sim/servidor-ficticio.ts --bundle --platform=node --format=esm --target=node20 --external:@playwright/test --outfile=node_modules/.cache/servidor-ficticio.mjs && node node_modules/.cache/servidor-ficticio.mjs
```

4. En Safari del iPhone abre `http://IP:3200/app/inicio` (la capa nueva y la sesión de Lucía se inyectan solos en cada página). Estudio: `http://IP:3200/portal/tentare`.
5. Recorrido: reservar (Clases → «Reservar clase»), bono (pestaña Bonos → Contratar), regalo (pestaña Tarjeta regalo → importe), suscripción (Bonos → cuota → Contratar).

## Qué NO está verificado (a 18-dic-2026)

- El proxy se ha probado con Chrome de escritorio (iPhone emulado) sin los mocks de Playwright: /app/inicio y /portal/tentare/reservar cargan con datos, sin respuestas 5xx. NO se ha abierto desde un iPhone ni un simulador.
- `next dev` puede bloquear peticiones desde otro origen en desarrollo (`allowedDevOrigins` en `next.config.ts`); si el iPhone carga la página sin estilos o sin datos, es lo primero que mirar.
- Es Safari de iOS, **no** el shell nativo de Capacitor (que carga `https://www.tentare.app/app` y exige compilar la app con Xcode). Cubre WebKit real, zonas seguras y teclado; no cubre el puente nativo (avisos push, cámara, Apple Pay).
- La hora de la app se desplaza al 12-ago-2026 08:00 (la de los datos), con un desfase constante, no congelada.

## Simulador de iOS: lo que falta

Este Mac tiene Xcode 26.6 pero **ningún runtime de iOS** (`xcrun simctl list runtimes` vacío). Hace falta instalarlo una vez:

- Comando: `xcodebuild -downloadPlatform iOS` (descarga oficial de Apple).
- Estimación: unos 8-9 GB de descarga y algo más al descomprimir; con 52 GB libres cabe, pero no se ha medido el tamaño exacto de la versión actual.
- Decisión pendiente de Marcos. Mientras no se instale, la validación en simulador queda **pendiente**.
- Con el runtime: `xcrun simctl create` de un iPhone 16 Pro, arrancar el proxy anterior y abrir `http://localhost:3200/app/inicio` en su Safari (`xcrun simctl openurl booted ...`).
