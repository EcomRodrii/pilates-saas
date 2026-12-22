# ROOM 58 — Lista interna para validar el acuerdo de encargo real

Estado a 18-dic-2026 (PR #3136, rama `claude/happy-bohr-l7k8oe`). **El acuerdo real no está aprobado, publicado ni aceptado por nadie.** Todo lo probado usa un texto de ensayo sin valor jurídico.

Fuentes: **[repo]** = consta en el código/documentos de este repositorio · **[Marcos]** = dato o decisión que solo puede dar Marcos · **[asesoría]** = requiere revisión jurídica · **[texto aportado]** = nota jurídica pegada por Marcos el 18-dic-2026, sin autor ni validación identificados y no contrastada con fuentes oficiales por esta sesión (ninguna URL oficial era accesible desde el entorno).

## 1. Identidad y firmante de Tentare
| Qué falta | Qué consta hoy | Quién lo cierra |
|---|---|---|
| Identidad exacta de la encargada | `lib/legal-info.ts`: titular «Marcos Roca Rodríguez», NIF y domicilio «Barcelona» (sin dirección completa), `soporte@` y `privacidad@tentare.app` [repo]. El texto aportado dice que puede ser persona física (art. 4.8 RGPD) y pide domicilio profesional completo [texto aportado] | [Marcos]: confirmar persona física o sociedad y el domicilio completo. [asesoría]: confirmar que es válido |
| Firmante de Tentare | Nada: el producto solo registra la aceptación del estudio, no hay contrafirma de Tentare | [Marcos] + [asesoría]: quién firma y cómo consta la aceptación de Tentare |
| Texto del acuerdo | No existe. La nota propone las cláusulas tipo de la Decisión (UE) 2021/915 con anexos propios [texto aportado] | [asesoría]: validar o redactar; [Marcos]: aportar datos reales de los anexos |
| Cambio a sociedad | Sin previsión | [asesoría]: cómo se traslada la contratación a otra entidad |

## 2. Firmante de cada estudio
Registrado hoy en la aceptación [repo]: nombre y cargo declarados, id de usuario, identidad fiscal del estudio leída de su ficha (se rechaza si falta razón social, NIF o domicilio), correo de la cuenta y si estaba verificado, nivel de autenticación de la sesión (`aal1`/`aal2`), declaración de representación (texto exacto mostrado), huella de IP y navegador, fecha del servidor, huella SHA-256 de la versión.
Hecho en el producto (ensayo técnico): aceptar el acuerdo **exige segundo factor (AAL2)** en `app/api/estudio/dpa/route.ts`; hay confirmación por correo idempotente, apagada por defecto, con proveedor simulado en pruebas, y reintento por la propietaria (`app/api/estudio/dpa/confirmacion/route.ts`). Pendiente [asesoría]: documentación de poderes; redacción de la declaración (propuesta en `lib/dpa/reglas.ts` a partir del texto aportado); texto del correo y si adjunta justificante; sello de tiempo cualificado (no implementado; la hora es del servidor) [Marcos]; activar el envío real (dominio y remitente verificados).

## 3. Proveedor por proveedor
Lista de `lib/legal-info.ts` (`PROVEEDORES`) [repo]. En ningún caso consta en el repo el contrato/DPA firmado, ni la región verificada, ni la retención tras baja: eso lo aporta **[Marcos]** desde las cuentas de cada proveedor y lo valida **[asesoría]**.

| Proveedor | Uso (repo) | Ubicación declarada hoy | Dato adicional en el repo | Falta |
|---|---|---|---|---|
| Supabase | BD, auth, almacenamiento | «UE» | Región del proyecto no consta | Región real, DPA aplicable, retención tras borrado, copias |
| Vercel | Alojamiento | «UE / EE. UU.» | `vercel.json`: funciones en `fra1` | Dónde se procesan logs/edge, DPA, garantía de transferencia |
| Stripe | Pagos, Connect | «UE / EE. UU.» | — | Rol (acreedor, custodia del mandato SEPA), DPA/Connect, retención |
| Resend | Correo transaccional | «UE / EE. UU.» | — | Región de envío, DPA, retención de contenido de correos |
| Spacemail | Correo saliente | «UE / EE. UU.» | — | Entidad, contrato, ubicación real |
| Cloudflare | Copias R2, archivos, Stream, Turnstile | «UE / EE. UU.» | R2 «en la UE» (afirmación de `legal-info`, no verificada) | Jurisdicción R2, DPA, retención de copias (la nota propone 90 días: no validado) |
| Sentry | Errores | «UE / EE. UU.» | — | Región, scrubbing de datos personales, DPA |
| Inngest | Tareas | «UE / EE. UU.» | — | Región, qué datos viajan en los eventos, DPA |
| Anthropic | IA (redacción, notas dictadas, análisis de ficheros) | «EE. UU.» | El estudio puede desactivarla (`iaDesactivada`) | Que el DPA público cubra *esta* cuenta y modalidad, región, retención/no entrenamiento, garantía de transferencia. Hasta verificarlo no debe autorizarse en el acuerdo |
| PostHog, Ahrefs, OpenStreetMap, Google, Meta, Klaviyo, Mailchimp, Kisi, Zoom, Zapier | analítica / opcionales | varias | PostHog `eu` en el cliente | Decidir cuáles son subencargados *de los estudios* y cuáles son tratamientos propios de Tentare (sección 6) |

Además [asesoría]: sistema de autorización general de subencargados con preaviso (la nota propone 30 días: propuesta, no validada) y qué decisión de transferencias se usa (Decisión 2021/914 es distinta de la 2021/915).

## 4. Retención tras la baja
Comportamiento actual (verificado por tests de contrato y en BD real local) [repo]:
- La purga del estudio vencido **no toca** `dpa_aceptaciones`, `dpa_versiones` ni `mandatos_sepa_historial`; la fila de `studios` no se borra y las FK impiden borrarla mientras haya evidencia.
- Plazos 30/90 días del ciclo de baja existente: marcados «pendientes del abogado» en su migración.

Decisiones [asesoría] + [Marcos]; la nota propone (sin validar, no son plazos del RGPD): conservar el acuerdo toda la relación + 6 años, exportación 30 días, copias 90 días, y mandatos SEPA según normativa/proveedor de pagos. Pide además un **archivo jurídico independiente** para poder eliminar el estudio y sus datos operativos conservando solo la evidencia (con bloqueo, art. 32 LOPDGDD). Hoy eso **no existe**: exigiría una tabla de archivo sin FK a `studios`, copiar la evidencia al darse de baja y definir quién accede. No se ha implementado porque depende de los plazos y de quién lo custodia.

## 5. Otras decisiones que la nota plantea y el producto no cubre
- **SEPA y derecho de acceso**: `mandatos_sepa_historial` ya entra en la exportación del art. 15 (`lib/socios/exportar-datos-socia.ts`, con test); pendiente [asesoría]: aclarar quién es acreedor y quién custodia el mandato en Stripe Connect.
- **Menores**: el producto solo bloquea por edad *declarada* de 18; la nota habla del umbral de 14 (art. 7 LOPDGDD) y de verificar la autorización parental cuando haya consentimiento. Decisión de producto y legal: no se ha cambiado.
- **Datos de salud**: base jurídica, evaluación de impacto, DPD: [asesoría]; el control `saludDesactivada` ya existe.
- **Responsable vs encargado**: facturación SaaS, marketing propio y comunidad/descubrimiento serían tratamientos propios de Tentare con su propia información de privacidad [asesoría].
- **Medición del origen de las altas** (Crecimiento F1, PR #3159, 19-dic-2026): el anexo de descripción del tratamiento (Anexo II de las cláusulas tipo 2021/915, si se usan) debe recoger, como tratamiento por cuenta del estudio, el registro de por qué enlace, widget o campaña llegó cada clienta nueva y el informe agregado que ve el estudio. Categoría de datos: una etiqueta de canal (`socios.origen_lead`, `widget_eventos.origen`), nunca un dato de contacto (se descartan correos y teléfonos), sin almacenamiento en el dispositivo de la clienta. Finalidad: que el estudio sepa qué canales le traen clientas. Conservación: con la ficha (se borra al anonimizarla); eventos del widget, 13 meses. Ya se guardaba `origen_lead` desde ago-2026; la fase 1 añade las UTM y el informe [asesoría]: validar la redacción y la base del estudio (interés legítimo).
- **Regularización**: nada de aceptaciones retroactivas ni fechas modificadas; el producto no las permite (aceptación inmutable con fecha del servidor).

## 6. Qué NO se puede decir todavía
Que el acuerdo esté listo, aprobado o vigente; que algún proveedor esté verificado; que un plazo de conservación sea el correcto; que una declaración de edad verifique identidad.
