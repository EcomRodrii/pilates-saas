<!-- content-sha256: 28f8ce492b5049ad8bc036a7b1e39c99d1ade4daf29431430b5a4d8c53e52064; original lines: 702-755 -->
## Tentare Core — autoservicio de instructora (completo, 2026-07-30)

El plan pedido por el fundador ("que la instructora pueda aceptar sustituciones,
crear sus clases, poner su disponibilidad, confirmar baja, valorar a la alumna
etc.") está **entregado en 6 PRs**, todos en `main`. Patrón repetido en los seis:
abrir a INSTRUCTOR una vía que ya existía para el resto de roles (RLS acotada a
`instructor_id = current_instructor_id()`, mismo criterio que #528), nunca un
`FOR ALL` nuevo sin distinguir fila. Mobile-first: todo vive en `/mi-perfil`,
`/calendario` o `/dashboard`, pantallas ya usadas por este rol.

1. **#545 — "No puedo asistir"**: la instructora dispara el motor de
   sustituciones YA EXISTENTE (`lib/sustituciones/baja.ts`) sobre su propia
   clase, desde el calendario o el dashboard — sin buscar/gestionar sustituta
   ella misma. Respeta el modo de autonomía del estudio (asistido espera visto
   bueno de la propietaria; autónomo/vacaciones, plan de pago, contactan solas)
   — no se fuerza autonomía para no saltarse ese gate.
2. **#550 — Crear sus clases**: INSERT en `sesiones` abierto a INSTRUCTOR solo
   para sí misma (migración `20260730109000...`/siguientes). Sin selector de
   instructora, aforo fijado a la capacidad de la sala, sin recurrencia (crear
   SERIES sigue siendo trabajo de mostrador — no reabrir).
3. **#555 — Su disponibilidad**: `/api/mi-disponibilidad` (sesión de staff),
   separado a propósito de `/api/public/disponibilidad` (token firmado) —
   mecanismos de auth distintos, no se mezclan en un mismo handler aunque
   comparten la lógica de negocio (`lib/sustituciones/disponibilidad.ts`). El
   enlace público se queda como vía adicional (onboarding sin cuenta).
4. **#558 — Confirmar ausencia programada** (vacaciones/baja médica/otro):
   se amplió el endpoint YA EXISTENTE (`app/api/equipo/ausencias`), no uno
   nuevo — aquí sí hay un solo mecanismo de auth (sesión de staff). Solo afecta
   al ranking de candidatas futuras (`rankear_candidatas`); NO dispara ninguna
   sustitución automática sobre sus clases ya programadas — decisión de
   producto explícita, no reabrir sin pedirlo.
5. **#561 — "Valorar a la alumna" → NO construido tal cual**: `tentare-producto`
   recomendó no hacerlo — `notas_progreso` ya cubre ese propósito de negocio
   (progreso/alertas/plan próxima sesión) y ningún competidor (Bsport/Momence/
   Eversports) expone que la instructora "valore" a la socia. En su
   lugar se corrigió el bug real encontrado al investigarlo: la UI de esa
   tabla (`app/(dashboard)/clientas/[id]/page.tsx`, "Nota de sesión IA") era
   visible a CUALQUIER rol, incluida RECEPCIÓN, que no debe ver detalle
   clínico (`FICHA-CLINICA.md §11`) — la RLS (`salud_notas_progreso`, 0095) ya
   estaba bien, era solo un hueco de UI encima. **No reabrir "valorar alumna"
   como feature nueva sin que se pida expresamente** — ya se evaluó y se
   descartó por duplicar `notas_progreso`.
6. **#562 — Tarifa por hora + Mis Estudios**: `instructor_tarifas`, tabla
   aparte de `instructores` (no una columna) porque la RLS de `instructores`
   da todas las columnas a todo el estudio sin distinción de fila — un campo
   salarial ahí se filtraría en el JSON crudo a cualquier compañera, mismo
   motivo que ya separó `mandatos_sepa`. PROPIETARIO/MANAGER fijan la tarifa;
   la instructora solo la lee (nunca escritura sobre la suya). "Mis Estudios"
   reutiliza `mis_estudios()` (RPC ya existente) de solo lectura, sin
   migración/endpoint nuevo.

Cada tramo pasó por diseño (`tentare-arquitecto`) y revisión de seguridad
(`tentare-seguridad`, sin bloqueantes en ninguno) antes de mergear.

<!-- verified-notes -->
