import { NextRequest, NextResponse } from 'next/server';
import { CLAVES_DEL_SERVIDOR, PLANTILLAS, errorDeTexto } from '@/lib/whatsapp-plantillas';
import { verificarSesionStaff } from '@/lib/auth-server';
import { dbGetIntegracionConfig, dbGuardarIntegracion } from '@/lib/db/supabase-data-admin';
import type { TipoIntegracion } from '@/lib/types';
import { credencialesUsc, ubicacionesUsc } from '@/lib/plataformas/usc/cliente';
import { escaparLike } from '@/lib/escapar-like';
import { prepararConfigUsc } from '@/lib/plataformas/usc/proveedor-config';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { motivoSinVentaExternaDe } from '@/lib/plataformas/venta-externa';

// Las credenciales de UNA integración, solo cuando de verdad hacen falta.
//
// Antes viajaban en el arranque del panel: `integraciones` se cargaba con
// `select('*')`, así que el token de WhatsApp y la clave de Kisi llegaban al
// navegador en CADA carga, aunque la única pantalla que los necesita es el
// modal de edición de Configuración → Integraciones, que casi nadie abre.
//
// No era una fuga —la RLS (`owner_integraciones_lectura`) solo se los da a la
// PROPIETARIA de ese estudio, y es su propio secreto— pero un secreto que no
// se manda es un secreto que no puede acabar en un volcado de estado, en una
// traza de error del cliente ni en la memoria de una pestaña abierta todo el
// día en el iPad de recepción. Se pide aquí, al abrir el modal, y solo eso.
//
// Mismo límite que la RLS y que el resto de endpoints de integraciones:
// PROPIETARIO. Aquí importa más que en ninguno — esto DEVUELVE el secreto,
// mientras que `probar` solo lo usa por dentro.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede ver las credenciales' }, { status: 403 });
  }

  const tipo = req.nextUrl.searchParams.get('tipo');
  if (!tipo) return NextResponse.json({ error: 'Falta el tipo de integración' }, { status: 400 });

  // `studioId` SIEMPRE de la sesión, nunca de la query: si viniera de fuera,
  // esto sería un lector de credenciales de cualquier estudio.
  const intg = await dbGetIntegracionConfig(sesion.studioId, tipo as TipoIntegracion);
  // Sin fila configurada no es un error: es una integración que aún no existe,
  // y el modal la abre en blanco igual que siempre.
  const config = intg?.config ?? {};
  // El token y el PIN de WhatsApp no salen nunca hacia el navegador: nadie los ve ni los teclea.
  if (tipo === 'WHATSAPP') {
    const { token: _token, ...resto } = config;
    return NextResponse.json({ config: resto });
  }
  // USC por API solo existe cuando Tentare tiene sus credenciales de
  // integrador: hasta entonces la pantalla no pide datos que no servirían. Y un
  // estudio sin contrato o suspendido no publica aunque esté conectado: la
  // pantalla tiene que decirlo en vez de «van solos» (lib/plataformas/venta-externa.ts).
  if (tipo === 'URBAN_SPORTS_CLUB') {
    const admin = getSupabaseAdmin();
    const corte = admin ? await motivoSinVentaExternaDe(admin, sesion.studioId) : null;
    return NextResponse.json({
      config, apiDisponible: credencialesUsc() !== null, ventaCortada: corte === 'error' ? null : corte,
    });
  }
  return NextResponse.json({ config });
}

// Las integraciones que se configuran pegando datos en Configuración. Las de
// OAuth (Gmail, Calendar, Zoom, Klaviyo) guardan lo suyo en su callback, y
// WhatsApp por Embedded Signup en su propia ruta.
const TIPOS_CON_CAMPOS: readonly TipoIntegracion[] = [
  'RESEND', 'WHATSAPP', 'KISI', 'MAILCHIMP',
  // Plataformas externas: se encienden («vendo aquí, apunto yo») y USC guarda
  // además su providerId/locationId para la conexión por API.
  'CLASSPASS', 'URBAN_SPORTS_CLUB', 'WELLHUB',
];
const CLAVES_DE_CONEXION = ['token', 'phoneId', 'wabaId', 'cuentaId', 'businessId', 'displayPhoneNumber', 'verifiedName', 'coexistencia'];
const CAMPO = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;

function configValida(config: unknown): config is Record<string, string> {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return false;
  const entradas = Object.entries(config);
  // Solo un tope contra cuerpos absurdos: el cajón de WhatsApp devuelve todo lo guardado, y tras el alta con Meta pasa de 30.
  return entradas.length <= 60 && entradas.every(([k, v]) => CAMPO.test(k) && typeof v === 'string' && v.length <= 4000);
}

