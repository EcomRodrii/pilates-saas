// WhatsApp Business — Meta Cloud API. Cada estudio pega su PROPIO token de
// acceso y su ID de número de teléfono (su propia app de Meta for Developers,
// su propio número de WhatsApp Business) en Configuración → Integraciones —
// no hay cuenta compartida de plataforma. Mismo mecanismo que Kisi/Resend:
// tabla `integraciones` por estudio (ver dbUpsertIntegracion).
//
// Es el ÚNICO canal de WhatsApp del repo desde 2026-09-09. Antes convivía con
// lib/twilio.ts, una credencial única de plataforma que servía a otros siete
// emisores; se retiró entera porque en producción no existía ninguna variable
// TWILIO_*, así que ninguno de ellos mandaba un solo mensaje (ver
// WHATSAPP_AUDIT.md §0). Si algún día vuelve a hacer falta un canal de
// plataforma, es una decisión nueva — no un hueco pendiente.

import { MENSAJE_SIN_PERMISO } from './whatsapp-coexistencia.ts';
import { fetchExterno } from './fetch-externo.ts';
import { telefonoE164 } from './decision/mensajes-socia.ts';
import { clasificarFalloWhatsApp, type ClaseFallo } from './marketing/clasificar-fallo.ts';

const API_VERSION = process.env.WHATSAPP_API_VERSION ?? 'v21.0';

export interface WhatsAppCredenciales {
  token: string;
  phoneId: string;
}

/**
 * El destinatario tal y como lo quiere Meta: dígitos con prefijo de país y sin
 * '+'.
 *
 * Antes esto era un «quitar todo lo que no sea dígito» aquí mismo, y ese atajo se
 * come justo el caso normal de este producto: los teléfonos se guardan como los
 * teclea la propietaria («612 34 56 78»), y quitar lo que no es dígito deja
 * `612345678` — nueve dígitos sin país, que para Meta no es nadie. `telefonoE164`
 * (la misma que ya usaba el canal de Twilio antes de retirarse, y la que
 * construye los enlaces wa.me del panel) sí añade el +34 a un móvil español.
 * Sin esto, migrar los emisores a Meta habría cambiado «no manda nada» por
 * «manda a un número que no existe», que es peor porque parece que funciona.
 */
function destinoWhatsApp(to: string | null | undefined): string | null {
  const e164 = telefonoE164(to);
  return e164 ? e164.slice(1) : null;
}

/** Identificador de usuario de Meta por negocio (BSUID): `bsuid:<id>`. Sin teléfono, a esta persona solo se le contesta con él. */
const BSUID = /^bsuid:([A-Za-z0-9._:-]{4,120})$/;

/**
 * Quién recibe, en la forma que pide la Cloud API: `to` con el teléfono, o `recipient` con el BSUID cuando no hay teléfono.
 * ⚠️ El campo `recipient` para BSUID está sin probar contra Meta (ver docs/WHATSAPP-RESERVAS.md): con una cuenta aún sin
 * BSUIDs devuelve error y el envío sale como fallo, no como duplicado.
 */
function receptor(to: string | null | undefined): { to: string } | { recipient: string } | null {
  const b = typeof to === 'string' ? BSUID.exec(to.trim()) : null;
  if (b) return { recipient: b[1] };
  const d = destinoWhatsApp(to);
  return d ? { to: d } : null;
}

/** Token caducado o revocado (190) o permiso retirado (3, 10, 2xx, 131005): solo se arregla volviendo a conectar. */
const esSinPermiso = (codigo: number | undefined) =>
  codigo === 190 || codigo === 3 || codigo === 10 || codigo === 131005 || (codigo !== undefined && codigo >= 200 && codigo < 300);
/** Sin permiso se dice qué hacer en vez del texto de Meta. */
const errorDeMeta = (codigo: number | undefined, texto: string) => esSinPermiso(codigo) ? MENSAJE_SIN_PERMISO : texto;

