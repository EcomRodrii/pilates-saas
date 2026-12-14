# Activación y adopción de estudios nuevos (14-dic-2026)

Un solo motor, determinista y del servidor, para la guía de configuración, la ayuda contextual, las recomendaciones y la recuperación de estudios atascados. Sin chatbot, sin IA ni servicios externos, sin dependencias nuevas. Solo estudios del alta nueva (`altas_estudio.version` v2 / v2_prueba): los estudios antiguos no reciben acompañamiento de principiante.

## Qué se ha hecho

- **Guía permanente** (`lib/guia/ruta-puesta-en-marcha.ts`, `components/guia/tarjeta-guia-resumen.tsx`). Tres hitos reales al inicio (cuenta, estudio, nombre y dirección), nivel por paso (obligatoria, recomendada, opcional). Al 100 % la guía sigue con todo su historial, se pliega y se recupera (`studios.onboardingDescartadoEn`, vale en cualquier dispositivo) y el Inicio ya no cede a Tenti. Tenti sigue en `/asistente`, ⌘J y la barra.
- **Motor** (`lib/activacion/motor.ts`, puro). Madurez (registrado → en configuración → preparado → activado → operativo → avanzado) por conducta y riesgo de abandono; detección de bloqueo (tarea pendiente + 24 h sin acción real); recomendaciones con prioridad, enfriamiento y condición de fin; `regresiones` para avisar sin borrar historia.
- **Eventos y aprendizaje por persona** (migración `20261214184834`, `/api/activacion/evento`). Lista cerrada: el navegador solo apunta lo que únicamente él ve; uso y configuración los mide el servidor. Idempotente por día.
- **Ayuda contextual** (`lib/activacion/ayudas.ts`, `components/guia/ayuda-de-seccion.tsx`). Seis secciones; sale una vez por persona, se cierra y se reabre; no sale si el rol no toca o si ya se usa bien.
- **Recomendaciones** (`components/guia/tarjeta-recomendacion.tsx`). Una por vez, con beneficio, acción, «Más tarde» y descartar.
- **Recuperación automática** (migración `20261214184942`, `lib/activacion/recuperacion*.ts`, `/interno`). Cron horario existente; correo contextual por Resend; interruptor global (nace apagado) y pausa por estudio; reclamación antes de enviar, recomprobación justo antes, un solo correo por estudio y semana, 9–20 h entre semana; estado de entrega por el webhook de Resend. Fuera de producción corre en modo seguro (no escribe ni envía).
- **Métricas** (migración `20261214184949`, `/interno` → Crecimiento → Adopción). Madurez, situaciones, uso por función, fricción, embudo por semana, ayudas y recomendaciones.

## Qué se ha reutilizado

`calcularOnboarding` y `useGuiaPasoAPaso` (el progreso sigue saliendo de datos reales), `embudo_alta` (hitos), `ajustes_plataforma` (interruptor), el cron `notif-trial`, la plantilla `correoTentare` y el remitente de Resend, el webhook de Resend, `exigirPermiso` y la auditoría de `/interno`, el patrón de reclamación de `avisos_inactividad`, las tablas con RLS solo `service_role` y la política `exige_doble_factor`.

## Decisiones

- **Contradice «Inicio es Tenti» (25-nov)** solo para estudios con guía: el Inicio no pasa al chat al 100 %. Pedido y aprobado por el fundador el 14-dic.
- **Activado ≠ guía completa.** Activado es una reserva real; operativo, 10 reservas en 30 días con actividad reciente.
- **Un dato que falta es `null`/«—», nunca 0.** Sin dato de actividad no se actúa.
- **El acompañamiento de arranque acaba con la primera reserva real.** Después no es un bloqueo.
- **Correo antes que WhatsApp.** No existe canal de WhatsApp de plataforma (solo credenciales por estudio): usarlo es una decisión pendiente. `canalesDisponibles` ya exige teléfono válido, consentimiento, canal y plantilla.
- **«Última acción»** = clases, reservas, clientas e hitos del embudo (no visitas). Salas e instructoras no tienen fecha de creación.

## Tests

`node --test --experimental-strip-types lib/activacion/*.test.ts lib/guia/ruta-puesta-en-marcha.test.ts` y `lib/repo-publico-guardia.test.ts`. `lib/activacion/escenarios.test.ts` cubre estudio recién registrado, parcial, recién al 100 %, antiguo, consolidado, roles, modelos de negocio, persistencia y recuperación.

## Limitaciones (pendiente de validar)

- Las migraciones no se han aplicado ni probado contra Postgres; falta un test en `supabase/tests/` de `senales_recuperacion` y `adopcion_eventos` con filas reales.
- No se ha podido ejecutar `tsc`, `eslint` ni los e2e (sin `node_modules`: `npm ci` falla con 403 en este entorno). La interfaz no se ha visto en navegador (escritorio y móvil).
- El runner de recuperación (`recuperacion-servidor.ts`) no tiene test: depende de `server-only`.
- Recomendaciones que hoy no se disparan por falta de dato en el panel: lista de espera, política de cancelación, sustituciones, cobros automáticos.
- «Recomendación usada» no se mide: desaparece cuando cambia el dato.
- Sin medir: tiempo hasta la primera clase y la primera reserva, retención a 7 y 30 días, efectividad de la ayuda.
- La e2e `alta-nueva-primeros-pasos.spec.ts` y las que dependan del chat al 100 % pueden necesitar ajuste.
- El interruptor de recuperación nace apagado: nada se envía hasta encenderlo en `/interno`. No se despliega nada.
