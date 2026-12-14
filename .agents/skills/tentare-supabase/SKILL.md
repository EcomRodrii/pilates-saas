---
name: tentare-supabase
description: Esquema, SQL, migraciones, RLS, roles, permisos, queries o acceso multi-tenant en Tentare. Actívala por intención y al tocar supabase/**, lib/db/** o lib/permisos*.
---

# Supabase y seguridad de datos

1. Combina esta skill con pagos o reservas cuando esos dominios también cambien.
2. Consulta las secciones `supabase-seguridad` y las demás aplicables en `docs/agent-knowledge/INDEX.md`. Verifica el estado real de migraciones y patrones del código; no infieras producción desde el historial Git.
3. Trata RLS como frontera de seguridad. Prueba llamadas directas por rol y tenant en la suite SQL/RLS, incluyendo grants; una prueba de UI o una llamada con service role no demuestra aislamiento de usuarios.
4. Conserva transiciones, saldos e historial. No apliques migraciones remotas ni alteres datos como parte de una edición local.
5. Ejecuta los tests SQL/RLS existentes y reporta límites del entorno; no confundas tests escritos con ejecutados.