/** Envía un mensaje de texto simple por WhatsApp. `to` en cualquier formato: se normaliza. */
export async function enviarWhatsAppTexto(
  creds: WhatsAppCredenciales,
  to: string | null | undefined,
  texto: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string; clase?: ClaseFallo }> {
  const destino = receptor(to);
  if (!destino) return { ok: false, error: 'Número de destino inválido', clase: 'DEFINITIVO' };
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${creds.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...destino, type: 'text', text: { body: texto } }),
    });
    const data = (await res.json().catch(() => null)) as { messages?: { id: string }[]; error?: { message?: string; code?: number } } | null;
    if (!res.ok) {
      return {
        ok: false,
        error: errorDeMeta(data?.error?.code, data?.error?.message ?? `WhatsApp API ${res.status}`),
        clase: clasificarFalloWhatsApp({ status: res.status, codigoMeta: data?.error?.code }),
      };
    }
    return { ok: true, id: data?.messages?.[0]?.id ?? '' };
  } catch (e) {
    // Sin respuesta (timeout, corte): la petición pudo llegar a Meta. La clase lo distingue de «no se pudo ni conectar».
    return { ok: false, error: (e as Error).message, clase: clasificarFalloWhatsApp({ excepcion: e }) };
  }
}

/** Un botón de respuesta rápida: Meta admite hasta 3, con título de 20 caracteres como máximo. */
export interface BotonWhatsApp { id: string; titulo: string }
/** Una fila de lista: hasta 10 filas, título de 24 y descripción de 72 caracteres como máximo. */
export interface FilaListaWhatsApp { id: string; titulo: string; descripcion?: string }

async function enviarInteractivo(
  creds: WhatsAppCredenciales,
  to: string | null | undefined,
  interactive: Record<string, unknown>,
): Promise<{ ok: true; id: string } | { ok: false; error: string; clase?: ClaseFallo }> {
  const destino = receptor(to);
  if (!destino) return { ok: false, error: 'Número de destino inválido', clase: 'DEFINITIVO' };
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${creds.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...destino, type: 'interactive', interactive }),
    });
    const data = (await res.json().catch(() => null)) as { messages?: { id: string }[]; error?: { message?: string; code?: number } } | null;
    if (!res.ok) {
      return {
        ok: false, error: errorDeMeta(data?.error?.code, data?.error?.message ?? `WhatsApp API ${res.status}`),
        clase: clasificarFalloWhatsApp({ status: res.status, codigoMeta: data?.error?.code }),
      };
    }
    return { ok: true, id: data?.messages?.[0]?.id ?? '' };
  } catch (e) {
    return { ok: false, error: (e as Error).message, clase: clasificarFalloWhatsApp({ excepcion: e }) };
  }
}

/**
 * Mensaje con hasta 3 botones de respuesta. Solo dentro de la ventana de 24 h
 * desde el último mensaje de la clienta (como el texto libre): sirve para
 * CONTESTAR, nunca para iniciar una conversación.
 */
export function enviarWhatsAppBotones(
  creds: WhatsAppCredenciales, to: string | null | undefined, texto: string, botones: BotonWhatsApp[],
) {
  return enviarInteractivo(creds, to, {
    type: 'button',
    body: { text: texto.slice(0, 1024) },
    action: { buttons: botones.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.titulo.slice(0, 20) } })) },
  });
}

/** Mensaje con una lista desplegable de hasta 10 opciones (misma ventana de 24 h que los botones). */
export function enviarWhatsAppLista(
  creds: WhatsAppCredenciales, to: string | null | undefined, texto: string, textoBoton: string, filas: FilaListaWhatsApp[],
  tituloSeccion = 'Clases',
) {
  return enviarInteractivo(creds, to, {
    type: 'list',
    body: { text: texto.slice(0, 1024) },
    action: {
      button: textoBoton.slice(0, 20),
      sections: [{
        title: tituloSeccion.slice(0, 24),
        rows: filas.slice(0, 10).map((f) => ({
          id: f.id, title: f.titulo.slice(0, 24), ...(f.descripcion ? { description: f.descripcion.slice(0, 72) } : {}),
        })),
      }],
    },
  });
}

/** Mensaje con UN botón que abre un enlace (`cta_url`): el del checkout o el de la vinculación. Misma ventana de 24 h. */
export function enviarWhatsAppEnlace(
  creds: WhatsAppCredenciales, to: string | null | undefined, texto: string, textoBoton: string, url: string,
) {
  return enviarInteractivo(creds, to, {
    type: 'cta_url',
    body: { text: texto.slice(0, 1024) },
    action: { name: 'cta_url', parameters: { display_text: textoBoton.slice(0, 20), url } },
  });
}

