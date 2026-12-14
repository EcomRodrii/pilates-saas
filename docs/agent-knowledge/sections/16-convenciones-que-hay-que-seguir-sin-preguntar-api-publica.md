<!-- content-sha256: 810a418f56b1852ab0321cffee6536b89e1c9469c356263d817e499bbaf3f8a6; original lines: 233-249 -->
- **API pública** (`docs/api-publica.md`): UNA puerta, `conApiPublica` (lib/api-publica/servidor.ts),
  para tokens OAuth y claves de API; rutas en `app/api/v1` (`/api/oauth/v1` es alias permanente:
  no romper Zapier). Corre con service-role: cada consulta filtra `ctx.studioId` (lo exige
  `lib/api-publica/rutas.test.ts`) y sale por un serializador con lista blanca, nunca `select('*')`.
  Una credencial nunca ve más que el rol que la concedió, comprobado en cada petición. Claves: solo
  PROPIETARIO; la API está activa en TODOS los estudios (16-oct-2026; /interno solo apaga uno concreto: `lib/api-publica/acceso.ts`); el límite por plan va SOLO en
  `scopesDelPlan()` (hoy no recorta: no inventar límites comerciales).
  Eventos y webhooks (F2, `lib/api-publica/webhooks/`): los registra un TRIGGER
  (`api_registrar_evento`), nunca el código, y solo cuando cambia una columna de `COLUMNAS`;
  un recurso nuevo con eventos lleva su trigger + su entrada en el catálogo (lo cruza
  `catalogo.test.ts`). Toda llamada saliente a una URL del estudio va por `enviarWebhook`
  (SSRF: IP comprobada al CONECTAR, sin redirecciones); nunca un `fetch` a pelo.
  Los POST aceptan `Idempotency-Key` y lo resuelve `conApiPublica` (lib/api-publica/idempotencia.ts):
  un POST nuevo en `app/api/v1` lo hereda sin hacer nada, y no debe saltarse esa puerta.
  Claves de cadena (`lib/api-publica/cadena.ts`): una clave para todas las sedes de la dueña, pero
  cada petición sigue yendo a UNA sede, la de la cabecera `Tentare-Estudio`, que comprueba la
  puerta. Nunca un endpoint que lea varias sedes de golpe: rompería el filtro por `ctx.studioId`.
<!-- verified-notes -->
