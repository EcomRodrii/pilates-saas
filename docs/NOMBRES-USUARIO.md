# Política de @usuario

Identificador global por cuenta, independiente del nombre visible. Nuevas elecciones: ASCII `a-z0-9`, 3–20 caracteres, guardado en minúsculas. Sin trim ni transliteración. El nombre visible conserva sus propias reglas; no se modifican nombres personales. Las búsquedas siguen encontrando identificadores antiguos con Unicode.

La base de datos valida altas y cambios, mantiene la unicidad `lower(nombre)` y serializa el contador: primera elección + dos cambios. Los rechazos no consumen nada. Las cuentas antiguas incompatibles conservan el identificador con `pending_review`; una sustitución válida es gratuita, incluso con dos cambios gastados. Una excepción se vincula a una cuenta y a un nombre exacto; no habilita nuevos nombres Unicode.

## Moderación interna

API `/api/interno/nombres-usuario`, sesión de operador Tentare, MFA según la política del panel y permiso `app.moderate`. Ser propietaria de un estudio no concede acceso.

- `GET`: hasta 100 pendientes; continuar con `?cursor=<último auth_user_id>`. Respuestas privadas sin caché; lecturas auditadas.
- `POST`: JSON con `accion`, `motivo` (10–1000 caracteres) y los campos indicados abajo. El servidor obtiene el actor de la sesión. La decisión y su auditoría se confirman juntas o se revierten juntas.

| accion | Campos |
| --- | --- |
| `revisar` | `cuenta` (UUID): revisión manual y sustitución gratuita |
| `excepcion` | `cuenta`, `nombre` exacto: conservar legado o preautorizar un nombre ASCII reservado |
| `revocar` | `cuenta`: elimina la decisión; recalcula el estado |
| `regla` | `tipo`, `nombre`, `modo` (`exacto`/`contiene`), `activo` (por defecto true); `studioId` obligatorio solo para tipo `estudio` |

Tipos de regla: `reservado`, `estudio`, `abuso`, `permitido`. La allowlist solo admite coincidencias completas (y sufijos numéricos) y nunca anula reservas. Para desactivar una regla, enviar la misma pareja tipo/nombre con `activo:false`. Las reservas de estudios son explícitas, tras comprobar su identidad y posibles homónimos; no reservar automáticamente palabras comunes como «Alma». Un cambio de reglas recalcula estados sin renombrar ni gastar cambios. No hay un panel nuevo de moderación: esta API amplía el backoffice existente.

El catálogo no se envía al navegador ni se expone en APIs de alumnas. Se comparan variantes básicas `0/1/3/4/5/7`, con dos lecturas del `1`, sin transliterar Unicode. Roles cortos y palabras ambiguas se comparan completos para evitar bloquear «botanica», «moderna», «analucia» o «computacion». No hay un filtro infalible de contexto, idiomas o jerga: ampliar reglas con revisión humana y probar falsos positivos antes de activarlas. Tampoco resuelve toda similitud visual entre `l`, `1` e `i`.

## Despliegue y comprobación

Aplicar `20261213231414_politica_nombres_usuario.sql` antes de desplegar la aplicación. La migración no renombra cuentas: solo pasa a minúsculas los identificadores ASCII que llevaban mayúsculas (mismo identificador, la unicidad ya era `lower(nombre)`), sin gastar cambios ni marcarlos como elegidos. Los que llevan acentos se conservan con `pending_review`. El GET ofrece lectura reducida si falta el esquema; el POST depende de la RPC nueva y devuelve 503 si falta, sin recurrir al antiguo UPDATE.

Pruebas: `supabase/tests/nombres-usuario.test.ts` (PostgreSQL local, incluida concurrencia y permisos), `lib/social/{nombre-usuario,endpoints}.test.ts` y `e2e/student-amigas.spec.ts`. Tipos generados con `python3 scripts/gen-db-types.py`.

Estas restricciones no sustituyen RLS, autorización por estudio, consultas parametrizadas ni escape de contenido al renderizar. No registrar intentos rechazados ni publicar el catálogo en el cliente.
