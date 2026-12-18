# ROOM 58 — Matriz de requisitos (PR #3136)

Estado a 18-dic-2026. **Nada de esto está aprobado, publicado, firmado ni validado en producción.** Tres columnas, que no se mezclan:

- **Implementación**: código y migraciones en esta rama.
- **Prueba (datos ficticios)**: qué la ejercita. **CI** = corre en GitHub Actions (`Tests unitarios`, `RLS — base de datos real`, `E2E`); **local** = script de `supabase/verificacion/room58/` ejecutado a mano contra Supabase local + `next dev` (no corre en CI). Proveedor de correo simulado; sin bancos, Stripe, IA ni correo reales.
- **Aprobación externa**: lo que ninguna prueba puede dar (asesoría jurídica, Marcos, proveedor, banco).

Un test en verde prueba que el comportamiento existe, no que el requisito jurídico esté cumplido.

## A. Requisitos

| # | Requisito | Implementación | Prueba (datos ficticios) | Aprobación externa pendiente |
|---|---|---|---|---|
| 1 | Acuerdo art. 28: versión, aceptación inmutable, firmante, doble factor | `supabase/migrations/20261218120200_dpa_versiones_y_aceptaciones.sql`, `…120400_dpa_representacion_y_autenticacion.sql`, `app/api/estudio/dpa/route.ts` (AAL2 en el POST), `lib/dpa/reglas.ts` | CI: `lib/dpa/reglas.test.ts`, `lib/politica-datos.test.ts`. Local: `05-pruebas-acuerdo-baja.sql`, `09-doble-factor-acuerdo.ts` (aal1 → 403/401, aal2 → 201, RLS) | Texto del acuerdo, firmante de Tentare, redacción de la declaración, poderes |
| 2 | Confirmación y justificante de la aceptación (versión, fecha, estudio; sin mandatos ni datos de clientas; no se duplica) | `supabase/migrations/20261218160000_dpa_confirmaciones.sql`, `lib/dpa/confirmacion.ts`, `lib/dpa/confirmacion-servidor.ts`, `app/api/estudio/dpa/descarga/route.ts` | CI: `lib/dpa/confirmacion.test.ts`, `supabase/tests/dpa-confirmacion.test.ts` (apagado → 0 llamadas; 1 envío; 5 concurrentes → 1; reserva abandonada; sin correo verificado → OMITIDA) | Texto del correo, si adjunta justificante, activar `DPA_CONFIRMACION_CORREO`, dominio/remitente Resend, sello de tiempo cualificado (no implementado) |
| 3 | Reintento si falló el envío tras guardar la aceptación (sin volver a firmar) | `app/api/estudio/dpa/confirmacion/route.ts` (propietaria + AAL2, idempotente, auditada `DPA_CONFIRMACION_REINTENTADA`), botón «Reintentar confirmación» en `app/(dashboard)/configuracion/proteccion-datos/page.tsx`, `proveedorDeConfirmacion` (simulado solo fuera de producción) | CI: `supabase/tests/dpa-confirmacion.test.ts`, `lib/dpa/reintento-confirmacion-contrato.test.ts`, `lib/dpa/confirmacion.test.ts`. Local: `09-…` y `11-reintento-confirmacion.ts` (HTTP + pantalla hasta ENVIADA, auditoría, aislamiento entre estudios) | Envío real a Resend sin probar |
| 4 | Archivo independiente de evidencia contractual; cierre del estudio sin borrar justificante ni dejar acceso | `supabase/migrations/20261218150000_archivo_evidencia_contractual.sql` (solo servidor, inmutable, retención y suspensión de purga) | CI: `supabase/tests/archivo-evidencia-contractual.test.ts`, `lib/retencion/archivo-evidencia-sin-plazos-activos.test.ts`, `lib/retencion/purga-conserva-evidencia-room58.test.ts`, `supabase/tests/borrado-de-estudio.test.ts` | **Plazos** (6 años, 30 días, 90 días de copias, mandatos SEPA), cuándo y quién archiva/purga. Ningún código ni cron llama hoy a archivar/cerrar/purgar (un test lo fija) |
| 5 | Alta mínima (opt-in): solo nombre y correo | `supabase/migrations/20261218120500_politica_alta_minima.sql`, `lib/politica-datos.ts`, `app/api/public/politica-alta/route.ts`, `app/(dashboard)/clientas/page.tsx`, `app/reservar/[slug]/page.tsx` | CI: `e2e/clientas-alta-minima-menores.spec.ts` (panel: por defecto exige apellidos; mínima no; con menores exige 18 años), `e2e/reservar-alta-minima.spec.ts` (checkout), `supabase/tests/controles-datos-entradas-reales.test.ts` (ajuste guardado por la ruta real y publicado como dos booleanos) | Decisión de producto de activarla por defecto: hoy sigue opt-in |
| 6 | Menores: bloqueo por edad **declarada**, o admisión solo con **autorización declarada** de madre, padre o tutor (opt-in; umbrales 14 y 18 en `lib/menores/autorizacion-tutor.ts`) | `…120000_politica_datos_estudio.sql`, `…120300_alta_manual_edad_declarada.sql`, `…20261218170000_politica_autorizacion_tutor.sql`, `lib/politica-datos.ts`, `lib/menores/autorizacion-tutor.ts`; rutas `public/socio`, `public/checkout-embebido`, `v1/clientas`, `socios/import` | CI: `supabase/tests/controles-datos-entradas-reales.test.ts` (importación: bloqueo; con autorización: exige nombre y vínculo válidos, guarda la declaración y su tramo, manda el bloqueo si ambos están activos; por defecto no cambia), `lib/menores/autorizacion-tutor.test.ts` (tramos en la frontera de 14 y 18, checkout rechaza antes de Stripe), `e2e/clientas-alta-minima-menores.spec.ts`, `lib/politica-datos.test.ts` | **Qué exige cada tramo (<14, 14–17) para cada tratamiento: sin validar.** Límites: solo importación y checkout traen fecha de nacimiento; el panel y el portal solo reciben la declaración «18 años o más», así que ahí no se detecta a un menor; el checkout no da de alta a menores con este control; no hay trigger en BD para la autorización. Es declaración, no verificación de identidad ni de representación |
| 7 | Salud: apagado opcional | `lib/politica-datos.ts`, `app/api/socios/[id]/consentimiento-salud/route.ts`, `app/api/public/valoracion/route.ts` | CI: `controles-datos-entradas-reales.test.ts` (403 `SALUD_DESACTIVADA` y nada guardado; estudio por defecto no cambia) | Base jurídica, EIPD, DPD |
| 8 | IA: apagado opcional | `lib/politica-datos.ts`, `lib/billing/billing-guard.ts` (`bloqueoPorFeature`), `app/api/migracion/analizar/route.ts` | CI: `supabase/tests/ia-desactivada-entradas-reales.test.ts`: las 9 entradas de IA (`ai/campana-asistente`, `ai/ficha-clinica-clase`, `ai/ficha-clinica-socio`, `ai/recomendacion`, `ai/instructor-note`, `asistente`, `asistente/packs`, `asistente/acciones/confirmar`, `migracion/analizar`) responden 403 `IA_DESACTIVADA` con el control activo, y no con él apagado. Las del asistente se prueban con interruptor y claves FALSAS (sin llamada a ningún proveedor). `onboarding/configurar` no usa IA | Anthropic **no autorizado** para datos de estudios hasta verificar su DPA. Una entrada de IA futura debe pasar por `bloqueoPorFeature` y añadirse a la lista del test |
| 9 | Derecho de acceso (art. 15) con historial de mandatos SEPA | `lib/socios/exportar-datos-socia.ts` | CI: `lib/socios/exportar-datos-socia.test.ts` (cobertura de tablas, sin IBAN entero ni IP/navegador, aislamiento) | Alcance y formato definitivos |
| 10 | Menú y pantalla «Protección de datos y acuerdo» | `lib/configuracion/secciones.ts`, `proteccion-datos/page.tsx` | CI: `e2e/configuracion-responsive.spec.ts`. Local: `10-menu-escritorio-movil.ts` (1280 y 390 px) | Validación en admin.tentare.app (solo Pilates Boutique): **pendiente, sin acceso** |
| 11 | Entradas de los controles | `app/api/estudio/politica-datos/route.ts` | CI: `controles-datos-entradas-reales.test.ts` (sin sesión 401; activar menores exige confirmar edad declarada; lectura de vuelta) | — |

