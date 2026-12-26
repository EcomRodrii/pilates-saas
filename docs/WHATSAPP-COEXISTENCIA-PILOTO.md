# WhatsApp en coexistencia: configuración y piloto

El estudio conserva su número y la app WhatsApp Business en el móvil. Solo avisos: reservas y pagos por WhatsApp van aparte y siguen apagados.

## Conectar tu WhatsApp: lo que hace la propietaria

No pega tokens ni identificadores, y no crea apps.

**Antes (una vez)**
- [ ] WhatsApp **Business** en el móvil, versión 2.24.17 o superior, con el número del estudio. No hace falta otro número.
- [ ] Acceso a la cuenta de Facebook que administra (o va a crear) la empresa del estudio en Meta.
- [ ] Saber que al conectar se desvinculan WhatsApp Web y los demás dispositivos, y se desactivan listas de difusión, mensajes temporales y de ver una vez.
- [ ] Copia de seguridad de los chats del móvil (precaución nuestra, no la pide Meta).

**Conectar**
1. Configuración → Integraciones → WhatsApp → **Conectar**.
2. Leer el aviso y pulsar **Conectar WhatsApp**.
3. En la ventana de Meta: entrar con Facebook, elegir la empresa, indicar que ya usa la app WhatsApp Business y vincularla desde el móvil. Aceptar los permisos. No compartir el historial de chats. (Pantallas exactas sin comprobar con una cuenta real.)
4. Volver al panel: debe salir su número y no decir «Sin terminar».
5. Añadir método de pago en la cuenta de WhatsApp de Meta, si lo pide.

**Permisos que se conceden** a la app de Tentare, ya aprobados por Meta: `whatsapp_business_management`, `whatsapp_business_messaging` y `public_profile`.

## Qué dice el panel

| Estado | Significa | Qué hacer |
|---|---|---|
| Conectado | El último envío o prueba salió bien y no hay nada pendiente | Nada |
| Sin probar | Guardada, sin ningún envío | «Probar conexión» |
| Sin terminar | Falta la sincronización o la activación del número | Antes de 24 h, «Probar conexión»; pasado el plazo, desconectar desde el móvil y repetir |
| Sin permiso | Meta retiró el acceso | «Volver a conectar» |
| Desconectado | Se desconectó desde el móvil o en Meta | «Volver a conectar» |
| Con problemas | El último intento falló | Leer el motivo y «Probar conexión» |

Con varias sedes en la misma cuenta de WhatsApp, el aviso de desconexión de Meta no dice el número: se pregunta a Meta por cada uno y solo se respeta el que responda conectado y en el móvil. Sin comprobar contra Meta real.

## Versión del alta de Meta
Meta retiró las versiones 2 y 3 el 15-10-2026 y sirve esas peticiones como versión 4; la 5 existe desde el 20-10-2026. Nuestra petición es la del ejemplo de coexistencia de Meta. Hay que comprobar en el alta real que la configuración «Alta WhatsApp estudios» abre la coexistencia. El código usa la API `v21.0` y los ejemplos actuales, `v27.0`: revisar antes de abrir a más estudios.

## Antes del piloto: estudio y número de prueba

Se prepara **sin conectar ni activar nada**. Ningún estudio real ni datos reales.

- [ ] Estudio: el de prueba del fundador, con datos sintéticos.
- [ ] Número: uno nuevo (SIM propia) dado de alta en WhatsApp Business en un móvil del equipo, usado unos días antes (precaución nuestra: no consta el requisito de Meta). El número de pruebas que da Meta no sirve: no está en ningún móvil.
- [ ] Comprobar que ninguna alumna de ese estudio tiene un teléfono que no sea del equipo: los recordatorios salen a esos teléfonos.
- [ ] Una sola alumna con el teléfono de alguien del equipo, y una clase para probar.

## Interruptores (nombres; todos apagados de serie)

| Variable | Qué hace |
|---|---|
| `NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS` | Quién ve y puede usar «Conectar». Para el piloto: `estudios:<id>` |
| `NEXT_PUBLIC_META_COEXISTENCIA` | `1` abre el alta que conserva el móvil |
| `WHATSAPP_COEX_SYNC` | Permite pedir contactos e historial a Meta: `estudios:<id>` |
| `WHATSAPP_RESERVAS_ACTIVO`, `WHATSAPP_PAGOS_ACTIVO`, `WHATSAPP_PLAZA_FIJA_ACTIVO` | No tocar |

Las tres primeras van juntas: con coexistencia y sin `WHATSAPP_COEX_SYNC`, la conexión queda «sin terminar» y caduca a las 24 h. Las `NEXT_PUBLIC_` exigen redesplegar.

Además deben estar: `META_APP_ID`, `NEXT_PUBLIC_META_APP_ID`, `NEXT_PUBLIC_META_CONFIG_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` y la clave de cifrado de integraciones.

## En Meta
- [ ] Webhooks suscritos: `messages`, `message_template_status_update`, `account_update` (ya) y **`history`, `smb_app_state_sync`, `smb_message_echoes`** (faltan).
- [ ] Dominios del SDK: `www.tentare.app` y `admin.tentare.app` (ya).
- [ ] Sin permisos nuevos.

## Qué exige Meta y qué no está claro
- App WhatsApp Business 2.24.17 o superior. No se llama a `/register`.
- Contactos e historial se piden en las 24 h siguientes, una sola vez cada uno; si no, hay que dar de baja y repetir el alta.
- El historial lo autoriza o no el estudio en su móvil. Para los contactos la documentación no describe un permiso aparte.
- **No indicado:** países admitidos (comprobar España al hacer el alta), si se puede omitir la sincronización y si hay número de prueba.

