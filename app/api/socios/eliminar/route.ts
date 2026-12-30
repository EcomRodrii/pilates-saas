import * as Sentry from '@sentry/nextjs';
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { borrarRastroDeAlumna } from '@/lib/billing/vinculos-gratis-servidor';
import type { SupabaseClient } from '@supabase/supabase-js';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { puedeBorrarDatosClienta } from '@/lib/permisos-reglas';
import { ejecutarCancelacionReserva } from '@/lib/db/supabase-data-admin';
import { comprobarModoStripe } from '@/lib/billing/modo-stripe';
import { borrarCuentaSiQuedaSuelta } from '@/lib/socios/cuenta-acceso-servidor';
import { clientesDeSusPagos, unirPendientes } from '@/lib/socios/clientes-stripe-socia';
import { purgarEnviosDeSocias } from '@/lib/valoraciones/marcador-envio';
import {
  avisoPendientes, estadoSupresion, conReintentos, stripeYaNoExiste, type TerceroPendiente,
  MOTIVO_COMPRA_SIN_PAGO, MOTIVO_EN_OTRA_FICHA, MOTIVO_NO_CONSTA_SUYO, MOTIVO_SIN_CONFIRMAR, MOTIVO_SIN_CUENTA,
  quitarSinCobro,
} from '@/lib/socios/terceros-supresion';

// Supresión RGPD (art. 17) de una socia, con RETENCIÓN FISCAL.
//
// Decisión de producto cerrada: se borra o anonimiza TODO menos lo fiscal
// (recibos, facturas, ventas, devoluciones, pagos históricos, que se conservan
// seudonimizados por `socio_id`), incluida su cuenta de acceso si no tiene más
// vínculos y su cliente en la cuenta Stripe del estudio. Qué pasa con cada tabla:
// `lib/socios/supresion-clasificacion.ts` (con test de cobertura).
//
// H-2 (auditoría RGPD 13-sep): esta ruta limpiaba 8 tablas y dejaba ~30 con su
// nombre, su firma, notificaciones, logs, IBAN, créditos, la cuenta de
// auth.users y el cliente de Stripe. Ahora el grueso vive en UNA transacción
// (`anonimizar_socio`) y aquí queda solo lo que no cabe en ella.
//
// Orden, y por qué:
//   1. Storage de `documentos_socio` ANTES que sus filas: si falla, 500 y las
//      filas se quedan para reintentar; al revés el objeto quedaría colgando sin
//      nada que lo encuentre (I-14).
//   2. Reservas FUTURAS canceladas ANTES de anonimizar (F-3): el núcleo
//      `ejecutarCancelacionReserva` promociona la lista de espera y avisa con el
//      nombre de quien libera la plaza. `omitirPenalizacion`: ella no pulsó
//      cancelar. Best-effort: una carrera no bloquea la baja.
//   3. Avatar del bucket PÚBLICO `avatars` (la ruta del objeto es el socioId a
//      pelo). Best-effort.
//   4. `anonimizar_socio` (RPC, service_role): borra/anonimiza y registra la fila
//      en `supresiones`. Si falla, 500 y no se ha tocado ningún tercero.
//   5. Terceros, FUERA de la transacción, con 3 intentos cada uno:
//      a) cliente de Stripe en la cuenta conectada del estudio (respetando
//         lib/billing/modo-stripe.ts). Borrar el cliente cancela también sus
//         suscripciones de Stripe;
//      b) cuenta de auth.users, SOLO si no le queda ningún otro vínculo
//         (`decidirBorradoCuenta`, fail-closed).
//      Lo que falle se guarda en `supresiones.terceros_pendientes` y la respuesta
//      lo dice (`completa: false`, `aviso`). Volver a llamar a esta ruta sobre
//      una socia ya suprimida reaplica la función y reintenta los pendientes.
//
// Se CONSERVA `lecturas_ficha_salud` (quién del estudio leyó su ficha y cuándo):
// es trazabilidad del acceso del staff. ⚠️ Pendiente de revisión legal su plazo.
// Solo la PROPIETARIA del propio estudio (`puedeBorrarDatosClienta`): es
// irreversible y ella es la responsable del tratamiento. Dar de baja, que sí se
// deshace, es otra ruta (app/api/socios/[id]/baja).