## B. SEPA: tres cosas distintas

| Parte | Implementación | Prueba (datos ficticios) | Pendiente |
|---|---|---|---|
| **Exportación** (remesa 19.14, mandato y evidencia) | `lib/sepa-19-14.ts`, `lib/billing/remesa-sepa-reglas.ts`, `app/api/cobros/mandatos-sepa/remesa/route.ts`, `…120100_mandatos_sepa_evidencia.sql`, `lib/billing/evidencia-mandato.ts` | CI: `lib/sepa-19-14.test.ts`, `lib/billing/remesa-sepa-reglas.test.ts`, `lib/sepa-mandato-remesa.test.ts`, `lib/billing/remesa-del-recibo.test.ts`, `e2e/mandato-sepa-se-ve-al-entrar.spec.ts` | Que **un banco real acepte** el fichero generado: no probado |
| **Devolución y conciliación** (pain.002 / camt.054, ciclo DESCARGADA → ENVIADA → ACEPTADA, devuelto) | `…20261218140000_remesas_sepa_ciclo_y_banco.sql`, `lib/billing/banco-ficheros.ts`, `lib/billing/remesas-servidor.ts`, `app/api/cobros/remesas/**` | CI: `supabase/tests/remesa-banco-entradas-reales.test.ts` (rutas reales: «enviada» solo por registro manual; aceptada/rechazada solo por fichero del banco; reimportar no duplica; importe distinto o EndToEndId ambiguo no modifican nada; otro estudio no ve ni registra), `lib/billing/banco-ficheros.test.ts`. Local: `08-remesas-y-banco.ts` (además: reintento tras corte y concurrencia de 4 importaciones) | — |
| **Validación pendiente con el banco** | — | **Ninguna.** Los ficheros pain.002/camt.054 son ficticios escritos según ISO 20022; no hay ninguno real | Contrastar con ficheros reales del banco de cada estudio; códigos de motivo y variantes; no se afirma compatibilidad |

