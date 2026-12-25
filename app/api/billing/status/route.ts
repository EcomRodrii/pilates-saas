import { NextRequest, NextResponse, after } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { verificarSesionStaff } from '@/lib/auth-server';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { anualDisponible, priceIdDeAddon } from '@/lib/billing/billing';
import { addonsDe, LISTA_ADDONS, pagaAddonsAparte, planDeFila } from '@/lib/billing/entitlements';
import { estadoDelPanel, type FilaEstadoPanel } from '@/lib/billing/estado-panel';
import { errorInterno } from '@/lib/errores-servidor';
import { pagaPlan } from '@/lib/billing/plan-gratis';
import { decidirPlanSuelto, type OpcionesDePlan } from '@/lib/billing/sede-incluida-en-cadena';
import { sueltosQueCancelaCadena, type SedeConPlan } from '@/lib/billing/cancelar-suscripcion-anterior';
import { refrescarUsoGratis } from '@/lib/billing/uso-gratis-servidor';
import { COLUMNAS_PARA_GRATIS, leerCadenaParaGratis } from '@/lib/billing/convertir-a-gratis';
import { marcarUso } from '@/lib/retencion/marcar-uso';
import { clientIp } from '@/lib/rate-limit-core';
import { COOKIE_DISPOSITIVO, enDiasDeAlta, huellaAltaActiva } from '@/lib/billing/vinculos-gratis';
import { apuntarHuellaAlta } from '@/lib/billing/vinculos-gratis-servidor';
import { apuntarPaso } from '@/lib/alta/embudo-servidor';
import { gestionDelCobro, type GestionDelCobro } from '@/lib/billing/gestion-del-cobro';
import { ofertaDelEstudio } from '@/lib/billing/oferta-fin-de-ano';

/**
 * Las opciones de plan de un estudio que no paga. Uno suelto no lee nada más (le
 * basta su fila); una sede lee su cadena y sus hermanas. Lanza si una lectura falla.
 */
async function opcionesDePlan(admin: SupabaseClient, studio: SedeConPlan & { cadena_id: string | null }): Promise<OpcionesDePlan> {
  if (!studio.cadena_id) return { soloCadena: false, sueltosQueCancelaCadena: sueltosQueCancelaCadena([studio], studio.id) };
  const [cadena, sedes] = await Promise.all([
    leerCadenaParaGratis(admin, studio),
    admin.from('studios').select('id, nombre, plan, subscription_status, subscription_id, current_period_end').eq('cadena_id', studio.cadena_id),
  ]);
  if (sedes.error) throw new Error(`leer sedes: ${sedes.error.message}`);
  const decision = decidirPlanSuelto(cadena && { estado: cadena.subscriptionStatus, esPrincipal: cadena.esPrincipal });
  return {
    soloCadena: decision.accion === 'bloquear' && decision.motivo === 'solo-cadena',
    sueltosQueCancelaCadena: sueltosQueCancelaCadena((sedes.data ?? []) as SedeConPlan[], studio.id),
  };
}

