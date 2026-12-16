<!-- content-sha256: 84dfd568d6a4f24c57dfbeab2aad870c6b19e422ebc5c47ffe8e15b485c612b3; original lines: 1862-1872 -->
## Pausa de membresía (7-dic-2026)

`pausas_membresia` (una abierta por persona; solo escribe el servidor: `crear/modificar/finalizar_pausa_membresia`).
`vuelve_el` es el primer día FUERA; NULL = la termina una persona. Para cada plan reutiliza `congelaciones` (`pausa_id`).
- El bloqueo de reservas sale de las FECHAS (`socio_en_pausa`), no de que haya corrido el cron. Una vía nueva que dé
  plaza lo respeta.
- ⚠️ La cuota de mantenimiento es un recibo `rec-mant-<pausa>-<día>` **sin suscripción y sin `es_renovacion`**: con
  suscripción no se cobraría (`CUOTA_PAUSADA`) y un impago la cancelaría. No se cobran periodos atrasados ni se devuelve
  nada solo.
- Transiciones y cobros: pg_cron `pausas-membresia` (SQL, cada hora). Recuperaciones y créditos no se alargan.

<!-- verified-notes -->
