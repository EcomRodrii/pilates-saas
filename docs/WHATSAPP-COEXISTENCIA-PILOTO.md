# WhatsApp en coexistencia: configuración y piloto

El estudio conserva su número y la app WhatsApp Business en el móvil. Solo avisos: reservas y pagos por WhatsApp van aparte y siguen apagados.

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
6. La propietaria conecta y escanea con su móvil.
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
