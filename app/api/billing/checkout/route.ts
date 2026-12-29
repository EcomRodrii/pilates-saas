import { nombreFacturacion, sincronizarClienteFacturacion, recogidaDatosFacturaCheckout, protegeNombreFiscal, faltaParaFacturar, impideAbrirPago, type DatosFacturaNuevos } from '@/lib/billing/datos-facturacion-cliente';
import { nifValido } from '@/lib/nif';
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { verificarSesionStaff } from '@/lib/auth-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getSupabaseAdmin } from '@/lib/db/supabase-admin';
import { complementosALaVenta, priceIdDe, type Intervalo } from '@/lib/billing/billing';
import { modoDeClave, comprobarModoStripe } from '@/lib/billing/modo-stripe';
import { METADATA_REGIMEN } from '@/lib/billing/lectura-suscripcion';
import { PLANES, suscripcionActiva, type Plan } from '@/lib/billing/entitlements';
import { pagaPlan } from '@/lib/billing/plan-gratis';
import { planSueltoACancelarAlPasarACadena } from '@/lib/billing/cancelar-suscripcion-anterior';
import { errorInterno } from '@/lib/errores-servidor';
import { capturar } from '@/lib/analytics';
import { MENSAJE_PAGO_PENDIENTE } from '@/lib/billing/pago-pendiente';
import { claveDePlan, consultarCheckoutPrevio, leerPagosDelCliente, sesionesCerrablesSinPerder } from '@/lib/billing/checkout-saas-previo';
import { claveCheckoutLock, reclamarCheckoutLock, liberarCheckoutLock } from '@/lib/billing/checkout-lock';
import {
  decidirPlanSuelto, consultarCadenaAntesDeIndividual, checkoutsAbiertosDeLasSedes, caducarCheckouts,
  MENSAJE_SEDE_INCLUIDA_EN_CADENA, MENSAJE_PAGO_DE_CADENA_A_MEDIAS, MENSAJE_PAGO_DE_SEDE_A_MEDIAS,
} from '@/lib/billing/sede-incluida-en-cadena';
import { leerCadenaParaGratis } from '@/lib/billing/convertir-a-gratis';
import { leerRecompensaPendiente, canjearRecompensa, devolverRecompensa } from '@/lib/billing/recompensa-review-boost';
import { MENSAJE_OFERTA_ACABADA, OFERTA_FIN_DE_ANO, ofertaDelEstudio } from '@/lib/billing/oferta-fin-de-ano';

