# Conservación tras una supresión: plazos y excepciones (propuesta, APAGADA)

Nada de esto está activo ni migrado: `CONSERVACION_ACTIVA=false`, el SQL es `conservacion.sql` y **no hay purga**.
Los criterios necesitan una política aprobada por el responsable; sin ella no se segrega nada.

## Plazos

| Qué | Plazo | Desde cuándo | Si falta el hecho |
|---|---|---|---|
| Responder la solicitud | 1 mes, prorrogable comunicándolo | recepción | — |
| Registro de la solicitud | mínimo 5 años (criterio interno, no obligación literal del RGPD) | cierre efectivo | no corre |
| Contable | 6 años (art. 30 CCom, cuando aplica) | último asiento del obligado | en revisión, no purgable |
| Tributario | 4 años (LGT, con interrupciones) | día siguiente al fin del plazo de declaración | en revisión, no purgable |
| Reclamación concreta | la que documente la retención (causa, responsable, revisión, cierre) | su hecho | solo alarga lo afectado |

Vale el vencimiento más tardío de las causas documentadas. No se calcula desde la fecha de emisión ni se aplica a la ficha entera.

**Cierre efectivo**: supresión ejecutada, retenciones segregadas, respuesta final enviada y terceros resueltos o exceptuados.
Un acuse automático o un envío al tercero no cierran.

## Qué se segrega y cuándo

- Factura y recibo cobrado (también reembolsado entero), y sus rectificativas: fiscal, lo leen los roles fiscales.
  La API pública, sus webhooks y la exportación de la clienta no los entregan; los totales del asistente los suman sin nombre.
- Consentimientos, aceptaciones, firmas y mandatos sin uso: bloqueados; solo acceso excepcional auditado.
- Recibo anulado sin factura: bloqueado. Venta de la Caja pagada: fiscal; anulada: bloqueada; la que espera pago no se toca.
- Lo que llega **después** de segregar se trata igual al escribirse (disparadores). Un cobro que vuelve a quedar por
  cobrar se suelta, con su factura y los mandatos.
- Un fallo al segregar **nunca deshace ni detiene un cobro**: queda como incidencia, el dato sigue visible hasta
  repararlo (equipo de Tentare, «Segregar ahora», o el propio cierre, que vuelve a segregar).
- Un bloqueo puesto por error se puede **retirar para siempre** (pide la propietaria, aprueba otra persona).
- Una corrección abre el bloqueo hasta que caduca la autorización (7 días) y vuelve solo.

## Terceros

Stripe se consulta en vivo **siempre** antes de cerrar. Cada excepción cubre tercero, referencia y motivo exactos, caduca
en `revisar_el`, la propone la propietaria y la aprueba otra persona del equipo sobre la versión que ha visto.

| Motivo | Qué permite |
|---|---|
| `sin_respuesta` | cerrar con ese pendiente; lo verificable en Stripe se sigue comprobando |
| `no_verificable` | igual |
| `sin_acceso_a_cuenta` | además, tolerar que un pago no se pueda mirar: cuenta sin acceso, o cobrado en una cuenta que ya no consta. Un cliente vivo en una cuenta accesible sigue impidiendo el cierre |

Una excepción no es una supresión: queda anotada como tal.

## Lecturas que no se filtran

El bloqueo corta la lectura y los envíos ordinarios. El proceso del cobro y lo fiscal (webhooks, conciliación,
devoluciones, Veri\*Factu, cierre de año, cobro en mostrador) sigue leyendo sus filas: es la finalidad por la que se conservan.
