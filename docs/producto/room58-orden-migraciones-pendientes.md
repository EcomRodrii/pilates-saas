# Migraciones de ROOM 58 pendientes en producción: estado y orden seguro

Estado comprobado en solo lectura el 18-dic-2026 sobre producción (Supabase `dwqvdycjcffqwfkzapvi`). **No se ha ejecutado nada.**

## Qué hay aplicado
- Aplicadas: `…120000` a `…120500`, `…140000`, `…150000`, `…160000`, `…170000` y la del IBAN. Esta última **consta con otra versión**: el repo la llama `20261218200000_iban_estudio_cifrado_y_auditoria_bancaria` y producción la registró como `20261218142552` con el mismo nombre. El check de deriva (`scripts/comprobar-deriva-migraciones.mjs`) cruza por nombre, así que no la marca; un `supabase db push` por versión sí la vería como pendiente e intentaría repetirla (falla: sus `create policy` y `create trigger` no son idempotentes). **No usar `db push`**; si algún día se quiere alinear, corregir la versión registrada o el nombre del fichero, no re-ejecutar.
- **No aplicadas** (ninguna con otro nombre: no existe ninguno de sus objetos):
  - `20261218180000_salud_desactivada_solo_su_estudio`: `estudio_salud_desactivada` sigue siendo `SECURITY DEFINER` y comprueba la claim `role` del JWT.
  - `20261218190000_dpa_huella_y_archivo_politica`: faltan la restricción `dpa_hash_es_sha256_del_texto`, las tablas `archivo_politica_conservacion` y `archivo_evidencia_auditoria`, las funciones `archivo_configurar_politica` y `archivo_aplicar_politica`, y la auditoría en `archivo_purgar_vencidas`.

## Qué código depende de ellas
- **180000 (salud):** ningún código de aplicación la necesita para funcionar. La usa el disparador `salud_bloquear_escritura` (migración `…120000`), que ya llama a la función viva. Efecto de no aplicarla: la comprobación por claim del JWT permite, con el rol `authenticated` sin claims, preguntar por el ajuste de otro estudio (lectura de un booleano; no escribe nada). Es un defecto de seguridad menor ya conocido, no una rotura.
- **190000 (huella/archivo):** el código desplegado no la necesita: `app/api/estudio/dpa/descarga/route.ts` recalcula la huella él mismo, y ningún código llama a las funciones del archivo (lo vigila `lib/retencion/archivo-evidencia-sin-plazos-activos.test.ts`). Efecto de no aplicarla: **se podría publicar una versión del acuerdo cuya huella no corresponda a su texto**, porque la restricción no existe.

## Orden seguro (a ejecutar solo con autorización expresa)
1. Comprobar que hay una copia reciente restaurable (Supabase → Backups).
2. `190000` **antes de publicar ningún acuerdo.** Es aditiva; la restricción es `NOT VALID` (no revisa filas existentes; hoy hay 0 versiones). Verificar después: restricción, 2 tablas con RLS y política `exige_doble_factor`, funciones sin ejecución para `anon` ni `authenticated`, y que `archivo_purgar_vencidas` audita.
3. `180000` (cambia una función de `SECURITY DEFINER` a `SECURITY INVOKER`; sin datos). Verificar con un usuario de un estudio que preguntar por otro da `false` y que el bloqueo de escritura de salud sigue funcionando.
4. Aplicarlas con su nombre y su versión del repo, de una en una, y comprobar el check de deriva después.
5. Solo entonces, con el texto validado, publicar la versión del acuerdo (otra decisión, otro permiso).

No dependen entre sí: pueden ir en cualquier orden, pero `190000` es la que bloquea la publicación del acuerdo.
