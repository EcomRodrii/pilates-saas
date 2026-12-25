<!-- content-sha256: 55a76d9e8e7a244b667fdcfb7290d501b5874064de5f4ba2b9ef60715d3d51a4; original lines: 654-701 -->
## Arquitectura de marca: Tentare Manager / Tentare Core

Tentare se percibe como dos productos, no un panel único con roles:
- **Tentare Manager** → propietaria, gerencia (`MANAGER`), recepción (`RECEPCION`).
- **Tentare Core** → instructoras (`INSTRUCTOR`).

⚠️ **Tentare Core está RETIRADO (decisión del fundador, 14-sep-2026).** La instructora
trabaja en la app del estudio (`app/portal/[slug]/equipo`: agenda, bajas con motivo,
sustituciones, pasar lista, disponibilidad, ausencias, tarifa, crear sus clases, sus alumnas
con salud y notas en lectura, mensajes con alumnas, valoraciones y push). Paso 2, hecho: el
panel no tiene ninguna pantalla para INSTRUCTOR (`puedeVer` devuelve `false`) y
`DashboardShell` la manda a la app con `components/layout/puerta-app-instructora.tsx`; si en
otra sede gestiona, elige entre la app y cambiar de sede. Pérdidas aceptadas a propósito:
apuntar/quitar alumnas, editar o cancelar su clase y su email (mostrador), canal de equipo,
Comunidad, Kisi y citas (uso medido: cero). RLS de INSTRUCTOR cerrada (22-sep-2026, migr
`20260921221053`): `socios` y salud ya lo estaban; ahora tampoco lee datos de alumnas del
estudio (suscripciones, créditos, recuperaciones, plazas fijas, logros…) ni del negocio
(notificaciones, canal de equipo, dependencia de instructoras), medido suplantando a una
instructora real: 0 filas, y los demás roles igual que antes. Conserva lo suyo (sus
`sesiones`/`reservas`, sus bloqueos) y los catálogos. ⚠️ Una política nueva que solo pida
`studio_id = current_studio_id()` vuelve a abrírselo todo: añade el rol. La «nota de sesión»
ya vive en la app (ficha de la alumna, con consentimiento de salud vigente). **No construir nada
para INSTRUCTOR en el panel**: va a la app del estudio.

Esto es un **rebranding sobre una sola app role-gateada** (`app/(dashboard)/` +
`lib/permisos-reglas.ts`), NO un split estructural — no hay `app/manager/` ni
`app/core/`, y no se debe "terminar" ese split por iniciativa propia sin que se pida
expresamente. Fuente de verdad del nombre por rol: `nombreAppPorRol()` en
`lib/permisos-reglas.ts`. Los emails al equipo del estudio usan
`remitentePorMarca()` (`lib/emails/remitente.ts`) para que el nombre de producto se
vea también en el remitente aunque `RESEND_FROM` esté configurado.

Queda fuera a propósito (no tocar sin pedirlo): `/login`, `app/manifest.ts` (landing)
y `app/panel.webmanifest` (el manifest PWA del panel, `app/(dashboard)/layout.tsx`,
apunta ahí para que "Añadir a pantalla de inicio" instale el panel de verdad y no la
landing — ver el comentario en ese layout) — el rol solo se conoce tras autenticar,
así que se quedan con la marca paraguas "Tentare";
`components/landing/*` (copy nuevo, no un renombrado); `app/interno` ("Tentare
Internal", backoffice de Tentare-empresa, no relacionado); `app/portal/[slug]`
(marca blanca por estudio, tercer contexto de marca ya separado); los emails a
socias/clientas (sin marca de producto interno, solo la marca del estudio); el logo
colapsado del sidebar (el icono "T" es el mismo en las tres marcas, sin texto que
distinguir) y el de `/login` (el rol no se conoce antes de autenticar — no es un
hueco de asset, es la misma limitación de siempre; hubo un `logo-stacked-core.png`
/`-manager.png` esperando a que se resolviera y se borraron al no usarlos nadie:
si algún día hace falta, salen de `docs/marca/` con
`node scripts/regenerar-marca.mjs`).

<!-- verified-notes -->

- **2026-12-24 · vigente (PR #3347 y #3349).** El instructor entra en `admin.tentare.app` con un código al correo y trabaja en Tentare Manager; el panel de gestión sigue sin mostrársele. Sustituye, por encargo de ese día, la decisión del 14-sep de llevarlo a la app del estudio (`app/portal/[slug]/equipo`), que sigue existiendo para mensajes y valoraciones. La RLS de INSTRUCTOR no cambia: Manager lee por las rutas de servidor `/api/portal/instructora/*`. Evidencia: `components/layout/puerta-app-instructora.tsx`, `app/invitacion/page.tsx`, `e2e/panel-instructora-a-la-app.spec.ts`.
- **2026-12-25 · vigente.** El kiosco vuelve, pero no el congelado: es un modo de Manager (`/manager/kiosco`) que usa el QR de acceso con la sesión del equipo. `/kiosk` sigue congelado porque enseñaba la lista de nombres a quien pasara y entraba con un token de dispositivo. En el kiosco no se dice nunca por qué alguien no pasa, ni se abre la puerta. Evidencia: `components/manager/Kiosco.tsx`, `lib/gestion/kiosco-reglas.test.ts`, `e2e/manager-kiosco.spec.ts`.
