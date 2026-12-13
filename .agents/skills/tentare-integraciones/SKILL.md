---
name: tentare-integraciones
description: Integraciones externas, APIs, correos, cron, webhooks, asistentes o transferencia entre sistemas. Actívala por intención y al tocar app/api/**, webhooks, integraciones o correo.
---

# Integraciones de Tentare

1. Selecciona también la skill del dominio afectado (pagos, reservas o Supabase); una integración puede cruzar varios dominios.
2. Consulta `docs/agent-knowledge/INDEX.md` para cada dominio y sigue datos, identidad, permisos, reintentos, idempotencia y observabilidad de extremo a extremo.
3. Comprueba contrato, autenticación, límites y comportamiento ante timeout/fallo parcial. No expongas credenciales ni datos de socias en logs.
4. Usa tests con mocks para caminos locales y sandbox para integraciones cuando esté configurado; no afirmes que una integración real se probó si no se ejecutó.
