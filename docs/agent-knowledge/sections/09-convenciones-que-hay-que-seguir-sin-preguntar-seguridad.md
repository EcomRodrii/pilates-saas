<!-- content-sha256: 3710d02bdf93da14a8bc3438c3a97350b0c80861055c7a80ab7c5efc324e15b2; original lines: 116-137 -->
- **Seguridad**: la RLS es la cerradura real, la UI nunca es el límite de seguridad — regla
  explícita y repetida en `lib/permisos-reglas.ts`. Cualquier permiso nuevo se implementa en
  ambos sitios o no está terminado.
  ⚠️ **En una política, las funciones de ayuda van SIEMPRE envueltas**: `( select
  public.current_rol() )`, nunca `current_rol()` a pelo (igual `current_studio_id`, las
  `puede_*`, `auth.uid`…). A pelo, Postgres las ejecuta por cada fila: el embudo del widget
  cortó por timeout con 2.000 filas. Migr `20261004222102` las envolvió todas (4-oct-2026,
  0 diferencias de filas visibles, ~5× más rápido); solo vale para funciones STABLE.
  ⚠️ **`REVOKE EXECUTE ... FROM PUBLIC` NO basta para una función "solo service_role".**
  `pg_default_acl` en `dwqvdycjcffqwfkzapvi` da `EXECUTE` en toda función `SECURITY DEFINER`
  nueva DIRECTO a `anon`/`authenticated`/`service_role`, no solo a `PUBLIC` — revocar
  `PUBLIC` no les quita nada porque el privilegio no viene heredado de ahí. Pasó de verdad en
  `reservar_numero_factura` (10 args): llevaba `revoke ... from public` y un comentario que
  decía "nadie del cliente debe poder llamarla", y `authenticated` tenía `EXECUTE` igual
  (PR #769, corregido). Cualquier función pensada para cron/webhook/admin exclusivamente
  necesita los tres pasos explícitos: `REVOKE ... FROM anon`, `REVOKE ... FROM
  authenticated`, `GRANT ... TO service_role` — y verificar con `has_function_privilege`
  para los tres roles después, nunca fiarse del comentario SQL. Auditoría completa del
  catálogo `public` hecha el 2026-08-12: solo ese caso era real, el resto de funciones que
  `get_advisors` marca como ejecutables por `anon`/`authenticated` son intencionales
  (RPCs llamadas por el cliente, helpers de RLS en `CREATE POLICY`, guards internos de
  defensa en profundidad) — no las "corrijas" sin cruzar antes contra `.rpc('` en `lib/`.
<!-- verified-notes -->
