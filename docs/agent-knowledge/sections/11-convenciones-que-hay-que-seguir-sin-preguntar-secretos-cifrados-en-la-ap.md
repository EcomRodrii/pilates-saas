<!-- content-sha256: e4a3a72c07c5c94280a0e389d5063574b6e8cf597d733d37d6efd19c1f73c28c; original lines: 199-208 -->
- **Secretos cifrados en la app, y la BD lo exige**: credenciales e `integraciones.config`
  (CHECK `enc:v1:`), IBAN de los mandatos (`lib/billing/iban-cifrado.ts`, `SEPA_CLAVE_CIFRADO`;
  el navegador ni escribe la tabla ni lee la columna) y copias en R2
  (`lib/backups/cifrado-copias.ts`, `BACKUPS_CLAVE_CIFRADO`). Sin clave no se guarda un secreto
  en claro: se falla a la vista.
  ⚠️ **`integraciones` solo la LEE la propietaria** (`owner_integraciones_lectura`, migr
  20260930110315): para gerencia y recepción llega vacía. Para decidir algo en el panel según
  si una conexión está encendida, `integracionActiva(tipo)` del contexto (tipos de
  `integraciones_activas()`, migr 20261007144207), nunca `integraciones.some(...)` a pelo: así
  se les escondió «Añadir → ClassPass» y el check-in de recepción no abría con Kisi (7-oct-2026).
<!-- verified-notes -->