// WhatsApp: la conexión (token, número y cuenta) solo la escribe el alta con Meta. Desde aquí se guardan las preferencias
// encima de la que ya hay, y lo que mande el navegador en esas claves se ignora. Se escribe solo si la fila sigue como se
// leyó: una desconexión o una renovación a la vez no se pueden deshacer.
async function guardarPreferenciasWhatsapp(studioId: string, enviada: Record<string, string>, reiniciarSalud: boolean) {
  const cambiada = () => NextResponse.json({ error: 'La conexión ha cambiado. Vuelve a abrir WhatsApp e inténtalo.' }, { status: 409 });
  for (let intento = 0; intento < 3; intento++) {
    const fila = await dbGetIntegracionConfig(studioId, 'WHATSAPP');
    const guardada = fila?.config ?? {};
    if (!fila || !guardada.token || (enviada.wabaId && enviada.wabaId !== guardada.wabaId)) return cambiada();
    const config = { ...enviada };
    for (const clave of [...CLAVES_DE_CONEXION, ...CLAVES_DEL_SERVIDOR]) {
      if (guardada[clave] !== undefined) config[clave] = guardada[clave];
      else delete config[clave];
    }
    // Un texto nuevo queda pendiente para el barrido, aunque se cierre la pantalla.
    if (PLANTILLAS.some((p) => (config[p.claveTexto] ?? '') !== (guardada[p.claveTexto] ?? ''))) {
      config.plantillasRevisarEn = '';
      config.plantillasFallos = '';
      config.plantillasCreacionFallos = '';
    }
    for (const p of PLANTILLAS) {
      const fallo = errorDeTexto(p.tipo, config[p.claveTexto] ?? '');
      if (fallo) return NextResponse.json({ error: `${p.titulo}: ${fallo}` }, { status: 400 });
    }
    const r = await dbGuardarIntegracion(studioId, { tipo: 'WHATSAPP', activo: true, config, reiniciarSalud, version: fila.version });
    if (r.ok) return NextResponse.json({ ok: true });
    if (!r.cambiada) return NextResponse.json({ error: r.error }, { status: r.conflict ? 409 : 500 });
  }
  return cambiada();
}

// Guardar la config de una integración. Antes la escribía el navegador directo
// contra la tabla; ahora pasa por aquí para que los secretos (token, clave API)
// se guarden cifrados — la clave de cifrado no sale nunca del servidor.
// Mismo límite que leerla: PROPIETARIO, y `studioId` de la sesión.
export async function PUT(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede cambiar las integraciones' }, { status: 403 });
  }
  const cuerpo = await req.json().catch(() => null) as
    { tipo?: unknown; activo?: unknown; config?: unknown; reiniciarSalud?: unknown } | null;
  const tipo = cuerpo?.tipo as TipoIntegracion | undefined;
  if (!tipo || !TIPOS_CON_CAMPOS.includes(tipo) || typeof cuerpo?.activo !== 'boolean' || !configValida(cuerpo.config)) {
    return NextResponse.json({ error: 'Datos de la integración no válidos' }, { status: 400 });
  }
  let config = cuerpo.config;
  let verificada: boolean | undefined;
  if (tipo === 'WHATSAPP') {
    if (!cuerpo.activo) {
      // El historial de registros sobrevive a desconectar: el límite de Meta también.
      const { registroHistorial } = (await dbGetIntegracionConfig(sesion.studioId, tipo))?.config ?? {};
      config = registroHistorial ? { registroHistorial } : {};
    }
    else return guardarPreferenciasWhatsapp(sesion.studioId, config, cuerpo.reiniciarSalud === true);
  }
  if (tipo === 'URBAN_SPORTS_CLUB') {
    // Los IDs de USC se comprueban en el servidor (ni repetidos entre estudios
    // ni inventados) y «verificado» lo pone solo el servidor.
    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: 'No se ha podido guardar.' }, { status: 500 });
    const guardada = (await dbGetIntegracionConfig(sesion.studioId, tipo))?.config ?? {};
    const p = await prepararConfigUsc({
      enviada: config, guardada,
      deps: {
        credenciales: credencialesUsc,
        ubicaciones: ubicacionesUsc,
        ocupado: async (providerId, locationId) => {
          for (const [campo, valor] of [['providerId', providerId], ['locationId', locationId]] as const) {
            const { data, error } = await admin.from('integraciones').select('studio_id')
              .eq('tipo', tipo).neq('studio_id', sesion.studioId).ilike(`config->>${campo}`, escaparLike(valor)).limit(1);
            if (error) throw new Error(error.message);
            if (data?.length) return true;
          }
          return false;
        },
      },
    });
    if (!p.ok) return NextResponse.json({ error: p.error }, { status: p.status });
    config = p.config;
    verificada = p.verificada;
  }
  const r = await dbGuardarIntegracion(sesion.studioId, {
    tipo, activo: cuerpo.activo, config, reiniciarSalud: cuerpo.reiniciarSalud === true,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.conflict ? 409 : 500 });
  return NextResponse.json(verificada === undefined ? { ok: true } : { ok: true, verificada });
}