// Suscripción del ESTUDIO al SaaS (Stripe Billing). Solo la propietaria puede
// suscribir su negocio. Crea (o reutiliza) el Customer de Stripe del estudio y
// abre un Checkout en modo subscription para el plan elegido.
export async function POST(req: NextRequest) {
  const limited = await enforceRateLimit(req, 'billing-checkout', { max: 10, windowSeconds: 60 });
  if (limited) return limited;

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.startsWith('sk_test_XXXX')) {
    return NextResponse.json({ error: 'Stripe no configurado' }, { status: 503 });
  }
  // Otra puerta por la que entra dinero (alta de suscripción SaaS del
  // estudio). Mismo guardia que /api/stripe/checkout, terminal/cobrar y
  // pos-bizum: con el `.env.local` de producción copiado a una máquina, esta
  // ruta abriría un Checkout de suscripción real. Ver lib/billing/modo-stripe.ts.
  const modo = comprobarModoStripe();
  if (!modo.puedeCobrar) {
    return NextResponse.json({ error: modo.motivo }, { status: 503 });
  }
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 });

  const sesion = await verificarSesionStaff(req);
  if (!sesion) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  if (sesion.rol !== 'PROPIETARIO') {
    return NextResponse.json({ error: 'Solo el propietario puede gestionar la suscripción' }, { status: 403 });
  }

  const body = await req.json().catch(() => null) as { plan?: string; intervalo?: unknown; incrustado?: unknown; conOferta?: unknown; datosFiscales?: Partial<DatosFacturaNuevos> } | null;
  const plan = body?.plan as Plan | undefined;
  if (!plan || !PLANES.includes(plan)) {
    return NextResponse.json({ error: 'Plan no válido' }, { status: 400 });
  }
  // Sin `intervalo` es mensual (lo de siempre); solo se acepta uno de los dos.
  if (body?.intervalo !== undefined && body.intervalo !== 'mensual' && body.intervalo !== 'anual') {
    return NextResponse.json({ error: 'Periodo de facturación no válido' }, { status: 400 });
  }
  const intervalo: Intervalo = body?.intervalo === 'anual' ? 'anual' : 'mensual';
  // `incrustado`: el pago se hace dentro de la pantalla de reactivación
  // (/studio/<id>/access_account/reactivate) y no en la página de Stripe. Mismas
  // guardas, cerrojos y webhook. Solo planes de un estudio: Cadena avisa antes de
  // lo que cancela, y eso vive en /suscripcion.
  const incrustado = body?.incrustado === true;
  if (incrustado && plan === 'CADENA') {
    return NextResponse.json({ error: 'El plan Cadena se contrata desde «Ver todos los planes».' }, { status: 400 });
  }
  const price = priceIdDe(plan, intervalo);
  if (!price) {
    return NextResponse.json(
      { error: intervalo === 'anual'
        ? 'El pago anual todavía no está disponible. Elige el pago mensual o escríbenos.'
        : `Falta el price de Stripe para el plan ${plan} (STRIPE_PRICE_${plan})` },
      { status: 503 },
    );
  }
  // Lo que se compara con un Checkout ya abierto y lo que viaja en la metadata.
  const clavePlan = claveDePlan(plan, intervalo) as string;
  const regimenAddons = complementosALaVenta(intervalo);

  const { data: studio } = await admin
    .from('studios').select('id, nombre, razon_social, nif, email, cadena_id, stripe_customer_id, subscription_id, subscription_status, owner_auth_user_id, creado_en')
    .eq('id', sesion.studioId).single();
  if (!studio) return NextResponse.json({ error: 'Estudio no encontrado' }, { status: 404 });

  const stripe = new Stripe(key, { apiVersion: '2026-06-24.dahlia' });
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  // PAY-3 (62ª pasada): cerrojo de una fila por estudio, además de la clave de
  // idempotencia (que lleva un bucket de minuto a propósito, ver el comentario
  // de la migración) y de `checkoutPrevio` (que solo ve lo que Stripe YA tiene
  // creado). Cierra la rendija que ni una ni otra cierran solas: dos peticiones
  // casi simultáneas, antes de que ninguna haya llegado a crear su sesión.
  const claveLock = claveCheckoutLock('studio', studio.id);
  if (!(await reclamarCheckoutLock(admin, claveLock))) {
    return NextResponse.json(
      { error: 'Ya hay un pago en marcha para esta suscripción. Espera unos segundos y vuelve a intentarlo.' },
      { status: 409 },
    );
  }
  // Cerrojo de la CADENA, además del de la sede: el checkout de cadena y el
  // individual de una de sus sedes miran los pagos del otro antes de crear el
  // suyo (ver lib/billing/sede-incluida-en-cadena.ts), y sin un cerrojo común dos
  // peticiones a la vez desde dos sedes no se verían.
  let claveCadena: string | null = null;
  const cerrarCadena = async (cadenaId: string): Promise<NextResponse | null> => {
    const clave = claveCheckoutLock('cadena', cadenaId);
    if (!(await reclamarCheckoutLock(admin, clave))) {
      return NextResponse.json(
        { error: 'Ya hay un pago en marcha para esta suscripción. Espera unos segundos y vuelve a intentarlo.' },
        { status: 409 },
      );
    }
    claveCadena = clave;
    return null;
  };
  // Los Checkout que esta petición ha caducado: van en la clave de idempotencia del
  // pago incrustado (ver abajo).
  let caducadas: string[] = [];
  try {
    // Review Boost (ver lib/billing/recompensa-review-boost.ts): se lee aquí y se
    // canjea justo antes de crear la sesión, nunca antes de un posible 409.
    //
    // La oferta de fin de año (lib/billing/oferta-fin-de-ano.ts) va antes y EN SU LUGAR: quien
    // entra con el descuento de por vida no gasta ni suma la recompensa. Si no se puede leer, lanza:
    // no se cobra el precio entero a quien se le ha prometido el descuento.
    const oferta = await ofertaDelEstudio(admin, studio, process.env.STRIPE_CUPON_FIN_DE_ANO);
    // La pantalla ha enseñado el precio rebajado y ya no toca (acabó el plazo con la pestaña abierta, o la propietaria
    // ha pagado antes otro de sus estudios): se dice, en vez de abrir un pago por el precio entero. Quien ya paga (otra
    // pestaña con el estado de antes) no la ha perdido: sigue y recibe el «ya tienes una suscripción activa» de abajo.
    const yaPaga = pagaPlan({ subscriptionStatus: studio.subscription_status, subscriptionId: studio.subscription_id });
    if (body?.conOferta === true && !oferta && !yaPaga) {
      return NextResponse.json({ error: MENSAJE_OFERTA_ACABADA, codigo: 'oferta_acabada' }, { status: 409 });
    }
    const recompensa = oferta ? null : await leerRecompensaPendiente(admin, studio.id);
    // Abrir la pantalla de reactivación no gasta un descuento: con uno pendiente se
    // contesta `alojado` y se canjea cuando la propietaria pulse para pagar. Con la
    // oferta, igual: se termina en la página de Stripe, que enseña el precio rebajado.
    if (incrustado && (recompensa || oferta)) return NextResponse.json({ alojado: true });
    // Si no se abre el pago por los datos, una pestaña antigua que pida el nombre no debe seguir cobrando con otro.
    const cerrarPestanasViejas = async (cliente: string | null) => {
      if (!cliente) return;
      try {
        const { sesionesAbiertas } = await leerPagosDelCliente(stripe, cliente);
        await caducarCheckouts(stripe, sesionesCerrablesSinPerder(sesionesAbiertas));
      } catch (e) {
        console.error('billing/checkout: no se han podido cerrar las páginas de pago antiguas', e);
      }
    };
    let identificacionExtranjera: string | null = null;
    // Antes de un pago NUEVO de verdad (no en modo de pruebas, ni renovaciones, ni el plan gratis): sin titular y NIF no
    // se abre. Va antes de tocar Stripe y de canjear descuentos.
    // Pasar de un plan suelto a Cadena también abre una suscripción nueva.
    if ((!yaPaga || plan === 'CADENA') && modoDeClave(key) !== 'test') {
      const nuevos = body?.datosFiscales;
      const razonSocial = typeof nuevos?.razonSocial === 'string' ? nuevos.razonSocial.trim().slice(0, 120) : null;
      const nif = typeof nuevos?.nif === 'string' ? nuevos.nif.toUpperCase().replace(/[\s.\-/]/g, '').slice(0, 30) : null;
      const datos = { nombre: studio.nombre, razon_social: razonSocial ?? studio.razon_social, nif: nif ?? studio.nif };
      if (faltaParaFacturar(datos, nuevos?.noResidente === true)) {
        await cerrarPestanasViejas(studio.stripe_customer_id as string | null);
        return NextResponse.json({
          error: 'Para tu factura necesitamos tu nombre fiscal y un NIF válido.',
          codigo: 'datos_fiscales',
          datos: { razonSocial: datos.razon_social ?? '', nif: datos.nif ?? '' },
        }, { status: 409 });
      }
      if (razonSocial !== null || nif !== null) {
        // Un identificador extranjero no se guarda en `studios.nif`: Datos fiscales lo rechazaría y dejaría de poder guardarse.
        const guardaNif = nifValido(datos.nif ?? '');
        // Va a la factura tal cual la escribe: cada país tiene su formato.
        if (nuevos?.noResidente === true && !guardaNif && typeof nuevos.nif === 'string') {
          identificacionExtranjera = nuevos.nif.trim().slice(0, 30);
        }
        const guardado = await admin.from('studios')
          .update({ razon_social: datos.razon_social, ...(guardaNif ? { nif: datos.nif } : {}) }).eq('id', studio.id);
        if (guardado.error) return errorInterno('billing/checkout:guardar-fiscales', guardado.error, 'No se han podido guardar tus datos. Vuelve a intentarlo.');
        studio.razon_social = datos.razon_social;
        if (guardaNif) studio.nif = datos.nif;
      }
    }
    const sinDatosEnStripe = async (cliente: string) => {
      await cerrarPestanasViejas(cliente);
      return NextResponse.json(
        { error: 'No hemos podido preparar los datos de tu factura y no se ha abierto ningún pago. Vuelve a intentarlo o escribe a soporte@tentare.app.' },
        { status: 503 },
      );
    };
    const metadataOferta: Record<string, string> = oferta ? { oferta: OFERTA_FIN_DE_ANO.id } : {};
    // El descuento en la clave de idempotencia. La oferta no se gasta, así que elegir otro plan
    // y volver en el mismo minuto repetiría la clave y Stripe devolvería el Checkout ya caducado:
    // por eso lleva también el que se acaba de caducar (como el pago incrustado).
    const claveDescuento = () => (oferta ? `d${oferta}-${caducadas[0] ?? ''}` : `d${recompensa?.cupon ?? 'si'}`);
    // Crea la sesión con la recompensa canjeada en ese momento; si Stripe falla,
    // se devuelve. `discounts` y `allow_promotion_codes` son mutuamente
    // excluyentes en la API de Stripe.
    const crearConRecompensa = async (
      crear: (discounts: Stripe.Checkout.SessionCreateParams['discounts'] | undefined) => Promise<Stripe.Checkout.Session>,
    ): Promise<NextResponse> => {
      const canjeadaEn = recompensa ? await canjearRecompensa(admin, recompensa) : null;
      const discounts = oferta ? [{ coupon: oferta }] : recompensa && canjeadaEn ? [{ coupon: recompensa.cupon }] : undefined;
      // Una recompensa ya canjeada no se vuelve a leer: viaja con el cupón de la sesión que se ha caducado.
      const conHeredado = discounts ?? (cuponHeredado ? [{ coupon: cuponHeredado }] : undefined);
      let session: Stripe.Checkout.Session;
      try {
        session = await crear(conHeredado);
      } catch (err) {
        if (recompensa && canjeadaEn) await devolverRecompensa(admin, recompensa, canjeadaEn);
        throw err;
      }
      if (canjeadaEn) capturar(studio.id, { nombre: 'review_boost_reward_claimed', props: {} });
      capturar(studio.id, { nombre: 'suscripcion_checkout_iniciado', props: { plan, intervalo, oferta: oferta !== null } });
      return NextResponse.json(incrustado ? { clientSecret: session.client_secret } : { url: session.url });
    };
    // PAY-5: se pregunta a STRIPE, no a `studio.subscription_id` (que solo escribe
    // el webhook, minutos después). Ver lib/billing/checkout-saas-previo.ts.
    function pagoPendiente(): NextResponse {
      return NextResponse.json({ error: MENSAJE_PAGO_PENDIENTE, codigo: 'pago_pendiente' }, { status: 409 });
    }
    // Se sabe tras preparar el cliente del estudio (la rama de cadena no recoge nombre en la página de pago).
    let protegeNombre = false;
    let cuponHeredado: string | undefined;
    async function checkoutPrevio(customerId: string): Promise<NextResponse | null> {
      const previo = await consultarCheckoutPrevio(
        stripe, customerId, clavePlan, Boolean(recompensa), incrustado,
        { cupon: process.env.STRIPE_CUPON_FIN_DE_ANO?.trim() || null, toca: oferta !== null },
        protegeNombre,
      );
      caducadas = [...caducadas, ...previo.expirar];
      // Si no se deja caducar (se está pagando en otra pestaña) no se abre otra: serían dos suscripciones.
      if (!(await caducarCheckouts(stripe, previo.expirar))) {
        return NextResponse.json(
          { error: 'Tienes un pago abierto en otra pestaña. Espera unos segundos y vuelve a intentarlo.' },
          { status: 409 },
        );
      }
      if (previo.accion === 'bloquear' && previo.motivo === 'pago-pendiente') return pagoPendiente();
      if (previo.accion === 'bloquear') {
        return NextResponse.json(
          { error: 'Ya tienes una suscripción activa. Gestiónala desde Suscripción.' },
          { status: 409 },
        );
      }
      if (previo.accion === 'crear') cuponHeredado = previo.cuponHeredado;
      if (previo.accion === 'reutilizar') {
        return NextResponse.json(previo.secreto ? { clientSecret: previo.secreto } : { url: previo.url });
      }
      return null;
    }
    // Plan CADENA: una sola suscripción cubre todas las sedes de la cadena
    // (studios.cadena_id) — el customer/subscription viven en `cadenas`, no en
    // `studios`. BASE/ESTUDIO siguen 1:1 contra la propia fila de studios.
    if (plan === 'CADENA') {
      let cadenaId = studio.cadena_id as string | null;
      let cadena: { id: string; stripe_customer_id: string | null; subscription_status: string | null } | null = null;

      if (cadenaId) {
        const { data } = await admin.from('cadenas').select('id, stripe_customer_id, subscription_status').eq('id', cadenaId).maybeSingle();
        cadena = data;
      }
      if (!cadena) {
        // Primera vez que esta propietaria contrata CADENA: crea la cadena y
        // vincula el estudio actual como su primera sede. El UPDATE lleva
        // `is('cadena_id', null)` para detectar una carrera con otra petición
        // concurrente (doble clic): si no afecta a ninguna fila, alguien más
        // ganó — se borra la cadena huérfana recién creada y se usa la real.
        cadenaId = `cadena-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const { error: cadenaError } = await admin.from('cadenas').insert({
          id: cadenaId, nombre: studio.nombre, owner_auth_user_id: sesion.userId,
        });
        if (cadenaError) throw new Error(`crear cadena: ${cadenaError.message}`);
        const { data: vinculado, error: linkError } = await admin.from('studios')
          .update({ cadena_id: cadenaId }).eq('id', studio.id).is('cadena_id', null)
          .select('id').maybeSingle();
        if (linkError) throw new Error(`vincular cadena_id: ${linkError.message}`);
        if (!vinculado) {
          await admin.from('cadenas').delete().eq('id', cadenaId);
          const { data: real } = await admin.from('studios').select('cadena_id').eq('id', studio.id).single();
          cadenaId = real?.cadena_id ?? null;
          if (!cadenaId) throw new Error('No se pudo resolver la cadena tras condición de carrera');
          const { data } = await admin.from('cadenas').select('id, stripe_customer_id, subscription_status').eq('id', cadenaId).maybeSingle();
          cadena = data;
        } else {
          cadena = { id: cadenaId, stripe_customer_id: null, subscription_status: null };
        }
      }
      if (!cadena) throw new Error('No se pudo resolver la cadena');
      const cerrada = await cerrarCadena(cadena.id);
      if (cerrada) return cerrada;

      // 19ª auditoría · F-4: el guard anti-doble-suscripción vivía SOLO después
      // del `return` de esta rama, así que protegía a BASE/ESTUDIO y no a
      // CADENA — su gemela. `cadena.subscription_status` se leía dos veces y no
      // se usaba nunca. Una propietaria con CADENA ya activa que volviera a
      // pulsar "Contratar" (doble clic, caché desincronizada, replay) abría un
      // segundo Checkout de suscripción sobre el mismo customer: dos
      // suscripciones CADENA cobrando en paralelo. Mismo criterio que abajo,
      // incluido 'past_due' vía `suscripcionActiva()`.
      if (suscripcionActiva(cadena.subscription_status)) {
        return NextResponse.json(
          { error: 'Ya tienes una suscripción activa. Gestiónala desde Suscripción.' },
          { status: 409 },
        );
      }

      // Si el estudio venía de ESTUDIO/BASE con una suscripción individual viva,
      // hay que cancelarla — si no, queda cobrando en paralelo con la de cadena.
      //
      // ⚠️ Auditoría 62ª pasada (PAY-2): esto cancelaba la suscripción individual
      // AQUÍ, antes de crear el Checkout de cadena. Si la propietaria abandonaba
      // la página de pago (cerrar la pestaña, atrás del navegador, tarjeta
      // rechazada y no reintenta), se quedaba sin NINGUNA suscripción — ni la
      // vieja (cancelada) ni la nueva (nunca llegó a pagarse) — con sus rutas de
      // dinero bloqueadas hasta que volviera a intentarlo. «Cero escritura
      // optimista sin comprobar el resultado real»: cancelar algo que ya
      // funciona no puede depender de que un paso POSTERIOR tenga éxito.
      //
      // Se aplaza al webhook: solo se cancela la individual cuando Stripe
      // confirma que la de cadena existe de verdad (`actualizarSuscripcion`,
      // ESTADOS_VIVOS). El id a cancelar viaja en la metadata de la suscripción
      // nueva, que dice qué reemplaza ESTE checkout. (`studio.subscription_id`
      // no lo pisa nadie: el trigger de cadena no propaga ese campo, ver
      // lib/billing/suscripcion-desplazada-por-cadena.ts.)
      // Solo si la sede lo está pagando de verdad: ver `planSueltoACancelarAlPasarACadena`.
      const cancelarAlConfirmar = planSueltoACancelarAlPasarACadena(studio);

      let customerId = cadena.stripe_customer_id;
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: studio.email ?? undefined,
          name: nombreFacturacion(studio),
          metadata: { cadenaId: cadena.id },
        });
        customerId = customer.id;
        const guardado = await admin.from('cadenas').update({ stripe_customer_id: customerId }).eq('id', cadena.id);
        if (guardado.error) return errorInterno('billing/checkout:guardar-cliente-cadena', guardado.error, 'No se ha podido preparar el pago. Vuelve a intentarlo.');
      }

      // El plan Cadena no recoge datos en la página de pago: la factura sale con lo que haya en su cliente.
      if (studio.razon_social?.trim()) {
        const syncCadena = await sincronizarClienteFacturacion(stripe, customerId,
          identificacionExtranjera ? { ...studio, nif: null, identificacion_extranjera: identificacionExtranjera } : studio);
        if (syncCadena.errores.length) console.error('billing/checkout: datos de facturación de la cadena no sincronizados', syncCadena.errores);
        if (impideAbrirPago(syncCadena.errores, studio)) return await sinDatosEnStripe(customerId);
      }

      // Y al revés que en la rama individual: un Checkout de plan individual que
      // siga abierto en alguna de sus sedes se caduca antes de abrir el de la
      // cadena, para que no queden dos formas de pagar lo mismo. Si alguno no se
      // deja caducar (lo normal: se acaba de pagar), no se abre este.
      const deLasSedes = await checkoutsAbiertosDeLasSedes(admin, stripe, cadena.id, customerId);
      if (!deLasSedes) return pagoPendiente();
      caducadas = deLasSedes;
      if (!(await caducarCheckouts(stripe, deLasSedes))) {
        return NextResponse.json({ error: MENSAJE_PAGO_DE_SEDE_A_MEDIAS }, { status: 409 });
      }

      const yaHay = await checkoutPrevio(customerId);
      if (yaHay) return yaHay;

      const idCadena = cadena.id;
      const customerCadena = customerId;
      return await crearConRecompensa(discounts => stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: customerCadena,
        line_items: [{ price, quantity: 1 }],
        // Sin `trial_period_days`: la prueba gratuita ya se ha disfrutado
        // ANTES de llegar aquí (7 días locales, sin tarjeta, desde que se creó
        // el estudio — ver lib/billing/trial.ts). Añadirla otra vez aquí sería
        // regalar una segunda prueba a quien acaba de terminar la primera.
        subscription_data: {
          // PAY-2: leído por el webhook para cancelar la individual SOLO cuando
          // esta suscripción de cadena está confirmada — nunca antes.
          metadata: { cadenaId: idCadena, plan, intervalo, ...metadataOferta, ...(cancelarAlConfirmar ? { cancelarSuscripcionAnterior: cancelarAlConfirmar } : {}) },
        },
        metadata: { cadenaId: idCadena, plan, intervalo },
        success_url: `${appUrl}/suscripcion?suscripcion=ok`,
        cancel_url: `${appUrl}/suscripcion?suscripcion=cancel`,
        locale: 'es',
        ...(discounts ? { discounts } : { allow_promotion_codes: true }),
      }, {
        // Auditoría 23ª pasada, P-2: sin esto, dos pestañas (o un doble clic
        // con la caché del panel desincronizada) entraban ANTES de que
        // ninguna hubiera guardado `subscription_id` — el guard de
        // "ya está activa" de arriba lee ESE campo, así que las dos lo
        // pasaban y `checkout.sessions.create` creaba dos Checkout Sessions
        // reales sobre el MISMO customer. Con la misma clave, Stripe
        // devuelve la sesión que ya creó la primera en vez de abrir una
        // segunda. Ventana de 1 minuto (mismo criterio que
        // `claveCheckoutPlanModoA`): un reintento minutos después, con la
        // suscripción anterior ya cancelada, sigue pudiendo contratar.
        // ⚠️ Auditoría 2026-09-25 (PAY-5-cadena): la clave no distinguía el descuento y
        // este se decide canjeando `review_boost_recompensas` con un CAS. La
        // primera petición canjea y crea la sesión CON `discounts`; una segunda del
        // mismo minuto ya no encuentra la recompensa, manda `allow_promotion_codes` con
        // la MISMA clave y parámetros distintos, Stripe la rechaza (500) y la propietaria
        // ha perdido el descuento. Mismo discriminante que la rama BASE/ESTUDIO.
        idempotencyKey: `billing-checkout-cadena-${idCadena}-${clavePlan}-${discounts ? claveDescuento() : 'sin'}-${Math.floor(Date.now() / 60000)}`,
      }));
    }

    // No crear una segunda suscripción en paralelo: el control de "ya está
    // activo" antes vivía solo en la UI (el botón de contratar se ocultaba si
    // ya había plan). Una llamada directa a este endpoint (bug de frontend,
    // doble clic con caché desincronizada, replay) creaba un segundo
    // checkout.sessions.create sobre el MISMO customer — doble suscripción,
    // doble cobro real. Se comprueba en servidor, no solo en cliente.
    //
    // `pagaPlan()` (no una comparación manual): incluye 'past_due' a propósito
    // — Stripe sigue reintentando el cobro, la suscripción sigue viva. Y NO
    // cuenta 'gratis' (Founding Studio gratis da acceso pero no es una
    // suscripción): un estudio gratis con el `subscription_id` de una vieja ya
    // cancelada tiene que poder pagar Estudio.
    if (studio.subscription_id && pagaPlan({ subscriptionStatus: studio.subscription_status, subscriptionId: studio.subscription_id })) {
      return NextResponse.json(
        { error: 'Ya tienes una suscripción activa. Gestiónala desde Suscripción.' },
        { status: 409 },
      );
    }

    // Plan individual para una sede de cadena (`decidirPlanSuelto`, ver
    // lib/billing/sede-incluida-en-cadena.ts). Va antes de crear el cliente de la sede:
    // · Si la cadena ya paga, sería un segundo cobro por lo mismo, y el guard de
    //   arriba no lo ve (la sede hereda el estado de la cadena, no su
    //   `subscription_id`).
    // · Si no paga, solo la sede PRINCIPAL (la más antigua, la que elige
    //   `leerCadenaParaGratis`) puede contratar un plan suelto; las demás se
    //   reabren contratando Cadena (decisión del fundador, 15-oct-2026).
    // Se mira la BD y también a Stripe, porque el webhook tarda; un Checkout de
    // cadena abierto se caduca (puede estar abandonado) y, si no se deja, no se
    // abre este.
    if (studio.cadena_id) {
      const cerrada = await cerrarCadena(studio.cadena_id as string);
      if (cerrada) return cerrada;
      const cadena = await leerCadenaParaGratis(admin, studio);
      const decision = decidirPlanSuelto(cadena && { estado: cadena.subscriptionStatus, esPrincipal: cadena.esPrincipal });
      if (decision.accion === 'bloquear') return NextResponse.json({ error: decision.mensaje }, { status: 409 });
      // Si la sede comparte cliente con la cadena (las migradas en 0066), ya lo
      // mira `checkoutPrevio` de abajo, que además puede reutilizar su Checkout.
      if (cadena?.stripeCustomerId && cadena.stripeCustomerId !== studio.stripe_customer_id) {
        const enStripe = await consultarCadenaAntesDeIndividual(stripe, cadena.stripeCustomerId);
        if (enStripe.accion === 'bloquear') {
          if (enStripe.pendiente) return pagoPendiente();
          return NextResponse.json({ error: MENSAJE_SEDE_INCLUIDA_EN_CADENA }, { status: 409 });
        }
        caducadas = enStripe.expirar;
        if (!(await caducarCheckouts(stripe, enStripe.expirar))) {
          return NextResponse.json({ error: MENSAJE_PAGO_DE_CADENA_A_MEDIAS }, { status: 409 });
        }
      }
    }

    // Customer del estudio (se crea una vez y se guarda).
    let customerId = studio.stripe_customer_id as string | null;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: studio.email ?? undefined,
        name: nombreFacturacion(studio),
        metadata: { studioId: studio.id },
      });
      customerId = customer.id;
      const guardado = await admin.from('studios').update({ stripe_customer_id: customerId }).eq('id', studio.id);
      // Sin el cliente guardado, el siguiente intento crearía otro y no vería lo que este deje abierto.
      if (guardado.error) return errorInterno('billing/checkout:guardar-cliente', guardado.error, 'No se ha podido preparar el pago. Vuelve a intentarlo.');
    }

    // La factura de Stripe sale con el nombre y NIF del cliente: se ponen los de
    // Configuración → Datos fiscales (antes, solo el nombre comercial). Mejor
    // esfuerzo: si Stripe lo rechaza se registra y el pago sigue adelante.
    // Aparte y sin mirar el error: si la columna aún no existe, el pago no se cae y la preferencia no se toca.
    const { data: preferencia } = await admin.from('studios').select('factura_muestra_nombre_comercial').eq('id', studio.id).maybeSingle();
    const sync = await sincronizarClienteFacturacion(stripe, customerId, {
      ...studio, ...preferencia, ...(identificacionExtranjera ? { nif: null, identificacion_extranjera: identificacionExtranjera } : {}),
    });
    if (sync.errores.length) console.error('billing/checkout: datos de facturación no sincronizados', sync.errores);

    if (studio.razon_social?.trim() && impideAbrirPago(sync.errores, studio)) return await sinDatosEnStripe(customerId);
    protegeNombre = protegeNombreFiscal(studio);
    const yaHay = await checkoutPrevio(customerId);
    if (yaHay) return yaHay;

    const customerSede = customerId;
    return await crearConRecompensa(discounts => stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerSede,
      line_items: [{ price, quantity: 1 }],
      // Vincula la suscripción al estudio y al plan (lo lee el webhook).
      //
      // ⚠️ Ya NO se pide `trial_period_days`. La prueba gratuita dejó de vivir
      // en Stripe: son 7 días locales y sin tarjeta que arrancan al crear el
      // estudio (lib/billing/trial.ts). Quien llega hasta aquí es porque
      // decidió pagar —durante su prueba o después de agotarla—, así que este
      // Checkout cobra desde el primer periodo.
      // `regimen`: desde el 19-oct-2026, quien paga Founding por aquí lleva los
      // complementos aparte (lib/billing/entitlements.ts `ADDONS`). El webhook
      // lo pasa a `studios.regimen_addons`; las suscripciones de antes no lo
      // traen y conservan el Founding completo.
      subscription_data: {
        metadata: { studioId: studio.id, plan, intervalo, ...metadataOferta, ...(regimenAddons ? METADATA_REGIMEN : {}) },
      },
      metadata: { studioId: studio.id, plan, intervalo, ...(regimenAddons ? METADATA_REGIMEN : {}) },
      ...(incrustado
        // Solo tarjeta (con ella van Apple Pay y Google Pay): la pantalla copia la de Shopify, sin lista de métodos.
        // En la página de Stripe siguen todos los de la cuenta.
        ? { ui_mode: 'elements' as const, payment_method_types: ['card' as const], return_url: `${appUrl}/suscripcion?suscripcion=ok` }
        // En la página de Stripe, quien paga puede indicar empresa y NIF, y se guardan en el cliente.
        : { success_url: `${appUrl}/suscripcion?suscripcion=ok`, cancel_url: `${appUrl}/suscripcion?suscripcion=cancel`, ...recogidaDatosFacturaCheckout(studio) }),
      locale: 'es',
      // La pantalla incrustada no tiene casilla de código: se canjea en la página de Stripe.
      ...(discounts ? { discounts } : incrustado ? {} : { allow_promotion_codes: true }),
    }, {
      // Auditoría 23ª pasada, P-2: mismo criterio que la rama CADENA de
      // arriba — sin esto, dos pestañas o un doble clic entraban ANTES de
      // que ninguna hubiera guardado `subscription_id`, y las dos creaban
      // una Checkout Session real sobre el MISMO customer.
      // ⚠️ Auditoría 2026-09-24 (PAY-5, gemelo del SaaS): la clave identificaba
      // (estudio, plan, minuto) pero NO el descuento, y el descuento se decide
      // canjeando `review_boost_recompensas` con un CAS.
      // La primera petición canjea y crea la sesión CON `discounts`; una segunda
      // del mismo minuto (doble clic, dos pestañas) ya no encuentra la
      // recompensa sin canjear, manda `allow_promotion_codes: true` con la MISMA
      // clave y parámetros distintos, Stripe la rechaza y la propietaria recibe
      // un 500 «No se pudo iniciar la suscripción». Es exactamente el bug que
      // PAY-3 acaba de cerrar en el checkout de socias, en su gemelo del SaaS.
      // Incrustado: otros parámetros, otra clave. Y lleva la sesión que se acaba de
      // caducar: sin ella, volver en el mismo minuto devolvería de la caché de Stripe
      // un Checkout que ya no sirve.
      idempotencyKey: `billing-checkout-${studio.id}-${clavePlan}-${discounts ? claveDescuento() : 'sin'}-${Math.floor(Date.now() / 60000)}${incrustado ? `-dentro-${caducadas[0] ?? ''}` : protegeNombre && caducadas[0] ? `-tras-${caducadas[0]}` : ''}`,
    }));
  } catch (err) {
    return errorInterno('billing/checkout:POST', err, 'No se pudo iniciar la suscripción. Inténtalo de nuevo más tarde.');
  } finally {
    // Best-effort: si falla, el cerrojo expira solo a los 30 s (ver la migración).
    if (claveCadena) await liberarCheckoutLock(admin, claveCadena);
    await liberarCheckoutLock(admin, claveLock);
  }
}
