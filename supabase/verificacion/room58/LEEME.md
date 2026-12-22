BD desechable (PostgreSQL 16 local, NUNCA producción) con un esquema MÍNIMO que imita Supabase (roles, auth.jwt, RLS por estudio) y datos ficticios.
No es el esquema real: demuestra triggers y políticas de estas migraciones, no el resto del sistema.
Orden: 01-esquema-minimo-sintetico.sql → nivel_acceso_suficiente (migr 20261003102845, líneas 70-84) → migración de #3135 → 20261218120000/120100/120200 → 02-pruebas-dos-estudios.sql.

## 04 — alta manual con edad declarada (migración 20261218120300)
Aplicar tras 01 y las migraciones 120000-120300. Prueba con datos ficticios: política activa (sin fecha y sin confirmación → rechazo; menor → rechazo; mayor confirmado → permitido) y política apagada sin cambios. No simula los grants por columna reales de `socios`.

## Baja del estudio y evidencia (sin script de BD)
Cubierto por `lib/retencion/purga-conserva-evidencia-room58.test.ts` (contrato sobre el SQL): la purga no menciona `dpa_aceptaciones`, `dpa_versiones` ni `mandatos_sepa_historial`, no borra `studios`, y ambas tablas son inmutables. Plazos de conservación: DECISIÓN LEGAL PENDIENTE, no definidos aquí. No hay test en BD real de la baja.

## 05 — ensayo del acuerdo: aceptación, descarga y baja lógica (datos ficticios)
Tras 01 y las migraciones 120000-120300: `psql -d <bd> -f 05-pruebas-acuerdo-baja.sql` (escribe `dpa-fila.json` en el directorio actual) y después `node --experimental-strip-types 05b-verificar-descarga.ts dpa-fila.json`.
Prueba: sin versión publicada no hay aceptación posible; con una versión ficticia, A acepta con la identidad de su ficha, no puede repetir, B no la ve; la descarga conserva texto, huella (recalculada), identificador, firmante, fecha y titular; la baja lógica no pierde la evidencia y el estudio no se puede borrar (FK 23503); aceptación y versión son inmutables.
**Es un ensayo técnico, no la aprobación del acuerdo real**: el texto es de prueba, sin valor jurídico. El esquema es mínimo (`studios` y sus grants simulados).
Referencias oficiales aportadas por Marcos (no verificadas desde este entorno; no sustituyen la revisión jurídica ni verifican proveedores): RGPD art. 28 (EUR-Lex 32016R0679), cláusulas responsable–encargado (EUR-Lex 32021D0915), guía de contratos de la AEPD.

## 06 y 07 — recorrido real con dos/tres estudios ficticios (servidor y Supabase locales reales)
Requieren `supabase start` + `supabase db reset --no-seed` (con los ajustes del job `calidad-rls` del CI y el CLI 2.114.0), `next dev` con `NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` locales y una `SEPA_CLAVE_CIFRADO` de prueba (32 bytes en base64), y `SUPABASE_LOCAL_*` exportadas.
- `node --experimental-strip-types 06-recorrido-dos-estudios.ts` (sobre BD recién reseteada: comprueba también «sin versión publicada»): alta mínima, controles menores/salud/IA, mandato → remesa 19.14 → devolución simulada, aceptar y descargar el acuerdo de ensayo, baja lógica.
- `node --experimental-strip-types 07-panel-navegador.ts <carpeta>` (Chromium vía `CHROMIUM=`): la pantalla `/configuracion/proteccion-datos` en un navegador real; deja capturas.
Simulado: el paso «remesa enviada al banco» (el recibo se pasa a EN_CURSO por servicio) y la devolución. No existe importación de ficheros de devoluciones ni conciliación.

## 08 y 09 — remesas/banco y doble factor (servidor y Supabase locales reales, datos ficticios)
- `08-remesas-y-banco.ts` (migración 20261218140000; probada junto a la serie de #3137, 20261218130000): remesa generada → descargada → envío REGISTRADO por el estudio → fichero del banco (pain.002 / camt.054 ficticios). Comprueba que «enviada» solo sale de un registro manual, que aceptada/rechazada solo salen de un fichero del banco, que una devolución ambigua (EndToEndId compartido, o recibo en dos remesas) o con importe distinto no modifica nada, el reintento tras un corte (línea PENDIENTE_APLICAR), la concurrencia (4 importaciones a la vez) y la inmutabilidad. La ruta limita a 10/min: el script espera y reintenta ante un 429.
- `09-doble-factor-acuerdo.ts`: con la política vigente (estudio que exige doble factor, o persona con factor TOTP) el token aal1 NO lee ni acepta (401) ni ve la fila por RLS; con aal2 sí, y se registra `nivel_autenticacion = aal2`. El nivel registrado es evidencia; la política obligatoria sigue siendo la de `verificarSesionStaff` y la RLS.
- `11-reintento-confirmacion.ts`: reintento de la confirmación del acuerdo hasta ENVIADA por la ruta HTTP y por el botón de la pantalla, con el proveedor SIMULADO del proceso de pruebas (`DPA_CONFIRMACION_CORREO=activa DPA_CONFIRMACION_PROVEEDOR=simulado DPA_CONFIRMACION_SIMULADO_FALLOS=3`, solo fuera de producción). No envía nada.
- Formatos ISO 20022 escritos según el estándar y NO contrastados con ficheros reales de ningún banco.

## Aceptar el acuerdo exige doble factor (aal2)

POST `/api/estudio/dpa` devuelve 403 `SEGUNDO_FACTOR_REQUERIDO` si la sesión no es aal2, sin tocar `verificarSesionStaff` ni el guard de la lista cerrada. 06/07/09 inscriben un TOTP ficticio real; 09 comprueba aal1 → 403 (lectura sigue 200) y aal2 → 201. Orden recomendado sobre BD limpia: 06, 07, 09, 08 (el límite de 10/min obliga a esperar entre 07 y 09).