// Plantilla HSM usada para el recordatorio de clase — un mensaje iniciado por
// el negocio (lo dispara un cron, no una respuesta a la clienta), así que
// Meta lo rechaza como `type: 'text'` fuera de la ventana de 24h desde el
// último mensaje entrante de la socia (error 131047). Cada estudio tiene que
// registrar esta plantilla EXACTA en su propia cuenta de Meta y esperar su
// aprobación — ver instrucciones en components/configuracion/tab-integraciones.tsx.
export const PLANTILLA_RECORDATORIO = { nombre: 'recordatorio_clase', idioma: 'es' } as const;

// Aviso de hueco libre («Rellenar hueco», en la agenda de la home).
// Plantilla PROPIA y no la de recordatorio por dos motivos que no se pueden
// juntar en una: el cuerpo es distinto (invita a reservar, no recuerda una
// reserva que ya existe) y sobre todo la CATEGORÍA de Meta es distinta —
// esto es MARKETING, no UTILITY, porque su fin es que la socia compre una
// plaza. Mandarlo bajo una plantilla de utilidad es justo lo que Meta
// recategoriza o tumba.
//
// Por eso también tiene su propio interruptor en Configuración →
// Integraciones (`plantillaHuecoAprobada`) en vez de reutilizar el del
// recordatorio: un estudio puede tener aprobada una y no la otra, y dar por
// aprobada la que no lo está devuelve error 132001 («template does not
// exist») en TODOS los envíos, no en algunos.
//
// El cuerpo termina en texto fijo a propósito (`¡Te esperamos!`): así ninguna
// variable queda pegada al final, que es donde Meta es más quisquillosa al
// revisar una plantilla.
export const PLANTILLA_HUECO = { nombre: 'hueco_disponible', idioma: 'es' } as const;

// Aviso a la instructora candidata para que cubra una clase (subida de canal
// del motor de escalado de sustituciones, `recordatorioPorMensaje`).
//
// De los siete emisores que salían por Twilio, este es el ÚNICO que se lleva
// plantilla propia, y por una razón concreta: es el único cuyo cuerpo tiene
// forma FIJA. Los demás (campañas, automatizaciones, el contacto del Decision
// OS, /api/mensajes/send) mandan texto que escribe la propietaria o redacta la
// IA, distinto en cada envío — y una plantilla es contenido APROBADO DE
// ANTEMANO, así que no hay nada que aprobar. Meterlo entero en un `{{1}}`
// tampoco vale: la norma de categorización de Meta trata como marketing las
// plantillas «en las que el contenido no está claro (por ejemplo, si el
// contenido solo es "{{1}}")», o sea que una plantilla-contenedor es
// exactamente lo que esa regla nombra para no aprobarla como lo que no es.
// Y el cuerpo tiene un tope de 1.024 caracteres, que una campaña se salta.
// Así que esos van como texto y solo llegan dentro de la ventana de 24 h.
//
// Y es también el que más falta le hace: es la escalada de un email que la
// instructora NO ha contestado, así que dar por hecho que ella escribió al
// estudio en las últimas 24 h es dar por hecho justo lo contrario de lo que
// está pasando.
//
// ⚠️ Categoría MARKETING, aunque no venda nada. Contra la intuición, y es la
// propia norma de Meta la que lo decide: para ser UTILITY hay que cumplir DOS
// cosas a la vez, y esta solo cumple una. No es promocional (✓), pero tiene que
// ser ADEMÁS «específica para el usuario o solicitada por él —relacionada
// claramente con su pedido, cuenta, servicios o transacciones— O esencial o
// crítica para su seguridad», y una petición de cubrir un turno no es ninguna
// de las dos: la instructora no es una clienta con un pedido, y no ha pedido
// nada. Los cinco casos de uso que Meta lista como utilidad (suscripciones,
// pedidos, alertas de cuenta, encuestas sobre una compra, continuar una
// conversación) son todos de cliente-transacción.
// Fuente: developers.facebook.com/documentation/business-messaging/whatsapp/
// templates/template-categorization (consultada el 2026-09-10).
//
// Etiquetarla UTILITY no la habría hecho más barata: Meta recategoriza sola. Lo
// que sí habría hecho es mandar a la propietaria a elegir en WhatsApp Manager
// una categoría que le van a cambiar, y a preguntarse por qué.
//
// Las otras dos SÍ están donde deben: `recordatorio_clase` es UTILITY (habla de
// la reserva que la socia ya tiene) y `hueco_disponible` es MARKETING (la invita
// a comprar una plaza).
//
// Termina en texto fijo por lo mismo que PLANTILLA_HUECO: Meta no aprueba un
// cuerpo que acabe en variable.
export const PLANTILLA_SUSTITUCION = { nombre: 'sustitucion_urgente', idioma: 'es' } as const;