Quién es acreedor y quién custodia el mandato en Stripe Connect: [asesoría].

## C. Evidencias del acuerdo que FALTAN (no se publica ni firma nada hasta tenerlas)

Detalle por proveedor en `room58-validacion-acuerdo.md`. Resumen:

| Evidencia | Qué consta en el repo | Qué falta y quién lo aporta |
|---|---|---|
| **Identidad** de Tentare como encargada | `lib/legal-info.ts` (titular, NIF, «Barcelona»); decisión de Marcos: persona física, domicilio en Polinyà, aún **sin reflejar ni validar** en el código | Identidad exacta y domicilio completo (Marcos); firmante de Tentare y cómo consta su aceptación; tratamiento si pasa a sociedad (asesoría) |
| **Subencargados** | Lista en `PROVEEDORES` de `lib/legal-info.ts` | Por proveedor: contrato/DPA firmado, ubicación real, retención, qué dato recibe. Ninguno está verificado en el repo. Anthropic no autorizado |
| **Transferencias internacionales** | Declaradas «UE / EE. UU.» sin garantía | Mecanismo por proveedor (decisión de adecuación o cláusulas), evaluación de transferencia (asesoría + Marcos desde cada cuenta) |
| **Conservación** | Comportamiento actual verificado por test; plazos 30/90 días del ciclo de baja «pendientes del abogado» | Plazos aprobados (la nota propone 6 años, 30 días, 90 días de copias: **propuestas, no validadas**); sin ellos retener_hasta queda sin fijar |
| **Texto del acuerdo** | Ninguno (los tests usan un texto de ensayo sin valor jurídico) | Redacción validada y anexos con datos reales |

## D. Qué NO se puede afirmar hoy

Que el acuerdo esté listo o vigente; que algún proveedor esté verificado; que un plazo sea el correcto; que una edad declarada verifique identidad; que un banco real acepte el fichero SEPA; que el correo real funcione; que el panel de producción lo muestre.

## Huella, archivo con política configurable y datos bancarios (migración 20261218190000)
| Requisito | Implementado | Prueba | Pendiente de validación externa |
|---|---|---|---|
| Hash SHA-256 del documento aceptado + copia descargable | CHECK `dpa_hash_es_sha256_del_texto`; descarga recalcula y compara | `supabase/tests/archivo-politica-y-huella.test.ts`, `lib/dpa/reglas.test.ts` | Forma de aceptación sin contrafirma |
| Archivo jurídico con política de conservación configurable y trazable | `archivo_politica_conservacion` (apagada), `archivo_aplicar_politica`, `archivo_evidencia_auditoria` | `supabase/tests/archivo-evidencia-contractual.test.ts`, `lib/retencion/archivo-evidencia-sin-plazos-activos.test.ts` | Plazos (6 años propuesta) |
| IBAN fuera de logs/Sentry; rotación de clave (informe interno fuera del repo) | `detalleSaneado`, `recifrarIban` | `lib/errores-servidor-aviso.test.ts`, `lib/billing/iban-cifrado.test.ts` | Rotación real, custodia de claves, PCI/SEPA |
| DPD / EIPD | Evaluación interna redactada | — | Decisión jurídica |


## Cifrado y auditoría de datos bancarios (18-dic)

| Requisito | Estado | Evidencia |
|---|---|---|
| IBAN de la cuenta acreedora cifrado (`studios.sepa_iban`) | Implementado en código; backfill real NO ejecutado (requiere autorización) | migración `20261218200000`, `lib/billing/iban-cifrado.ts` |
| Recifrado masivo idempotente/reanudable/verificable | Implementado y probado en local; NO ejecutado contra datos reales | `lib/billing/recifrado-iban*.ts`, `scripts/recifrar-ibans.ts` |
| Auditoría de accesos bancarios sin datos completos | Implementada en rutas de servidor; lecturas directas de `iban_ultimos4` por PostgREST no auditables | `lib/billing/acceso-bancario.ts` |
| Custodia de claves | Procedimiento documentado, sin validar | `room58-custodia-claves-bancarias.md` |
| Confirmación DPA con reintentos | Código listo, inerte hasta `DPA_CONFIRMACION_CORREO=activa` (no activada) | `lib/dpa/confirmacion-reintentos.ts` |
| Backups ≤ 90 días | Procedimiento documentado; retención real NO verificada | `room58-backups-verificacion.md` |

Pendientes externos (sin declarar cumplimiento): validación jurídica del acuerdo y de plazos de conservación; requisitos del banco/entidad para ficheros y custodia; revisión independiente de seguridad; retención real de copias.
