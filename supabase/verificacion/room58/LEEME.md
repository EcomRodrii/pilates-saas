BD desechable (PostgreSQL 16 local, NUNCA producción) con un esquema MÍNIMO que imita Supabase (roles, auth.jwt, RLS por estudio) y datos ficticios.
No es el esquema real: demuestra triggers y políticas de estas migraciones, no el resto del sistema.
Orden: 01-esquema-minimo-sintetico.sql → nivel_acceso_suficiente (migr 20261003102845, líneas 70-84) → migración de #3135 → 20261218120000/120100/120200 → 02-pruebas-dos-estudios.sql.
