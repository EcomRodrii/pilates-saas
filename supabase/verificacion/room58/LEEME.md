BD desechable (PostgreSQL 16 local, NUNCA producción) con un esquema MÍNIMO que imita Supabase (roles, auth.jwt, RLS por estudio) y datos ficticios.
No es el esquema real: demuestra triggers y políticas de estas migraciones, no el resto del sistema.
Orden: 01-esquema-minimo-sintetico.sql → nivel_acceso_suficiente (migr 20261003102845, líneas 70-84) → migración de #3135 → 20261218120000/120100/120200 → 02-pruebas-dos-estudios.sql.

## 04 — alta manual con edad declarada (migración 20261218120300)
Aplicar tras 01 y las migraciones 120000-120300. Prueba con datos ficticios: política activa (sin fecha y sin confirmación → rechazo; menor → rechazo; mayor confirmado → permitido) y política apagada sin cambios. No simula los grants por columna reales de `socios`.

## Baja del estudio y evidencia (sin script de BD)
Cubierto por `lib/retencion/purga-conserva-evidencia-room58.test.ts` (contrato sobre el SQL): la purga no menciona `dpa_aceptaciones`, `dpa_versiones` ni `mandatos_sepa_historial`, no borra `studios`, y ambas tablas son inmutables. Plazos de conservación: DECISIÓN LEGAL PENDIENTE, no definidos aquí. No hay test en BD real de la baja.
