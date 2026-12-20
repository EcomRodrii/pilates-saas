# Acuerdo de encargo (art. 28 RGPD): borrador de trabajo del abogado

Estado: **borrador NO validado, NO publicado.** El abogado lo entrega como base; él mismo indica que no está listo para publicar hasta
confirmar NIF/identidad, anexo III y flujos. Publicarlo como versión en Tentare (`acuerdos_dpa_versiones`, vía service_role) requiere
la orden expresa de Marcos **y** el visto bueno expreso del abogado. Los datos personales del prestador van como campos entre corchetes:
no se guardan en el repositorio.

## Comprobación contra el código (19-dic-2026)

| Afirmación del borrador | Resultado | Evidencia |
|---|---|---|
| Firma en recepción: firma la propia clienta y la registra una persona del equipo | **Coincide.** La UI dice «firma hecha en recepción, con tu cuenta» y la copia imprimible «Firmada en recepción, con el dispositivo del estudio»; no se presenta como firma hecha en la app de la clienta | `components/socios/ficha-acuerdos.tsx:160`, `lib/firma-acuerdos-impresion.ts:32`, `lib/db/firma-acuerdos-admin.ts:258` |
| Anexo II: «autenticación reforzada para acceso del personal» | **Matizar.** El segundo factor existe pero solo se exige a quien lo ha activado; no es obligatorio para todo el personal | `lib/auth-server.ts:286-300` |
| Aislamiento por estudio con seguridad por filas | Coincide (RLS en las tablas; tests de RLS en CI) | `supabase/migrations/*` |
| IBAN cifrado en reposo y solo últimos 4 dígitos | Coincide en código. **No verificado en producción:** custodia/rotación de la clave y backfill de la cuenta acreedora | `docs/producto/room58-custodia-claves-bancarias.md` |
| Credenciales de integraciones cifradas | Coincide | `lib/integraciones/cifrado-credenciales.ts` |
| Copias cifradas | Coincide en código (cifrado antes de subir a R2). Retención real, conciliación y restauración **sin verificar** | `lib/r2.ts:8`, `lib/backups/cifrado-copias.ts`, `docs/producto/room58-backups-verificacion.md` |
| Exportación de una socia sin IBAN completo ni datos técnicos | Coincide | `lib/socios/exportar-datos-socia.ts` |
| IA con datos de salud apagada | Coincide: apagada salvo `IA_DATOS_SALUD_ACTIVA=si` | `lib/ai/ia-datos-de-salud.ts` |

Correcciones que el abogado debe confirmar en el texto: Anexo II → «segundo factor de autenticación disponible para el personal y exigido a quien
lo activa» (no «autenticación reforzada» sin más). Mejora opcional, no implementada: pedir al equipo una confirmación expresa («el propio cliente
ha firmado») al registrar la firma en recepción.

## Texto

**Acuerdo de encargo de tratamiento de datos personales**
Versión: [NÚMERO] · Fecha: [FECHA DE PUBLICACIÓN]

**Partes.** El estudio identificado en su cuenta por razón social, NIF y domicilio (el Responsable) y [NOMBRE Y APELLIDOS], empresario individual
que opera bajo el nombre comercial Tentare Wellness, NIF [NIF], domicilio [DOMICILIO], correo de privacidad privacidad@tentare.app (el Encargado).

El Encargado ofrece este acuerdo como parte vinculante del servicio. El Responsable lo acepta mediante la acción electrónica expresa habilitada
en Tentare. El acuerdo se perfecciona para ese Responsable cuando queda registrada la aceptación de la versión íntegra identificada en el
justificante. La aceptación no produce efectos retroactivos.

1. **Objeto y duración.** El Encargado tratará por cuenta del Responsable los datos del anexo I para prestar las funciones de Tentare que aquel
   contrate y active. Dura mientras se preste el servicio y durante la devolución, supresión o conservación legal posteriores.
2. **Instrucciones y responsabilidades.** Solo con instrucciones documentadas del Responsable, incluidas las dadas por configuración y uso de la
   cuenta. Informará si considera que una instrucción infringe la normativa. Si una norma le obliga a tratar datos al margen, informará antes al
   Responsable salvo prohibición legal. El Responsable determina fines, bases jurídicas, información a las personas y funciones que activa. El
   Encargado no usará los datos para fines propios.
