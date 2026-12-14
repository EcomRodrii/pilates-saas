## Objetivo y alcance

- Problema que resuelve:
- Módulos/rutas afectados:
- Fuera de alcance:

## Riesgo

- [ ] Bajo: cambio local y reversible.
- [ ] Alto: autenticación, RLS, datos, reservas, pagos, integraciones, iOS o despliegue.
- [ ] Incluye migraciones SQL (explicar compatibilidad y reversión).
- [ ] Cambia contratos públicos o compatibilidad.

**Riesgos relevantes y mitigaciones:**

## Pruebas y evidencia

Indicar comandos **realmente ejecutados**, resultado y pruebas pendientes.

- [ ] Typecheck
- [ ] Lint
- [ ] Pruebas unitarias/contrato
- [ ] E2E funcionales
- [ ] RLS/aislamiento de estudios (si aplica)
- [ ] Concurrencia, idempotencia y regresión de cobros/reservas (si aplica)
- [ ] Verificación visual y accesibilidad (si aplica)

## Seguridad y datos

- [ ] Sin secretos, datos reales de alumnas, logs sensibles o informes internos en el diff.
- [ ] Permisos mínimos y comprobación de autorización en servidor (si aplica).
- [ ] Revisión de multi-tenant y RLS (si aplica).
- [ ] Revisado impacto de nuevos paquetes, workflows o herramientas (si aplica).

## Operación

- Plan de despliegue y reversión:
- Cambios de configuración y variables (solo nombres, nunca valores):
- Observabilidad/alertas relevantes:
- Dependencias con otros PR:

## Revisión

- Revisor independiente requerido (si es cambio crítico):
- Aprobación para acciones sobre producción: **pendiente; este PR no concede autorización**.

> No incluir capturas, datos o trazas de clientas reales en este PR público.
