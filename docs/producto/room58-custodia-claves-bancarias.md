# Custodia de la clave de cifrado de IBAN (SEPA)

Estado: procedimiento técnico propuesto. No acredita cumplimiento: la validación del banco, del asesor jurídico y de seguridad sigue pendiente (ver «Pendiente de validación externa»).

## Qué protege
- `mandatos_sepa.iban` (IBAN de cada alumna) y `studios.sepa_iban` (cuenta acreedora del estudio): AES-256-GCM, formato `enc:v1:<kid>:<iv>:<cuerpo>`, con el estudio (y el mandato) en el dato autenticado: un valor copiado a otra fila no descifra.
- La clave es `SEPA_CLAVE_CIFRADO` (32 bytes en base64). Para rotar se añade `SEPA_CLAVE_CIFRADO_ANTERIOR`.
- Las filas antiguas de `studios.sepa_iban` en claro siguen leyéndose hasta que se recifran (no se corta la remesa).

## Quién puede qué
- Almacenamiento: variables de entorno del proyecto en el proveedor de despliegue, solo entorno de producción, marcadas como sensibles. Nunca en el repositorio, en tickets, en chats ni en logs.
- Acceso a la clave: el mínimo de personas administradoras del proyecto (idealmente dos, para recuperación). Lista nominal a mantener fuera del repositorio.
- Acceso a los datos cifrados: solo `service_role` desde rutas de servidor. Las tablas de auditoría (`banco_accesos_auditoria`, `iban_recifrado_auditoria`) son append-only y solo `service_role`.
- Copia de la clave: en un gestor de secretos distinto del proveedor de despliegue, con acceso separado. Sin copia de la clave, perder la variable = perder todos los IBAN cifrados.

## Rotación (no ejecutar sin autorización expresa de la titularidad)
1. Aplicar la migración `20261218200000` y desplegar el código que la usa (antes, la ruta de remesa falla cerrada por no poder auditar).
2. Generar clave nueva (32 bytes aleatorios) y configurar: `SEPA_CLAVE_CIFRADO`=nueva, `SEPA_CLAVE_CIFRADO_ANTERIOR`=la vigente.
3. Simulación: `npx tsx scripts/recifrar-ibans.ts` (no escribe; informa de qué cambiaría y de errores).
4. Ejecución: `RECIFRADO_AUTORIZADO=si npx tsx scripts/recifrar-ibans.ts --ejecutar --autorizado-por=<persona> --copia-previa=<referencia> --confirmar-host=<host>`. Es idempotente y reanudable (`--desde-mandatos`, `--desde-studios`, `--max`); cada fila se verifica releyendo con la clave nueva sola y se restaura si falla.
5. Verificación: `scripts/recifrar-ibans.ts --verificar`. La clave anterior solo es retirable si todas las filas descifran con la nueva Y se atestigua con `--copias-verificadas=<ref>` que las copias de seguridad retenidas son recuperables (ver `room58-backups-verificacion.md`). Mientras haya copias con datos cifrados con la clave anterior dentro de su retención, **se conserva la clave anterior custodiada**, aunque no esté configurada.
6. Retirada: borrar `SEPA_CLAVE_CIFRADO_ANTERIOR` del entorno y anotar fecha y persona.

## Recuperación
- Pérdida de la clave sin copia: los IBAN cifrados no son recuperables; hay que pedir de nuevo los mandatos/IBAN. Por eso la copia en gestor de secretos es obligatoria.
- Restauración de una copia de BD anterior a una rotación: necesita la clave que la cifró (de ahí conservar la anterior mientras haya copias).

## Si la clave se expone (sospecha o confirmación)
1. Contener: rotar de inmediato (pasos 2–5) con la clave expuesta como «anterior»; retirar el acceso a quien no lo necesite.
2. Revisar `banco_accesos_auditoria` desde la fecha probable de exposición (usuario, estudio, operación, finalidad; sin datos bancarios completos).
3. La clave por sí sola no da los datos (hace falta acceso a la base): determinar si también hubo acceso a la BD. Si lo hubo, es una posible brecha de datos personales: seguir el procedimiento de brechas (aviso sin dilación indebida; objetivo interno 24 h) y notificar a las responsables de cada estudio.
4. Documentar el incidente y las medidas.

## Qué NO queda cubierto
- Las lecturas directas de `iban_ultimos4` (cuatro últimos dígitos) por el panel vía PostgREST no se auditan a nivel de aplicación.
- Quien tenga a la vez la clave y acceso a la base puede descifrar: se mitiga con separación de accesos, no se elimina.

## Pendiente de validación externa
- Asesoría de seguridad/jurídica: suficiencia de la medida (AES-256-GCM, gestión de claves) para el nivel de riesgo.
- Entidad bancaria: requisitos propios sobre custodia de datos de adeudo, si los hubiera.
- Contratos: lo que el acuerdo de encargo afirma sobre cifrado debe coincidir con esto una vez validado.