// Estado de suscripción del estudio para el cliente (gate de acceso + página de
// suscripción). Diseño a prueba de foot-guns: `bloqueado` solo es true cuando la
// enforcement está ACTIVADA (BILLING_ENFORCED=true) Y Stripe está configurado Y
// el estudio no tiene suscripción activa. Si Stripe no está listo, falla ABIERTO
// (nunca bloquea) — es imposible dejarte fuera de tu propio producto sin querer.
export async function GET(req: NextRequest) {
  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });

  const admin = getSupabaseAdmin();
  if (!admin) {
    // Sin service-role no podemos leer el estado: fallo abierto, no bloqueamos.
    return NextResponse.json({ plan: 'BASE', subscriptionStatus: null, activo: true, bloqueado: false, configurado: false });
  }

  // Alguien del equipo ha abierto el panel: la señal de uso del estudio (una vez
  // al día, solo con BAJAS_AUTOMATICAS=informe). Después de contestar: nadie espera.
  after(() => marcarUso(admin, 'panel', sesion.studioId));

  const { data: studio, error } = await admin
    .from('studios')
    .select(`plan, current_period_end, trial_ends_at, owner_auth_user_id, creado_en, regimen_addons, addons, ${COLUMNAS_PARA_GRATIS}`)
    .eq('id', sesion.studioId)
    .single();
  // Sin su fila no se sabe si paga: es un fallo, no un estudio sin plan. Quien pregunta no cierra nada con un 500.
  if (error || !studio) return errorInterno('billing/status', error ?? new Error('sin estudio'), 'No hemos podido leer tu plan.');

  // El embudo del alta: la propietaria ha abierto su panel (la vuelta del día 1,
  // 7 y 30). Solo en los primeros días del estudio y una vez al día
  // (lib/alta/embudo-servidor.ts). Después de contestar: esta ruta es la puerta
  // del panel, y medir no le añade espera ni la puede tumbar.
  if (studio && sesion.rol === 'PROPIETARIO') {
    const creadoEn = (studio.creado_en as string | null | undefined) ?? null;
    after(() => apuntarPaso(admin, sesion.studioId, 'panel_abierto', { creadoEn }));
  }

  // Primer pago a medias (lib/billing/pago-pendiente.ts). Consulta aparte y sin lanzar: esta
  // ruta es la puerta del panel y no puede caerse por una columna o una lectura de más.
  let pagoPendiente = false;
  if (studio && sesion.rol === 'PROPIETARIO') {
    const cadenaId = (studio.cadena_id as string | null | undefined) ?? null;
    const marcadas = await admin.from('studios').select('id').not('suscripcion_pendiente_id', 'is', null)
      .eq(cadenaId ? 'cadena_id' : 'id', cadenaId ?? sesion.studioId).limit(1);
    const deCadena = cadenaId
      ? (await admin.from('cadenas').select('suscripcion_pendiente_id').eq('id', cadenaId).maybeSingle()).data?.suscripcion_pendiente_id
      : null;
    // Las filas escritas antes de este cambio siguen en 'incomplete' y sin marca.
    pagoPendiente = Boolean(marcadas.data?.length) || Boolean(deCadena) || studio.subscription_status === 'incomplete';
  }

  // Abierto o cerrado, y por qué: un solo cálculo, el mismo que mira Tentare Manager y el control de acceso con QR.
  const { plan, subscriptionStatus, trial, activo, configurado, bloqueado, sinDecidir, gratis, medir } = await estadoDelPanel(
    admin, studio as unknown as FilaEstadoPanel, new Date(), { esperaStripeMs: 8_000 },
  );
  if (medir) {
    // Medir lee todas las reservas del grupo: después de contestar, nadie espera.
    after(async () => { await refrescarUsoGratis(admin, sesion.studioId, studio.owner_auth_user_id ?? null, new Date()); });
  }
  const enPrueba = trial.enPrueba;
  // Durante la prueba local manda `trial_ends_at`; en la de Stripe,
  // `current_period_end` (que ahí ES el fin de la prueba).
  const pruebaTermina = enPrueba ? (trial.finaliza ?? studio?.current_period_end ?? null) : null;
  // Fuera de la prueba ese mismo campo es la fecha del PRÓXIMO COBRO. Ya se
  // leía de la BD y se tiraba: la pantalla de suscripción decía el plan y nada
  // más, así que la dueña no veía ni cuánto paga ni cuándo se le cobra. Es su
  // factura mensual.
  const periodoTermina = studio?.current_period_end ?? null;

  // /suscripcion ofrece planes solo a quien no paga (quien paga ve el portal), y
  // solo la propietaria contrata: solo entonces se lee. Así ni gerencia ni
  // recepción reciben el plan y la fecha de pago de las sedes hermanas, y el
  // resto de cargas del panel no pagan estas lecturas.
  // `null`: no se pudo leer; la pantalla avisa en condicional antes de Cadena.
  let opciones: OpcionesDePlan | null | undefined;
  // La oferta de fin de año, solo para ENSEÑARLA antes de pagar: quien decide es /api/billing/checkout.
  let conOferta = false;
  if (studio && sesion.rol === 'PROPIETARIO' && !pagaPlan({ subscriptionStatus, subscriptionId: studio.subscription_id })) {
    opciones = await opcionesDePlan(admin, { ...studio, subscription_status: subscriptionStatus } as SedeConPlan & { cadena_id: string | null })
      .catch(() => null);
    conOferta = Boolean(await ofertaDelEstudio(admin, studio, process.env.STRIPE_CUPON_FIN_DE_ANO).catch(() => null));
  }

  // La huella del alta (vinculos-gratis.ts), solo con HUELLA_ALTA y solo de la
  // propietaria: la primera IP y el primer navegador con que abre el panel. Solo
  // AVISA en /interno de un alta parecida a un estudio cerrado; nunca cierra nada.
  // Solo en los primeros días del estudio: es «desde dónde se dio de alta».
  let dispositivoNuevo: string | null = null;
  if (huellaAltaActiva(process.env) && sesion.rol === 'PROPIETARIO' && enDiasDeAlta(studio?.creado_en, new Date())) {
    const dispositivo = req.cookies.get(COOKIE_DISPOSITIVO)?.value ?? (dispositivoNuevo = crypto.randomUUID());
    const ip = clientIp(req);
    after(() => apuntarHuellaAlta(admin, sesion.studioId, ip === 'unknown' ? null : ip, dispositivo));
  }

  // Si hay cobro que gestionar y si es de quien mira (lib/billing/gestion-del-cobro.ts). Sin poder
  // leer la cadena no se dice nada y la pantalla sigue como siempre: el portal y la baja se protegen solos.
  let gestionCobro: GestionDelCobro | undefined;
  if (studio && sesion.rol === 'PROPIETARIO') {
    const cadenaId = (studio.cadena_id as string | null | undefined) ?? null;
    const fila = cadenaId
      ? await admin.from('cadenas').select('subscription_id, stripe_customer_id, subscription_status, owner_auth_user_id').eq('id', cadenaId).maybeSingle()
      : null;
    if (!fila?.error) {
      gestionCobro = gestionDelCobro({
        estado: subscriptionStatus,
        userId: sesion.userId,
        sede: { subscriptionId: studio.subscription_id ?? null, customerId: studio.stripe_customer_id ?? null },
        cadena: fila?.data ? {
          subscriptionId: fila.data.subscription_id, customerId: fila.data.stripe_customer_id,
          estado: fila.data.subscription_status, titular: fila.data.owner_auth_user_id,
        } : null,
      });
    }
  }

  const respuesta = NextResponse.json({
    ...(gestionCobro ? { gestionCobro } : {}),
    pagoPendiente,
    // El estudio de ESTA sesión: forma parte de la dirección de la pantalla de reactivación.
    estudioId: sesion.studioId,
    plan,
    subscriptionStatus,
    activo,
    configurado,
    esPropietaria: sesion.rol === 'PROPIETARIO',
    bloqueado,
    // Abierto solo porque ahora no se puede saber: Manager no abre por esto uno que ya tenía cerrado.
    ...(sinDecidir ? { sinDecidir: true } : {}),
    enPrueba,
    pruebaTermina,
    periodoTermina,
    // Estado completo de la prueba, ya derivado en servidor: la píldora del
    // panel pinta la fase y los días sin volver a calcular nada ni leer el
    // reloj del navegador (que puede ir desfasado, y con él la cuenta atrás).
    trial: { fase: trial.fase, diasRestantes: trial.diasRestantes, finaliza: trial.finaliza },
    // Founding Studio gratis: el uso, la fase y el margen, ya derivados. `null` si no lo es.
    gratis,
    // El pago anual (dos meses gratis): solo se ofrece si están los tres Price anuales.
    anual: anualDisponible(),
    // Complementos de Founding (lib/billing/entitlements.ts `ADDONS`): si los paga
    // aparte, cuáles tiene y cuáles se pueden contratar ya (con su precio en Stripe).
    complementos: {
      pagaAparte: pagaAddonsAparte(planDeFila({ ...studio, plan, subscription_status: subscriptionStatus })),
      contratados: addonsDe(planDeFila(studio)),
      disponibles: LISTA_ADDONS.filter((a) => priceIdDeAddon(a)),
    },
    // Qué planes se le ofrecen y qué cancelaría Cadena. Ausente si ya paga.
    ...(opciones !== undefined ? { opcionesDePlan: opciones } : {}),
    ...(conOferta ? { ofertaFinDeAno: true } : {}),
  });
  if (dispositivoNuevo) {
    respuesta.cookies.set(COOKIE_DISPOSITIVO, dispositivoNuevo, {
      httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 400 * 24 * 3600,
    });
  }
  return respuesta;
}
