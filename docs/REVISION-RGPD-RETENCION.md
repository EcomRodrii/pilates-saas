# Revisión técnica de retención y supresión RGPD

Revisión del código y migraciones, 29-11-2026. Es un inventario técnico para
cerrar decisiones y evidencias; **no sustituye una validación jurídica**. No se
han borrado ni actualizado datos de producción como parte de esta revisión.

## Evidencia de implementación

- `lib/socios/supresion-clasificacion.ts` clasifica las tablas en BORRAR,
  ANONIMIZAR o CONSERVAR y explica la finalidad. `supresion-cobertura.test.ts`
  obliga a clasificar las tablas tipadas que apuntan a una socia y mantiene la
  clasificación sincronizada con la función SQL.
- `public.anonimizar_socio` realiza la operación principal en una transacción;
  la ruta `app/api/socios/eliminar/route.ts` limita la petición a la propietaria
  del estudio, comprueba que la ficha pertenezca a ese tenant y registra los
  fallos de Stripe/Auth para reintentarlos. Los objetos de Storage se eliminan
  antes de las filas para evitar huérfanos.
- La exportación tiene una lista explícita de exclusiones en
  `lib/socios/exportar-datos-socia.ts`; la salud y notas internas no se incluyen
  en la exportación ordinaria y las lecturas de salud se auditan.
- `purgar_datos_caducados()` corre a diario por `pg_cron` y solo es ejecutable
  por `service_role`/`postgres`. Purga límites de velocidad (1 día), webhooks
  completados (30 días), notificaciones (12/24 meses), analítica (13 meses),
  logs (24 meses), rebotes sin ficha activa (12 meses) e historial cron (14
  días). La ampliación de `auditoria_estudio` conserva seis años y luego purga.
- Las pruebas de cobertura/exportación/supresión son pruebas de código. No
  prueban por sí solas una solicitud real de derecho extremo a extremo en la
  base de producción.

- Origen de las altas (Crecimiento F1, 19-12-2026). `socios.origen_lead` y
  `widget_eventos.origen` guardan una etiqueta de canal (`?ref=` o UTM),
  nunca un dato personal: `lib/reservar/origen-llegada.ts` descarta correos y
  teléfonos y la migración `clientas_nuevas_por_origen` vacía los antiguos que
  lo parezcan. El origen no se guarda en el dispositivo de la alumna (solo en
  memoria, `lib/reservar/origen-sesion.ts`). Se exporta con la ficha, se borra
  al anonimizarla, y en `widget_eventos` se purga a los 13 meses. Tentare lo
  trata como encargado por cuenta del estudio; que el acuerdo de encargo
  vigente lo cubra queda pendiente de confirmar (texto en `dpa_versiones`).

## Riesgos y decisiones pendientes

1. **Accesos a ficha de salud:** `lecturas_ficha_salud` se conserva al suprimir
   la ficha y no tiene plazo de retención. Definir finalidad, plazo, acceso,
   borrado y tratamiento al suprimir; no fijar aquí un periodo sin aprobación
   del responsable y revisión jurídica.
2. **Plazos técnicos:** el SQL indica expresamente que los plazos de las tablas
   técnicas necesitan validación legal. Acordar y publicar una tabla de
   categorías, finalidad, evento que inicia el plazo, periodo y excepción; luego
   sincronizarla con SQL, comentarios y tests.
3. **Evidencia de consentimiento/contrato:** la supresión seudonimiza y conserva
   fecha, tipo, origen y prueba textual/huella según la tabla. Confirmar qué
   campos son necesarios para acreditar obligaciones, limitar quién los ve y
   definir caducidad. La seudonimización no equivale a anonimización.
4. **Solicitudes de derechos:** se conserva prueba de ejercicio y resolución;
   limitar el texto libre `nota`, evitar PII innecesaria y fijar caducidad.
5. **Tarjetas regalo y registros fiscales:** se conservan por saldo/contabilidad;
   revisar los datos de terceras personas (compradora y destinataria), su
   minimización y separación de los datos de la socia suprimida.
6. **Operación de supresión:** verificar en entorno de integración fallos
   parciales de Storage/Stripe/Auth, reintento idempotente, multi-tenant y
   recuperación de terceros. Mantener trazas sin copiar identidad o contenido
   sensible.
7. **Backups y proveedores:** este inventario no aporta evidencia del plazo de
   borrado en copias, Stripe, correo, analítica u otros encargados. Documentar
   sus plazos y cómo una supresión se propaga o queda pendiente.

## Criterio para cerrar

No marcar la retención RGPD como resuelta hasta que exista aprobación de la
política por el responsable/revisión legal, los plazos estén implementados en
los jobs correspondientes, y haya pruebas de exportación/supresión/reintentos
con datos representativos sin usar producción. Los hallazgos pendientes no se
resuelven borrando datos históricos automáticamente.