const STRIPE_SIN_CONFIGURAR = 'sk_test_XXXX';

export async function POST(req: NextRequest) {
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (!puedeBorrarDatosClienta(sesion.rol)) {
    return NextResponse.json({ error: 'Solo el propietario del estudio puede borrar los datos de un cliente.' }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { socioId?: unknown } | null;
  const socioId = typeof body?.socioId === 'string' ? body.socioId : null;
  if (!socioId) return NextResponse.json({ error: 'Falta el socioId' }, { status: 400 });

  // La socia debe existir y ser de este estudio (autoridad: el JWT, no el body).
  // Cuenta y cliente de Stripe se leen AQUÍ: la función los pone a NULL.
  const { data: socia, error: errLeer } = await admin
    .from('socios')
    .select('id, studio_id, borrado_en, auth_user_id, stripe_customer_id')
    .eq('id', socioId)
    .eq('studio_id', sesion.studioId)
    .maybeSingle();
  if (errLeer) return NextResponse.json({ error: 'No se pudo leer el cliente' }, { status: 500 });
  if (!socia) return NextResponse.json({ error: 'Cliente no encontrado' }, { status: 404 });

  // Lo anotado en un intento anterior. Si no se puede leer, no se puede prometer que no quede nada.
  // Pide una columna de la migración que trae la función de abajo: sin ella se para AQUÍ, antes de borrar nada.
  const { data: supresion, error: errSupresion } = await admin
    .from('supresiones').select('terceros_pendientes, terceros_verificados_en')
    .eq('studio_id', sesion.studioId).eq('socio_id', socioId).maybeSingle();
  if (errSupresion) return NextResponse.json({ error: 'No se pudo leer el estado de la supresión. Vuelve a intentarlo.' }, { status: 500 });
  const previos = Array.isArray(supresion?.terceros_pendientes)
    ? (supresion.terceros_pendientes as TerceroPendiente[]) : [];

  // Ya suprimida: reaplicar es idempotente (y completa bajas anteriores a la función). Los clientes de Stripe se
  // vuelven a calcular SIEMPRE: una lista vacía no prueba que no quedara ninguno.
  if (socia.borrado_en) {
    const { error: errRpc } = await admin.rpc('anonimizar_socio_con_pendientes', {
      p_studio_id: sesion.studioId, p_socio_id: socioId, p_ejecutada_por: sesion.userId, p_origen: 'panel',
    });
    if (errRpc) {
      console.error('[socios/eliminar] anonimizar_socio (reaplicar) falló', errRpc);
      return NextResponse.json({ error: 'No se pudo completar la supresión' }, { status: 500 });
    }
    await borrarRastroDeAlumna(admin, sesion.studioId, socioId); // también lo hace anonimizar_socio (20261019192000)
    await purgarEnvios(admin, socioId);
    const enBase = await leerPendientes(admin, sesion.studioId, socioId);
    if (!enBase) return errorAlReleer();
    const { pendientes, anotado } = await borrarTerceros(admin, sesion.studioId, socioId, unirPendientes(previos, enBase));
    return respuesta(pendientes, { yaEstaba: true }, anotado);
  }

  // 1) Documentos: objetos de Storage primero. Las filas las borra la función.
  const { data: documentos, error: errDocsLeer } = await admin
    .from('documentos_socio').select('storage_path')
    .eq('socio_id', socioId).eq('studio_id', sesion.studioId);
  if (errDocsLeer) return NextResponse.json({ error: 'No se pudieron leer los documentos' }, { status: 500 });
  if (documentos && documentos.length > 0) {
    const { error: errStorage } = await admin.storage
      .from('documentos-socio')
      .remove(documentos.map(d => d.storage_path as string));
    if (errStorage) return NextResponse.json({ error: 'No se pudieron borrar los documentos del almacenamiento' }, { status: 500 });
  }

  // 2) Reservas futuras, antes de anonimizar (ver cabecera). Secuencial a
  //    propósito: cada cancelación puede promocionar a la siguiente de la cola.
  const { data: reservasFuturas, error: errReservasLeer } = await admin
    .from('reservas')
    .select('id, sesiones!inner(inicio)')
    .eq('socio_id', socioId)
    .eq('studio_id', sesion.studioId)
    .in('estado', ['CONFIRMADA', 'LISTA_ESPERA', 'PENDIENTE_APROBACION'])
    .gt('sesiones.inicio', new Date().toISOString());
  if (errReservasLeer) return NextResponse.json({ error: 'No se pudieron leer sus reservas' }, { status: 500 });
  for (const r of reservasFuturas ?? []) {
    const res = await ejecutarCancelacionReserva(admin, {
      studioId: sesion.studioId, reservaId: r.id as string, socioId, omitirPenalizacion: true,
      // D-1: nadie va a canjear una recuperación de una cuenta que se suprime.
      otorgarRecuperacionPlazaFija: false,
    });
    if ('error' in res) {
      console.error('[socios/eliminar] no se pudo cancelar una reserva futura', socioId, r.id, res.error);
    }
  }

  // 4) La supresión, en una transacción que también anota lo que falta por borrar fuera.
  const { data: resumen, error: errRpc } = await admin.rpc('anonimizar_socio_con_pendientes', {
    p_studio_id: sesion.studioId, p_socio_id: socioId, p_ejecutada_por: sesion.userId, p_origen: 'panel',
  });
  if (errRpc) {
    console.error('[socios/eliminar] anonimizar_socio falló', errRpc);
    return NextResponse.json({ error: 'No se pudo completar la supresión del cliente' }, { status: 500 });
  }
  // Su rastro del plan gratis (HMAC de su correo y su móvil) se va con ella.
  await borrarRastroDeAlumna(admin, sesion.studioId, socioId);
  await purgarEnvios(admin, socioId);
  const mandatoSepaRetenido = (resumen as { mandato_sepa_retenido?: unknown } | null)?.mandato_sepa_retenido === true;

  // 5) Terceros.
  const anotados: TerceroPendiente[] = [];
  const marca = { motivo: 'Borrado sin terminar', en: new Date().toISOString() };
  if (socia.stripe_customer_id) anotados.push({ tercero: 'stripe_customer', ref: socia.stripe_customer_id as string, cuenta: null, ...marca });
  if (socia.auth_user_id) anotados.push({ tercero: 'cuenta_acceso', ref: socia.auth_user_id as string, ...marca });
  // La función anota dentro de su transacción (p. ej. las compras sin ficha): hay que releerlo o se sobrescribiría.
  const enBase = await leerPendientes(admin, sesion.studioId, socioId);
  if (!enBase) return errorAlReleer();
  const { pendientes, cuentaConservada, anotado } = await borrarTerceros(
    admin, sesion.studioId, socioId, unirPendientes(unirPendientes(previos, anotados), enBase));

  return respuesta(pendientes, { cuentaConservada, mandatoSepaRetenido }, anotado);
}

/** `true` solo si Stripe, en alguna cuenta del estudio, dice que ese pago no cobró ni puede cobrar. */
async function pagoSinCobro(stripe: Stripe, ref: string, cuentas: string[]): Promise<boolean> {
  for (const stripeAccount of cuentas) {
    try {
      if (ref.startsWith('pi_')) {
        return (await stripe.paymentIntents.retrieve(ref, undefined, { stripeAccount })).status === 'canceled';
      }
      const s = await stripe.checkout.sessions.retrieve(ref, undefined, { stripeAccount });
      return s.status === 'expired' && s.payment_status === 'unpaid';
    } catch (e) {
      if (!stripeYaNoExiste(e)) return false;
    }
  }
  return false;
}

/** La foto, del almacenamiento y no solo de la columna. Si no se puede borrar, queda pendiente. */
async function borrarFotos(admin: SupabaseClient, socioId: string): Promise<TerceroPendiente | null> {
  let fallo: string | null = null;
  for (const bucket of ['avatars', 'avatars-privadas']) {
    const { error } = await admin.storage.from(bucket).remove([socioId]);
    if (error) { console.error('[socios/eliminar] no se pudo borrar la foto', bucket, error); fallo = bucket; }
  }
  return fallo
    ? { tercero: 'foto_avatar', ref: socioId, motivo: 'No se ha podido borrar su foto del almacenamiento', en: new Date().toISOString() }
    : null;
}

async function leerPendientes(admin: SupabaseClient, studioId: string, socioId: string): Promise<TerceroPendiente[] | null> {
  const { data, error } = await admin.from('supresiones').select('terceros_pendientes')
    .eq('studio_id', studioId).eq('socio_id', socioId).maybeSingle();
  if (error) return null;
  return Array.isArray(data?.terceros_pendientes) ? (data.terceros_pendientes as TerceroPendiente[]) : [];
}

const errorAlReleer = () => NextResponse.json(
  { error: 'Sus datos se han borrado del estudio, pero no se ha podido comprobar lo que queda. Vuelve a repetir la eliminación.' },
  { status: 500 });

async function borrarTerceros(admin: SupabaseClient, studioId: string, socioId: string, anotados: TerceroPendiente[]) {
  const pendientes: TerceroPendiente[] = [];
  const marca = (motivo: string): TerceroPendiente => ({ tercero: 'stripe_customer', ref: '', cuenta: null, motivo, en: new Date().toISOString() });
  const clientes = new Map<string, string | null>();
  for (const p of anotados) {
    if (p.tercero !== 'stripe_customer' || !p.ref) continue;
    // `compra:…` y `sin-verificar:…` (los anota la migración) no son clientes de Stripe: se quedan como están.
    if (p.ref.startsWith('compra:') || p.ref.startsWith('sin-verificar:')) pendientes.push(p);
    else clientes.set(p.ref, p.cuenta ?? null);
  }

  const { data: estudio, error: errEstudio } = await admin
    .from('studios').select('stripe_account_id, stripe_account_id_anterior').eq('id', studioId).maybeSingle();
  const cuentas = [estudio?.stripe_account_id, estudio?.stripe_account_id_anterior]
    .filter((c): c is string => typeof c === 'string' && !!c);
  if (errEstudio) {
    pendientes.push(marca('No se pudo leer la cuenta de Stripe del estudio'));
  } else {
    const stripe = stripeSiSePuede();
    const dePago = (tabla: 'recibos' | 'pagos_clase' | 'compras_plan_abiertas', columna: string) =>
      async (desde: number, hasta: number) => {
        const { data, error } = await admin.from(tabla).select(columna)
          .eq('studio_id', studioId).eq('socio_id', socioId).not(columna, 'is', null)
          .order(columna).range(desde, hasta);
        if (error) throw new Error(error.message);
        return ((data ?? []) as unknown as Record<string, string>[]).map(f => f[columna]);
      };
    const hallados = await clientesDeSusPagos({
      paginasDePagos: [
        dePago('recibos', 'stripe_payment_intent_id'),
        dePago('pagos_clase', 'payment_intent_id'),
        dePago('compras_plan_abiertas', 'payment_intent_id'),
      ],
      async clienteDelPago(pago, cuenta) {
        if (!stripe.cliente) throw new Error(stripe.motivo);
        const pi = await stripe.cliente.paymentIntents.retrieve(pago, undefined, { stripeAccount: cuenta });
        return typeof pi.customer === 'string' ? pi.customer : pi.customer?.id ?? null;
      },
    }, cuentas);
    for (const c of hallados.clientes) clientes.set(c.ref, c.cuenta);
    if (hallados.sinComprobar) pendientes.push(marca(hallados.sinComprobar));
  }

  // Una compra SUYA sin identificador no se puede comprobar. Las compras sin ficha las acota la migración.
  for (const tabla of ['pagos_clase', 'compras_plan_abiertas'] as const) {
    let consulta = admin.from(tabla).select('studio_id')
      .eq('studio_id', studioId).eq('socio_id', socioId).is('payment_intent_id', null);
    // Cancelado o cerrada antes de tener cobro: no hubo dinero.
    consulta = consulta.neq('estado', tabla === 'pagos_clase' ? 'CANCELADO' : 'CERRADA');
    const sinPago = await consulta.limit(1);
    if (sinPago.error || sinPago.data?.length) {
      pendientes.push(marca(sinPago.error ? 'No se han podido comprobar sus compras' : MOTIVO_COMPRA_SIN_PAGO));
      break;
    }
  }

  for (const [ref, cuenta] of clientes) {
    // Un cliente que también figura en OTRA ficha no se borra solo: lo mira una persona.
    const { data: otra, error } = await admin.from('socios').select('id')
      // Sin filtrar por estudio: dos sedes pueden compartir cuenta de Stripe.
      .eq('stripe_customer_id', ref).neq('id', socioId).limit(1);
    const p = error || otra?.length
      ? { ...marca(error ? 'No se pudo comprobar a quién pertenece' : MOTIVO_EN_OTRA_FICHA), ref, cuenta }
      : await borrarClienteStripe(admin, studioId, socioId, ref, cuenta);
    if (p) pendientes.push(p);
  }

  let cuentaConservada = false;
  for (const p of anotados) {
    if (p.tercero !== 'cuenta_acceso') continue;
    const r = await borrarCuentaSiQuedaSuelta(admin, p.ref);
    if (r.pendiente) pendientes.push(r.pendiente);
    cuentaConservada = r.conservada;
  }
  // Un pago cancelado o caducado sin cobro no deja nada que revisar.
  const stripeLectura = stripeSiSePuede().cliente;
  const quedan = stripeLectura && cuentas.length
    ? await quitarSinCobro(pendientes, (ref) => pagoSinCobro(stripeLectura, ref, cuentas)) : pendientes;
  // La foto va por su ruta (el socioId), así que se reintenta en cada pasada aunque la columna ya esté a NULL.
  const foto = await borrarFotos(admin, socioId);
  if (foto) quedan.push(foto);
  const anotado = await guardarPendientes(admin, studioId, socioId, quedan);
  return { pendientes: quedan, cuentaConservada, anotado };
}

/** Las mismas puertas que para borrar un cliente: sin clave, o con una live fuera de producción, no se llama. */
function stripeSiSePuede(): { cliente: Stripe | null; motivo: string } {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith(STRIPE_SIN_CONFIGURAR)) return { cliente: null, motivo: 'Stripe no está configurado en el servidor' };
  const modo = comprobarModoStripe();
  if (!modo.puedeCobrar) return { cliente: null, motivo: modo.motivo ?? 'Modo de Stripe no permitido en este entorno' };
  return { cliente: new Stripe(key, { apiVersion: '2026-06-24.dahlia' }), motivo: '' };
}

// La supresión ya está hecha: si esto falla se avisa y «eliminar» otra vez lo completa.
async function purgarEnvios(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, socioId: string) {
  await purgarEnviosDeSocias(admin, [socioId]).catch(e => {
    console.error('[socios/eliminar] no se pudo purgar la constancia de envíos', e);
    Sentry.captureException(e, { tags: { area: 'rgpd', tipo: 'purga-constancia-envios' } });
  });
}

/** `anotado`: si lo que queda (o que no queda nada) se ha podido guardar. Sin eso no se da por completa. */
function respuesta(pendientes: TerceroPendiente[], extra: Record<string, unknown>, anotado: boolean) {
  return NextResponse.json({
    ok: true,
    ...extra,
    anotado,
    completa: estadoSupresion(pendientes, anotado) === 'VERIFICADA',
    estado: estadoSupresion(pendientes, anotado),
    // Con su referencia de Stripe, para poder buscarlo (esta ruta es solo de la propietaria).
    pendientes: pendientes.map(p => ({ tercero: p.tercero, motivo: p.motivo, ref: p.ref?.match(/(?:cus|pi|cs)_\w+$/)?.[0] ?? null })),
    aviso: anotado ? avisoPendientes(pendientes)
      : 'Los datos se han borrado del estudio, pero no se ha podido registrar lo que queda. Vuelve a repetir la eliminación.',
  });
}

async function guardarPendientes(admin: SupabaseClient, studioId: string, socioId: string, pendientes: TerceroPendiente[]) {
  const { data, error } = await admin
    .from('supresiones')
    .update({
      terceros_pendientes: pendientes,
      terceros_revisados_en: new Date().toISOString(),
      terceros_verificados_en: pendientes.length === 0 ? new Date().toISOString() : null,
    })
    .eq('studio_id', studioId)
    .eq('socio_id', socioId)
    .select('socio_id');
  // No se oculta al panel: la respuesta ya lleva los pendientes. Pero sin la
  // fila actualizada nadie los reintentará, así que va a los logs.
  if (error) console.error('[socios/eliminar] no se pudieron registrar los terceros pendientes', socioId, error);
  // Sin fila actualizada no ha quedado anotado, aunque no haya error.
  return !error && !!data?.length;
}

async function borrarClienteStripe(
  admin: SupabaseClient, studioId: string, socioId: string, customerId: string, cuentaGuardada: string | null,
): Promise<TerceroPendiente | null> {
  const pendiente = (motivo: string, cuenta: string | null): TerceroPendiente => ({
    tercero: 'stripe_customer', ref: customerId, cuenta, motivo, en: new Date().toISOString(),
  });

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith(STRIPE_SIN_CONFIGURAR)) return pendiente('Stripe no está configurado en el servidor', cuentaGuardada);
  // Una clave live fuera de producción no borra clientes reales, igual que no cobra.
  const modo = comprobarModoStripe();
  if (!modo.puedeCobrar) return pendiente(modo.motivo ?? 'Modo de Stripe no permitido en este entorno', cuentaGuardada);

  let cuenta = cuentaGuardada;
  if (!cuenta) {
    const { data: estudio, error } = await admin.from('studios').select('stripe_account_id').eq('id', studioId).maybeSingle();
    if (error) return pendiente('No se pudo leer la cuenta de Stripe del estudio', null);
    cuenta = (estudio?.stripe_account_id as string | null) ?? null;
  }
  // Los clientes viven en la cuenta del estudio (Connect Standard): sin ella no
  // hay dónde borrarlo, y borrar en la plataforma no alcanzaría el correcto.
  if (!cuenta) return pendiente(MOTIVO_SIN_CUENTA, null);

  const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
  // Un «no existe» al borrar no prueba nada por sí solo: solo cuenta como borrado
  // si Stripe lo devuelve como borrado en esa misma cuenta.
  let sinConfirmar = false;
  let sinTitular = false;
  const r = await conReintentos(async () => {
    try {
      // Que pagara un recibo suyo no lo hace suyo (pudo pagar otra persona). Solo se borra el cliente que la app
      // creó PARA ESTA FICHA, que lleva su id y el del estudio en los metadatos.
      const titular = await stripe.customers.retrieve(customerId, undefined, { stripeAccount: cuenta });
      if ('deleted' in titular && titular.deleted) return;
      const de = (titular as Stripe.Customer).metadata;
      if (de?.socioId !== socioId || de?.studioId !== studioId) { sinTitular = true; return; }
      await stripe.customers.del(customerId, undefined, { stripeAccount: cuenta });
    } catch (e) {
      if (!stripeYaNoExiste(e)) throw e;
      try {
        const c = await stripe.customers.retrieve(customerId, undefined, { stripeAccount: cuenta });
        sinConfirmar = !('deleted' in c && c.deleted);
      } catch (e2) {
        if (!stripeYaNoExiste(e2)) throw e2;
        sinConfirmar = true;
      }
    }
  });
  if (!r.ok) {
    console.error('[socios/eliminar] no se pudo borrar el cliente de Stripe', r.error);
    return pendiente(`Stripe: ${r.error}`, cuenta);
  }
  if (sinTitular) return pendiente(MOTIVO_NO_CONSTA_SUYO, cuenta);
  // Sin cuenta anotada: el reintento preguntará en la que tenga entonces el estudio.
  if (sinConfirmar) return pendiente(MOTIVO_SIN_CONFIRMAR, null);
  return null;
}