/**
 * Un valor listo para viajar como `{{n}}` de una plantilla.
 *
 * La API rechaza un parámetro que lleve saltos de línea, tabuladores o más de 4
 * espacios seguidos («Param text cannot have new-line/tab characters or more
 * than 4 consecutive spaces», error 100) — y rechaza el ENVÍO ENTERO, no ese
 * trozo. ⚠️ Honestidad sobre la fuente: ese mensaje de error está ampliamente
 * documentado por quien se lo ha comido, pero NO aparece en la documentación
 * publicada de Meta a fecha 2026-09-10 (se buscó en `templates/components`, en
 * las páginas de envío y en las de categorización). Se sanea igual: colapsar
 * los espacios en blanco a uno no toca ningún valor bien formado, así que
 * protege sin coste aunque la regla cambiara.
 *
 * Y protege algo real: los valores no son constantes nuestras, son el nombre de
 * la socia, el de la clase, el de la sala… texto tecleado por la propietaria o
 * llegado por el importador de CSV. Basta un nombre con un salto de línea
 * dentro para que a esa persona no le llegue nada.
 */
function parametroPlantilla(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim();
}

/** Envía un mensaje por plantilla HSM pre-aprobada por Meta (fuera de la ventana de 24h). */
export async function enviarWhatsAppPlantilla(
  creds: WhatsAppCredenciales,
  to: string | null | undefined,
  plantilla: { nombre: string; idioma: string; verificar?: { wabaId: string; categoria: string } },
  parametros: string[],
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const destino = destinoWhatsApp(to);
  if (!destino) return { ok: false, error: 'Número de destino inválido' };
  if (plantilla.verificar) {
    const estado = await comprobarPlantilla(creds.token, plantilla.verificar, plantilla);
    if (estado === 'no') return { ok: false, error: 'Meta no tiene esa plantilla aprobada en su categoría: no se envía.' };
    if (estado === 'desconocido') return { ok: false, error: 'Meta no responde: no se ha podido comprobar la plantilla.' };
    if (estado === 'sin-permiso') return { ok: false, error: MENSAJE_SIN_PERMISO };
  }
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${creds.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${creds.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destino,
        type: 'template',
        template: {
          name: plantilla.nombre,
          language: { code: plantilla.idioma },
          components: [{ type: 'body', parameters: parametros.map(texto => ({ type: 'text', text: parametroPlantilla(texto) })) }],
        },
      }),
    });
    const data = (await res.json().catch(() => null)) as { messages?: { id: string }[]; error?: { message?: string; code?: number } } | null;
    if (!res.ok) return { ok: false, error: errorDeMeta(data?.error?.code, data?.error?.message ?? `WhatsApp API ${res.status}`) };
    return { ok: true, id: data?.messages?.[0]?.id ?? '' };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** El número del estudio en dígitos, para volver a su chat con `wa.me`. `null` si Meta no lo da. */
export async function numeroWhatsApp(creds: WhatsAppCredenciales): Promise<string | null> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${creds.phoneId}?fields=display_phone_number`, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    const data = (await res.json().catch(() => null)) as { display_phone_number?: string } | null;
    return (res.ok && data?.display_phone_number?.replace(/\D/g, '')) || null;
  } catch {
    return null;
  }
}

/** Comprobación de conexión: valida credenciales consultando el número. */
export async function probarWhatsApp(creds: WhatsAppCredenciales): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${creds.phoneId}?fields=verified_name,display_phone_number`, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
      return { ok: false, error: errorDeMeta(data?.error?.code, data?.error?.message ?? `WhatsApp API ${res.status}`) };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Embedded Signup v4 — el onboarding automático que sustituye a pegar el
// token a mano. La propietaria autoriza en el popup de Meta, el navegador
// recibe un `code` de un solo uso (30s de validez) y ESTE módulo lo cambia
// por un token de sistema de larga duración, server-side, con el App Secret
// (nunca en el cliente). Ver META_SETUP.md para la configuración de la app
// de Meta que esto necesita (META_APP_ID/META_APP_SECRET/META_CONFIG_ID).
//
// Nota deliberada: nada de lo de aquí sustituye `enviarWhatsAppTexto/
// Plantilla/probarWhatsApp` de arriba — solo son un productor más del mismo
// `WhatsAppCredenciales{token, phoneId}` que ya consume el cron. Ver el
// comentario de cabecera de este archivo.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Cambia el `code` de Embedded Signup por un Business Integration System
 * User token — de larga duración, sin refresh_token que gestionar (a
 * diferencia de un grant OAuth2 clásico, no caduca salvo revocación manual
 * desde Meta Business Manager).
 */
