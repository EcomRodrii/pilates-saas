# Contribuir a Tentare

Este documento sirve para personas y agentes de IA. **No sustituye** `AGENTS.md`, `CLAUDE.md`, los procedimientos del repositorio ni los controles técnicos de GitHub.

## Antes de empezar

1. Solicitar acceso individual y de mínimo privilegio; nunca compartir cuentas o tokens.
2. Activar MFA en las cuentas que accedan a código, infraestructura o datos.
3. Trabajar desde una rama propia y un checkout/worktree limpio; no trabajar sobre `main`.
4. Consultar el mapa existente en `docs/architecture/mapa-funcional.md`, la propuesta en `docs/architecture/estructura-objetivo.md` y las instrucciones de agentes pertinentes **solo cuando afecten a la tarea**.
5. No introducir datos personales reales, credenciales, logs de producción, volcados de base de datos o informes internos de seguridad en un repositorio público, comentarios de PR ni prompts de IA.

## Flujo de entrega

1. Especificar objetivo, módulo afectado, alcance, riesgo, pruebas y criterio de aceptación.
2. Partir de `origin/main` actualizado. No reciclar worktrees de otras tareas ni borrar worktrees con cambios pendientes.
3. Implementar la modificación mínima; preservar contratos existentes y evitar refactorizaciones no relacionadas.
4. Ejecutar verificaciones pertinentes (tipos, lint, unitarias, E2E y las pruebas específicas de RLS/migraciones según corresponda). La CI del repositorio es la referencia; no declarar pruebas ejecutadas cuando solo se hayan propuesto.
5. Crear PR usando la plantilla y adjuntar evidencia **sin datos sensibles**.
6. Revisión independiente para cambios críticos. Que una IA revise su propia implementación no sustituye una revisión independiente.
7. Integración y despliegue solo con aprobación del responsable autorizado, respetando las reglas efectivamente configuradas en GitHub.

## Riesgos que requieren revisión reforzada

- **Autenticación/autorización y multi-tenant:** comprobar aislamiento por estudio, políticas RLS, controles del servidor y acceso a `service_role`.
- **Dinero:** idempotencia, integridad de cobros, eventos de Stripe, reintentos, cancelaciones y facturación.
- **Datos y migraciones:** compatibilidad, concurrencia, plan de reversión y pruebas con datos sintéticos. No renombrar migraciones ya aplicadas.
- **Reservas:** ventanas, bonos, aforo, lista de espera y regresiones.
- **Integraciones y procesos asíncronos:** autenticación, webhooks, idempotencia, secretos y reintentos.
- **iOS y experiencia alumna:** comportamiento real, accesibilidad y pruebas de los flujos principales.

## Accesos por función

| Función | Acceso inicial | No conceder por defecto |
| --- | --- | --- |
| Ingeniería frontend | Repositorio y desarrollo aislado | Credenciales de producción, datos personales |
| Ingeniería backend | Repositorio y staging según necesidad | `service_role` de producción, administración permanente |
| Diseño/producto | Especificaciones y prototipos | Infraestructura y base de datos |
| Marketing/SEO | Contenido y analítica autorizada | Repositorio completo, datos de alumnas |
| Atención al cliente | Herramientas de soporte con permisos delimitados | Acceso administrativo a infraestructura |
| Agentes IA | Herramientas y datos mínimos para la tarea | Secretos de producción, escrituras irreversibles autónomas |

**Alta:** identidad individual, MFA, alcance y fecha de revisión. **Baja:** revocar accesos, tokens, sesiones y revisar credenciales compartidas o expuestas.

## Seguridad y comunicación responsable

- El repositorio es público: no abrir incidencias públicas con pasos explotables, credenciales o información de personas.
- Los hallazgos sensibles se comunican al responsable del repositorio por un canal privado acordado. Verificar que la opción de reporte privado de vulnerabilidades de GitHub esté activada antes de utilizarla.
- La mera existencia de tests de seguridad no demuestra que producción esté protegida. `lib/repo-publico-guardia.test.ts` y las pruebas RLS de CI son controles **existentes**, que deben mantenerse y ampliarse en función de riesgos concretos.
- Ningún colaborador ni agente modifica accesos, reglas de protección, secretos o producción sin autorización explícita.

## Documentación y decisiones

Registrar decisiones que afecten a contratos, seguridad o varios dominios en la documentación arquitectónica existente. Evitar documentos duplicados. La información sobre clientes reales, incidentes de seguridad y hallazgos explotables debe almacenarse **fuera del repositorio público** con acceso restringido.