## Privacidad (decisiones antes de encender la sincronización)
- [ ] Los contactos del móvil, también los personales si es de uso mixto, pasan por el servidor de Tentare. No se leen, guardan, registran ni reenvían.
- [ ] Encargo de tratamiento y política de privacidad: mencionar esa sincronización (Meta ya figura como proveedor).
- [ ] La propietaria lee el aviso previo del panel y no comparte sus chats cuando el móvil pregunte.
- [ ] Las alumnas que reciben avisos han aceptado WhatsApp.
- Límite técnico sin comprobar: un bloque grande de historial puede superar el tamaño máximo de petición del alojamiento; si Meta reintenta, revisarlo.

## Coste por estudio
- La app del móvil sigue gratis. Los mensajes enviados por la API los cobra Meta según su tarifa vigente: consultar la de España antes de prometer un precio.
- Volumen aproximado al mes: reservas confirmadas de alumnas con teléfono y WhatsApp aceptado, más avisos de sustitución.
- El estudio necesita método de pago en su cuenta de WhatsApp (deducido del modelo de Meta; confirmarlo en la cuenta del piloto).
- Tentare: sin proveedores ni infraestructura nuevos.

## Plantillas
| Plantilla | Categoría pedida | Uso |
|---|---|---|
| `recordatorio_clase` | UTILITY | Recordatorios |
| `sustitucion_urgente` | MARKETING | Aviso al instructor |
| `hueco_disponible` | MARKETING | Apagada |

Se crean en la cuenta del estudio al conectar. Sin aprobación, o si Meta cambia la categoría, no se envían.

## Orden del piloto (cada paso con autorización)
1. Desplegar esta versión con todo apagado. Comprobar que las conexiones actuales siguen igual.
2. Elegir un estudio sin WhatsApp conectado (no el que tiene conexión a mano).
3. Suscribir los tres webhooks.
4. Poner las tres variables solo para ese estudio y redesplegar.
5. Comprobar que ningún otro estudio ve el botón.
6. La propietaria conecta como arriba.
7. El cajón de WhatsApp no debe decir «sin terminar».
8. Plantillas aprobadas y un recordatorio de prueba a un número con consentimiento.
9. Contestar desde el móvil y comprobar que llega y que el bot no habla encima.

**Parar** si: el alta da error de país, la sincronización no se acepta, una plantilla se rechaza o cambia cualquier otra conexión.

## Vuelta atrás conservando el móvil
1. Quitar el estudio de `NEXT_PUBLIC_WHATSAPP_ALTA_ESTUDIOS` y `WHATSAPP_COEX_SYNC` y redesplegar (cierra altas nuevas; no corta envíos).
2. Para cortar: la propietaria, en su móvil, Ajustes > Cuenta > Plataforma de empresa > Desconectar. Tentare la marca desconectada y deja de enviar; correo y app siguen.
3. «Desconectar WhatsApp» en el panel corta solo en Tentare; no da de baja en Meta.
4. No usar la API de baja del número: Meta no la admite en coexistencia.

## Pruebas
Hechas con Meta simulada (`lib/whatsapp-chat/coexistencia.test.ts`): desconexión y repetición, avisos viejos, conexiones ajenas intactas, descarte de contactos e historial, sincronización apagada, una sola vez y plazo, estado y token caducado. Falta todo lo que requiere un número real: alta, QR, ecos, sincronización y desconexión desde el móvil.

## Seguimiento de envíos en conexiones anteriores (I118)

El webhook reconoce el estudio por la columna `integraciones.phone_number_id`. Una conexión guardada antes de que se rellenara no la tiene, así que los avisos de entrega de Meta se descartan. «Probar conexión» (o volver a guardar) la rellena. No hay relleno masivo: haría falta SQL en producción. Además, Meta solo envía esos avisos si la cuenta está suscrita a la app; las conexiones pegadas a mano sin el chat de reservas pueden no estarlo y eso no cambia.

## Horario de silencio de los recordatorios (I106)

- Solo altas hechas con Meta y solo el WhatsApp de un recordatorio **atrasado** (la reserva llegó tarde o no se pudo mandar a su hora). El que sale a su hora, el correo, el aviso al móvil y los demás mensajes de WhatsApp no cambian.
- Por defecto de 22:00 a 08:00 (hora de Madrid). Cada estudio cambia las horas o lo quita en el cajón de WhatsApp. Con la misma hora de inicio y fin no hay silencio.
- **Excepción por urgencia:** el atrasado solo espera si una hora después de acabar el silencio sigue en plazo, y el plazo se cierra antes de la clase según el aviso corto (con 1 hora, 1 h 15). Con los ajustes de serie (fin a las 08:00), las clases hasta las 10:15 se avisan en el momento, aunque sea de noche.

## Riesgos a revisar antes del piloto (sin corregir)

1. **Dos criterios de «alta hecha con Meta».** «Probar conexión» mira `wabaId` o `conectadoEn`; el horario de silencio y su control, solo `conectadoEn`. Una conexión con `wabaId` y sin fecha manda los atrasados de noche y no enseña el ajuste. La fecha se guarda desde #3389; no se ha comprobado en producción si hay conexiones de Meta anteriores sin ella. Antes del piloto: comprobarlo (lectura autorizada) o reconectarlas. Caso: `recordatorio-clase.test.ts`.
2. **Número apuntado en otra conexión.** Si «Probar conexión» no puede rellenar `phone_number_id` porque otra fila ya lo tiene, responde que funciona y no avisa; los avisos de entrega de ese número van a la otra fila. Por el código (sin caso), guardar ajustes en esa conexión sí se rechaza con «ya está conectado a otro estudio». Caso: `probar-ruta.test.ts`.

Los dos casos fijan el comportamiento actual: quien lo corrija debe cambiarlos.