3. **Confidencialidad y seguridad.** Acceso limitado a personas autorizadas sujetas a confidencialidad. Medidas técnicas y organizativas
   apropiadas al riesgo (anexo II), con revisión de su eficacia. Describir una medida no equivale a certificarla ni acredita pruebas pendientes.
4. **Subencargados.** Autorización general solo para los proveedores marcados como autorizados en el anexo III y para las funciones allí
   indicadas. El Encargado informará de incorporaciones o sustituciones y dará oportunidad efectiva de oposición por motivos de protección de
   datos antes de que el nuevo proveedor trate datos del Responsable (preaviso ordinario de 30 días naturales; si un proveedor avisa con menos
   plazo, se informa sin dilación y no se transfieren datos al nuevo proveedor antes de la autorización y la oportunidad de oposición). Impondrá
   obligaciones equivalentes y responde ante el Responsable del cumplimiento de su subencargado.
5. **Transferencias internacionales.** Solo fuera del EEE cuando flujo, destinatario, datos y mecanismo estén identificados en el anexo III y se
   cumpla el capítulo V RGPD. Una región europea no acredita que logs, soporte o telemetría estén también en el EEE. Las cláusulas tipo deben
   corresponder al flujo y módulo pertinentes.
6. **Asistencia.** Asistirá al Responsable, según la naturaleza del tratamiento y la información disponible, en derechos, violaciones, seguridad,
   evaluaciones de impacto y consultas previas. La exportación disponible excluye el IBAN completo y datos técnicos; no es necesariamente la
   respuesta completa a toda solicitud de acceso.
7. **Violaciones de seguridad.** Notificará al Responsable sin dilación indebida las violaciones de las que tenga conocimiento, con información
   progresiva (naturaleza, interesados y datos afectados, consecuencias, medidas). Objetivo operativo: aviso inicial en 24 horas, sin garantizar
   que todos los proveedores comuniquen el incidente en ese plazo. Las 72 horas del art. 33.1 son del Responsable ante la autoridad, no del Encargado.
8. **Auditorías.** Pondrá a disposición la información necesaria para demostrar cumplimiento y permitirá auditorías razonables del Responsable o
   de un auditor autorizado. La coordinación no impedirá auditorías necesarias ante un incidente o indicios fundados de incumplimiento.
9. **Baja, devolución y supresión.** Al terminar, el Responsable elige devolución o supresión, salvo conservación legal. Ventana de exportación
   de 30 días naturales desde la baja efectiva, solo cuando la funcionalidad y el procedimiento estén implementados y comprobados. Después,
   supresión de sistemas activos sin dilación indebida. Las copias pueden conservar datos hasta caducar según los ciclos reales del anexo II,
   restringidas a recuperación y seguridad. Tras restaurar una copia se reaplican las supresiones posteriores antes de volver a uso ordinario.
10. **Datos de salud y menores.** El Responsable solo activará esas funciones si determina la base jurídica, cumple sus deberes de información y,
    para salud, cuenta con una excepción del art. 9 RGPD. Usar una función no sustituye la evaluación de impacto cuando sea exigible. La
    autorización de tutor registrada es una declaración: no verifica identidad, edad ni representación.
11. **Cambios y aceptación.** El justificante identifica versión aceptada, estudio, firmante declarado, fecha y hora del servidor y método de
    autenticación. Todo cambio material se publica como nueva versión y requiere nueva aceptación antes de aplicarse.
12. **Identidad y ley aplicable.** El Encargado contrata como persona física autónoma bajo el nombre comercial Tentare Wellness. Si una sociedad
    pasa a prestar el servicio, no es parte automáticamente: debe identificarse y formalizarse antes de trasladarle los datos. Se aplican el
    RGPD, la LO 3/2018 y la legislación española, sin limitar derechos ni responsabilidades indisponibles.

**Anexo I — tratamiento.** Finalidad: reservas, asistencia, bonos, pagos, recibos, suscripciones, comunicaciones y funciones accesorias habilitadas.
Interesados: clientas y clientes del estudio, potenciales clientes que introduzca el Responsable, usuarios del estudio y, si se habilita, menores.
Datos: identificación y contacto; reservas y asistencia; cobros, recibos y suscripciones; mandato SEPA cuando corresponda; comunicaciones; datos de
salud solo si el estudio activa la función. No se declara almacenar números completos de tarjeta ni CVV. Operaciones: recogida, registro,
organización, consulta, conservación, comunicación a subencargados autorizados, exportación y supresión.

