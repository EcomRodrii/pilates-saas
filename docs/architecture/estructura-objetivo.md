# Tentare — Propuesta de organización del código

Estado: BORRADOR. No autoriza migraciones automáticas.

## Objetivo

Organizar Tentare por responsabilidades claras, reducir
el acoplamiento innecesario y facilitar la navegación
del repositorio por desarrolladores y agentes de IA.

## Diagnóstico inicial

- 118 carpetas de primer nivel en lib/.
- 44 carpetas con 1-3 archivos de implementación.
- 529 relaciones dirigidas entre áreas.
- 89 pares de áreas con dependencias bidireccionales.
- supabase-data-admin.ts concentra múltiples dominios.

Estas métricas no demuestran por sí solas defectos.

## Dominios propuestos

### Estudios y operaciones
- Estudios y configuración.
- Calendario y sesiones.
- Reservas y listas de espera.
- Clientas y alumnas.
- Equipo e instructoras.

### Negocio y facturación
- Cobros y pagos.
- Bonos y suscripciones.
- Facturación y fiscalidad.
- Punto de venta.

### Experiencia de alumnas
- Portal y aplicación.
- Comunidad y relaciones sociales.
- Gamificación.
- Contenido bajo demanda.

### Plataforma
- Autenticación y autorización.
- Persistencia y acceso a datos.
- Integraciones.
- Notificaciones y mensajería.
- Procesos en segundo plano.
- Observabilidad.

## Principios de migración

1. No mover archivos por tamaño de carpeta.
2. Mantener tests junto a la funcionalidad.
3. No modificar migraciones SQL ya aplicadas.
4. Preservar permisos, RLS y aislamiento por estudio.
5. Conservar contratos públicos y compatibilidad temporal.
6. Cambios pequeños, reversibles y con pruebas.
7. No crear carpetas nuevas sin responsabilidad definida.
8. No migrar automáticamente todo lib/ a domains/.

## Próximos análisis

- Identificar responsabilidades reales de módulos centrales.
- Definir límites de dependencia permitidos.
- Distinguir infraestructura de lógica de negocio.
- Detectar posibles duplicaciones funcionales.
- Diseñar migraciones incrementales con criterios de aceptación.

## Restricciones

Este documento es una propuesta inicial.

No implica cambios de rutas, endpoints, base de datos,
autorización, pagos ni comportamiento funcional.
