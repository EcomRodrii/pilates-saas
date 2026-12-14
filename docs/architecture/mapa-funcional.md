# Tentare — Mapa funcional de navegación

Estado: BORRADOR. Las responsabilidades indicadas son hipótesis
derivadas de nombres de módulos y deben verificarse en el código.

## Reservas

- `lib/reservar/`: experiencia y flujo de reserva.
- `lib/reservas/`: reglas de reserva, consumos y liberación.
- `lib/lista-espera/`: gestión de ofertas y plazas liberadas.
- `lib/calendario/`: calendario y sesiones.

## Pagos y facturación

- `lib/billing/`: reglas de suscripciones y cobros.
- `lib/cobros/`: operaciones de cobro y recibos.
- `lib/pos/`: operaciones de punto de venta.
- `lib/verifactu/`: cumplimiento y registros fiscales.

## Alumnas

- `lib/student/`: experiencia de la aplicación alumna.
- `lib/socios/`: identidad, cuentas y derechos.
- `lib/clientas/`: gestión de clientas del estudio.

## Equipo

- `lib/equipo/`: personal y administración.
- `lib/sustituciones/`: cobertura y cambios de instructoras.

## Automatizaciones e inteligencia

- `lib/decision/`: decisiones y control.
- `lib/inngest/`: ejecución de procesos.
- `lib/asistente/`: asistente y acciones.
- `lib/tenti/`: funcionalidades del asistente Tenti.

## Integraciones

- `lib/integraciones/`: configuración y credenciales.
- `lib/plataformas/`: conexiones con plataformas externas.
- `lib/network/`: red y funcionalidades de descubrimiento.

## Comunicaciones

- `lib/notifications/`: motor y eventos de notificación.
- `lib/notificaciones/`: recordatorios y tareas programadas.
- `lib/emails/`: comunicaciones por correo.
- `lib/mensajeria/`: mensajería.

## Infraestructura

- `lib/auth/`: autenticación.
- `lib/db/`: acceso a datos.
- `lib/api-publica/`: API pública.

## Reglas de navegación

1. Buscar primero en el dominio correspondiente.
2. Identificar consumidores antes de modificar exportaciones.
3. Revisar pruebas de contrato y seguridad.
4. No asumir que dos carpetas tienen lógica duplicada.
5. No mover archivos solo para reducir carpetas.
6. Consultar el grafo de dependencias antes de refactorizar.
7. No cargar inventarios completos en el contexto del agente.

## Validación pendiente

- Responsabilidades reales y propietarios de cada módulo.
- Dependencias permitidas y prohibidas.
- Límites entre servidor y cliente.
- Contratos públicos y puntos de entrada.
- Clasificación de carpetas todavía no documentadas.
