# ROOM 58 · Auditoría de datos bancarios (18-dic-2026)

Alcance: lectura del código de la rama `claude/happy-bohr-l7k8oe` y pruebas locales. **No** se ha mirado producción, ni datos reales, ni la cuenta de Stripe, ni el banco. Esto no certifica PCI DSS ni cumplimiento SEPA.

## Verificado en el código

| Punto | Resultado | Evidencia |
|---|---|---|
| Número completo de tarjeta / CVV | No hay columnas ni campos de tarjeta; la tarjeta se recoge con los formularios de Stripe (el comentario de `lib/api-client.ts:4104` lo dice y no hay ningún campo de PAN/CVC propio). | búsqueda `cvv|cvc|card_number|numero_tarjeta` en `app`, `lib`, `components`, migraciones: sin coincidencias de datos de tarjeta |
| IBAN de la alumna (mandato) | Se guarda cifrado AES-256-GCM (`enc:v1:`), ligado a estudio + mandato; sin clave no se guarda (503); la BD lo exige con un CHECK; el panel solo ve `iban_ultimos4`. | `lib/billing/iban-cifrado.ts`, `app/api/cobros/mandatos-sepa/route.ts` |
| IBAN en Sentry | Se enmascara (`[iban]`) y la clave `iban` se filtra en todo evento de servidor, edge y navegador. | `lib/sentry-scrub.ts`, `lib/sentry-scrub.test.ts` |
| IBAN en el log del servidor (Vercel) | **Corregido**: `errorInterno` escribía el error tal cual en `console.error` (un error de Postgres puede arrastrar el valor que falló); ahora pasa por el mismo saneado. | `lib/errores-servidor.ts:40`, `lib/errores-servidor-aviso.ts` (`detalleSaneado`) + test |
| Fichero de remesa | El servidor **no lo guarda**: se genera y se devuelve en la respuesta; en BD solo queda su `xml_sha256`, importes y `end_to_end_id`. El fichero que la propietaria descarga en su equipo es suyo. | `supabase/migrations/20261218140000_remesas_sepa_ciclo_y_banco.sql` |
| Líneas del banco importadas | Importe, fecha, referencia del recibo y motivo; sin nombres ni IBAN. | misma migración |

## Rotación de la clave
- `SEPA_CLAVE_CIFRADO` (32 bytes, base64) solo vive en Vercel; `SEPA_CLAVE_CIFRADO_ANTERIOR` permite descifrar lo antiguo durante la rotación.
- **Implementado**: `recifrarIban` (`lib/billing/iban-cifrado.ts`) vuelve a cifrar un IBAN con la clave actual y comprueba que se descifra igual; probado (`lib/billing/iban-cifrado.test.ts`).
- **No existe** un proceso que lo ejecute sobre los mandatos guardados: hoy un mandato solo pasa a la clave nueva cuando se edita su IBAN. Antes de retirar la clave anterior hay que recifrar todos; eso es una operación sobre datos reales que Marcos debe lanzar expresamente.
- La custodia de la clave (quién tiene acceso a las variables de Vercel, copia segura de la clave) no es verificable desde el código.

## Hallazgo abierto
- `studios.sepa_iban` (IBAN de la cuenta **acreedora** del estudio, no de alumnas) se guarda **en claro**. Está limitado a servidor (`20260913131051_studios_cuenta_cobro_solo_servidor.sql`: ni `anon` ni `authenticated` lo leen) y no sale en logs/Sentry por el saneado, pero no está cifrado. Si el estudio es autónomo es un dato personal. Cifrarlo exige migrar datos reales y tocar 6 ficheros: no se ha hecho; decidir si se hace.

## No se declara
Cumplimiento PCI DSS, cumplimiento de la normativa SEPA ni de los formatos reales del banco: sin evidencia (cuestionario de Stripe, validación de remesas y devoluciones con una entidad).