**Anexo II — medidas y conservación** (redacción a confirmar tras la comprobación de arriba). Aislamiento por estudio con seguridad por filas;
segundo factor de autenticación disponible para el personal y exigido a quien lo activa; IBAN cifrado en reposo y mostrado solo con los últimos
cuatro dígitos; credenciales de integraciones cifradas; registro de operaciones bancarias sin IBAN completo; copias cifradas; exportación de
datos de una socia con limitaciones. Pendientes de comprobar antes de describirlos como controles verificados: custodia y rotación de la clave del
IBAN; backfill de la cuenta acreedora; retención real, PITR y restauración de Supabase (las copias de BD no incluyen Storage); conciliación,
borrado y restauración de R2. No se declara PCI DSS ni aceptación de ficheros SEPA por bancos reales. No fijar un máximo de días de copias hasta
reconciliar. Plazo de conservación de datos de salud: lo determina cada estudio por finalidad y base.

**Anexo III — proveedores** (solo flujos activos y contratos aplicables a la cuenta; completar entidad, plan, DPA aceptado, categorías, ubicación,
subencargados ulteriores, retención y transferencia).
- Supabase (BD, autenticación, almacenamiento): confirmar región efectiva y cobertura de la cuenta.
- Vercel (alojamiento): confirmar cobertura y flujos de logs/edge.
- Stripe (pagos y Connect): separar los tratamientos como encargado de aquellos en que es responsable propio; definir acreedor y custodia del mandato SEPA.
- Cloudflare R2 (copias de todos los estudios): confirmar DPA de la cuenta, alcance y transferencias.
- Resend (correo transaccional): confirmar cuenta, contenido y retención.
- Sentry (errores): el saneado filtra identificadores y campos conocidos, no texto clínico libre; no prometer exclusión absoluta.
- Inngest: **no autorizado** para datos personales hasta cerrar DPA, retención y transferencia; cifrado E2E preparado y no desplegado.
- Anthropic: **no autorizado** hasta verificar DPA, retención, uso de datos y transferencia; funciones de IA con datos de salud apagadas.
- Otros (PostHog, Ahrefs, OpenStreetMap, Google, Meta, conectores opcionales): clasificar uno a uno; no son subencargados por aparecer en el código.

## DPAs públicos localizados (leídos el 20-dic-2026; solo lo que dice cada página)

Esto prueba que el texto existe y qué dice de sí mismo; **no** prueba que cubra la cuenta de Tentare (plan, aceptación, entidad contratante). Anotar
por cuenta: fecha, usuario, evidencia de aceptación y copia del texto.

| Proveedor | Página pública | Lo que la página dice | Por comprobar |
|---|---|---|---|
| Supabase | supabase.com/legal/customer-resources/data-processing-addendum | Forma parte de los Términos de servicio; efectivo con el acuerdo; remite a una lista de subencargados y a cláusulas tipo (SCCs) «incorporadas al firmar las partes» | Si las SCCs requieren firma o solicitud en la cuenta |
| Vercel | vercel.com/legal/dpa | Actualizado 17-mar-2026, vigente 31-mar-2026; incorporado por referencia; SCCs | Plan y entidad contratante |
| Stripe | stripe.com/legal/dpa | Actualizado 28-sep-2026; incorporado por referencia; Data Privacy Framework | Separar rol de encargado y de responsable propio |
| Cloudflare (R2) | www.cloudflare.com/cloudflare-customer-dpa/ | Efectivo al firmarse o aceptarse; se puede firmar desde el panel; versión anterior 2025-06-20 | Que la cuenta de R2 lo tenga aceptado en el panel |
| Resend | resend.com/legal/dpa | SCCs incorporadas; Data Privacy Framework | Aceptación en la cuenta |
| Sentry | sentry.io/legal/dpa/ | SCCs; Data Privacy Framework | Plan y aceptación en la cuenta |
| Inngest | no localizado (`/legal/dpa` devuelve 404) | — | Sigue fuera de la autorización para datos personales |

## Pendiente (no depende del código)

1. Visto bueno expreso del abogado al texto final y al anexo III.
2. Verificar NIF e identidad contractual del prestador (una factura mostraba una cifra distinta).
3. Cerrar anexo III con los DPAs de proveedores aceptados; hoy solo Stripe consta.
4. Orden expresa de Marcos para publicar la versión (service_role). El despliegue no la publica.