export async function intercambiarCodigoWhatsApp(
  code: string,
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  if (!appId || !appSecret) return { ok: false, error: 'Meta no está configurado en este entorno' };
  try {
    const url = new URL(`https://graph.facebook.com/${API_VERSION}/oauth/access_token`);
    url.searchParams.set('client_id', appId);
    url.searchParams.set('client_secret', appSecret);
    url.searchParams.set('code', code);
    const res = await fetchExterno(url.toString());
    const data = (await res.json().catch(() => null)) as { access_token?: string; error?: { message?: string } } | null;
    if (!res.ok || !data?.access_token) return { ok: false, error: data?.error?.message ?? `WhatsApp API ${res.status}` };
    return { ok: true, token: data.access_token };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/**
 * Valida — contra la Graph API real, nunca confiando en lo que mandó el
 * navegador — que el token recién obtenido de verdad da acceso al
 * phone_number_id/waba_id que Embedded Signup dijo haber conectado. Si algo
 * no cuadra (token revocado, número no perteneciente a esa cuenta), no se
 * persiste ninguna conexión a medias — el llamador decide no guardar nada.
 */
export async function validarConexionEmbeddedSignup(
  token: string,
  phoneNumberId: string,
  wabaId: string,
): Promise<
  | { ok: true; displayPhoneNumber: string | null; verifiedName: string | null }
  | { ok: false; error: string }
> {
  try {
    const [resNumero, resWaba] = await Promise.all([
      fetchExterno(`https://graph.facebook.com/${API_VERSION}/${phoneNumberId}?fields=verified_name,display_phone_number`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetchExterno(`https://graph.facebook.com/${API_VERSION}/${wabaId}?fields=id`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);
    if (!resNumero.ok) {
      const data = (await resNumero.json().catch(() => null)) as { error?: { message?: string } } | null;
      return { ok: false, error: data?.error?.message ?? `WhatsApp API ${resNumero.status}` };
    }
    if (!resWaba.ok) {
      const data = (await resWaba.json().catch(() => null)) as { error?: { message?: string } } | null;
      return { ok: false, error: data?.error?.message ?? `WhatsApp API ${resWaba.status}` };
    }
    const numero = (await resNumero.json().catch(() => null)) as { verified_name?: string; display_phone_number?: string } | null;
    return {
      ok: true,
      displayPhoneNumber: numero?.display_phone_number ?? null,
      verifiedName: numero?.verified_name ?? null,
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** El único número de la cuenta, o null si hay varios o ninguno: en coexistencia Meta puede no decir cuál se conectó. */
export async function numerosDeLaCuenta(token: string, wabaId: string): Promise<string[] | null> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${wabaId}/phone_numbers?fields=id&limit=100`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const d = (await res.json().catch(() => null)) as { data?: { id?: string }[] } | null;
    return Array.isArray(d?.data) ? d.data.map((x) => x.id).filter((x): x is string => !!x) : null;
  } catch { return null; }
}

export async function unicoNumeroDeLaCuenta(token: string, wabaId: string): Promise<string | null> {
  const numeros = await numerosDeLaCuenta(token, wabaId);
  return numeros?.length === 1 ? numeros[0] : null;
}

/**
 * `POST /{WABA_ID}/subscribed_apps` — sin esto, el webhook de la app
 * (app/api/webhooks/whatsapp) nunca recibe NADA de este WABA por mucho que
 * la URL esté bien dada de alta a nivel de app: la suscripción es POR WABA,
 * no global (ver META_SETUP.md §6, flujo de Tech Provider de 5 pasos). Se
 * llama justo después de validar la conexión — un fallo aquí NO debe tumbar
 * el guardado: el número ya funciona para ENVIAR, solo se queda sin recibir
 * eventos hasta que se reintente.
 */
export async function suscribirWabaAWebhook(token: string, wabaId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${wabaId}/subscribed_apps`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return { ok: false, error: data?.error?.message ?? `WhatsApp API ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/**
 * Lecturas de verificación de Embedded Signup (ver `lib/whatsapp-chat/verificacion-conexion.ts`). ⚠️ Los campos `is_on_biz_app` y
 * la forma de `subscribed_apps` están pendientes de comprobar con una cuenta real (docs/WHATSAPP-RESERVAS.md): si Meta no los
 * devuelve, la verificación dice «desconocida» / «no suscrita» y NO afirma «Conectado».
 */
export async function leerCuentaWaba(token: string, wabaId: string): Promise<{ ok: boolean }> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${wabaId}?fields=id`, { headers: { Authorization: `Bearer ${token}` } });
    return { ok: res.ok };
  } catch { return { ok: false }; }
}

export async function leerNumeroConCoexistencia(token: string, phoneId: string): Promise<{ ok: boolean; enAppBusiness: boolean | null; wabaDelNumero: string | null }> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${phoneId}?fields=id,is_on_biz_app`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return { ok: false, enAppBusiness: null, wabaDelNumero: null };
    const d = (await res.json().catch(() => null)) as { is_on_biz_app?: boolean } | null;
    return { ok: true, enAppBusiness: typeof d?.is_on_biz_app === 'boolean' ? d.is_on_biz_app : null, wabaDelNumero: null };
  } catch { return { ok: false, enAppBusiness: null, wabaDelNumero: null }; }
}

export async function leerAppsSuscritas(token: string, wabaId: string): Promise<string[] | null> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${wabaId}/subscribed_apps`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const d = (await res.json().catch(() => null)) as { data?: { whatsapp_business_api_data?: { id?: string } }[] } | null;
    if (!Array.isArray(d?.data)) return null;
    return d.data.map((x) => x.whatsapp_business_api_data?.id).filter((x): x is string => !!x);
  } catch { return null; }
}

// ── Lo que se hace por el estudio al conectar: registrar el número y crear sus plantillas ────────────────────────────────

/** Lo que dice Meta acaba en Sentry: sin el token ni nada que lo parezca. */
function sinSecretos(texto: string, token: string): string {
  return texto.split(token).join('[token]').replace(/\bEAA[A-Za-z0-9]{20,}/g, '[token]').replace(/(pin"?[:= ]+"?)\d{6}/gi, '$1[pin]');
}

async function postGraph(token: string, ruta: string, cuerpo: unknown): Promise<{ ok: true } | { ok: false; error: string; codigo?: number }> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${ruta}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    if (res.ok) return { ok: true };
    const data = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
    return { ok: false, error: errorDeMeta(data?.error?.code, sinSecretos(data?.error?.message ?? `WhatsApp API ${res.status}`, token)), codigo: data?.error?.code };
  } catch (e) {
    return { ok: false, error: sinSecretos((e as Error).message, token) };
  }
}

/**
 * `POST /{phone_id}/register` — sin esto un número que entra SOLO a la Cloud API no puede enviar. `pin` es el de la verificación
 * en dos pasos (si el número no tenía, pasa a ser este). ⚠️ Nunca con un número en coexistencia: ya está registrado.
 */
export function registrarNumeroWhatsApp(token: string, phoneId: string, pin: string) {
  return postGraph(token, `${phoneId}/register`, { messaging_product: 'whatsapp', pin });
}

/** `POST /{phone_id}/smb_app_data`, solo en coexistencia. `incierta`: no se sabe si Meta la recibió. */
export async function pedirSincronizacionWhatsApp(
  token: string, phoneId: string, tipo: 'smb_app_state_sync' | 'history',
): Promise<{ ok: true; requestId: string } | { ok: false; codigo?: number; incierta?: true }> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${phoneId}/smb_app_data`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', sync_type: tipo }),
    });
    const d = (await res.json().catch(() => null)) as { request_id?: string; error?: { code?: number } } | null;
    if (res.ok) return d?.request_id ? { ok: true, requestId: d.request_id } : { ok: false, incierta: true };
    return res.status >= 500 ? { ok: false, incierta: true } : { ok: false, codigo: d?.error?.code };
  } catch {
    return { ok: false, incierta: true };
  }
}

export function crearPlantillaWhatsApp(token: string, wabaId: string, plantilla: unknown) {
  return postGraph(token, `${wabaId}/message_templates`, plantilla);
}

type PlantillaDeMeta = { name: string; language: string; status: string; category?: string };
const MAX_PAGINAS_PLANTILLAS = 20;

/** `null` = no se han podido leer TODAS (entonces no se toca nada). `nombre` filtra en Meta. */
export async function listarPlantillasWhatsApp(token: string, wabaId: string, nombre?: string): Promise<PlantillaDeMeta[] | 'sin-permiso' | null> {
  let url: string | undefined = `https://graph.facebook.com/${API_VERSION}/${wabaId}/message_templates?fields=name,language,status,category&limit=200`
    + (nombre ? `&name=${encodeURIComponent(nombre)}` : '');
  const todas: PlantillaDeMeta[] = [];
  try {
    for (let pagina = 0; url && pagina < MAX_PAGINAS_PLANTILLAS; pagina++) {
      const res: Response = await fetchExterno(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const fallo = (await res.json().catch(() => null)) as { error?: { code?: number } } | null;
        return res.status === 401 || esSinPermiso(fallo?.error?.code) ? 'sin-permiso' : null;
      }
      const d = (await res.json().catch(() => null)) as { data?: PlantillaDeMeta[]; paging?: { next?: string } } | null;
      if (!Array.isArray(d?.data)) return null;
      todas.push(...d.data);
      url = d.paging?.next;
      // El token solo viaja a Meta.
      if (url && !url.startsWith('https://graph.facebook.com/')) return null;
    }
    return url ? null : todas;
  } catch { return null; }
}

const comprobadas = new Map<string, { estado: 'si' | 'desconocido' | 'sin-permiso'; hasta: number }>();

/**
 * Aprobada y en su categoría, preguntado a Meta. `desconocido` = Meta no ha contestado: no se envía, pero tampoco es un no.
 * El sí se recuerda 5 min y el «no contesta» 1 min, para no preguntar por cada mensaje.
 */
export async function comprobarPlantilla(
  token: string, v: { wabaId: string; categoria: string }, p: { nombre: string; idioma: string },
): Promise<'si' | 'no' | 'desconocido' | 'sin-permiso'> {
  // Con el token: dos sedes de una misma cuenta no comparten respuesta (una puede haber perdido el permiso y la otra no).
  const clave = `${token}:${v.wabaId}:${p.nombre}:${p.idioma}:${v.categoria}`;
  const recordada = comprobadas.get(clave);
  if (recordada && recordada.hasta > Date.now()) return recordada.estado;
  const lista = await listarPlantillasWhatsApp(token, v.wabaId, p.nombre);
  if (!Array.isArray(lista)) {
    const estado = lista ?? 'desconocido';
    comprobadas.set(clave, { estado, hasta: Date.now() + 60_000 });
    return estado;
  }
  const vale = lista.some((r) => r.name === p.nombre && r.language === p.idioma && r.status === 'APPROVED' && r.category === v.categoria);
  if (vale) comprobadas.set(clave, { estado: 'si', hasta: Date.now() + 5 * 60_000 });
  else comprobadas.delete(clave);
  return vale ? 'si' : 'no';
}

export type EstadoNumero =
  | { ok: true; estado: string | null; enApp: boolean | null }
  | { ok: false; sinPermiso: boolean; sinAcceso?: boolean };

/**
 * `status` del número (Meta: solo `CONNECTED` envía y recibe) y si sigue en la app del móvil. `platform_type` NO prueba que
 * esté registrado. https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers.md
 */
export async function leerEstadoNumero(token: string, phoneId: string): Promise<EstadoNumero> {
  try {
    const res = await fetchExterno(`https://graph.facebook.com/${API_VERSION}/${phoneId}?fields=status,is_on_biz_app`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const d = (await res.json().catch(() => null)) as { status?: string; is_on_biz_app?: boolean; error?: { code?: number; error_subcode?: number } } | null;
    if (!res.ok || !d) {
      // `sinAcceso` = Meta dice claramente que este número ya no es nuestro. Un límite de peticiones también llega como 400:
      // todo lo demás es «no se sabe».
      const c = d?.error?.code ?? 0;
      return {
        ok: false,
        sinPermiso: res.status === 401 || c === 190,
        sinAcceso: c === 10 || c === 131005 || (c >= 200 && c < 300) || (c === 100 && d?.error?.error_subcode === 33),
      };
    }
    return { ok: true, estado: d.status ?? null, enApp: typeof d.is_on_biz_app === 'boolean' ? d.is_on_biz_app : null };
  } catch { return { ok: false, sinPermiso: false }; }
}
