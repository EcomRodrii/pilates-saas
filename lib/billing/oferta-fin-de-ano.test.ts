import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CONDICIONES_OFERTA, cuponOferta, eurosConOferta, OFERTA_FIN_DE_ANO, ofertaDelEstudio, precioConOferta,
} from './oferta-fin-de-ano.ts';
import { decidirCheckoutPrevio } from './checkout-saas-previo.ts';
import { leerSuscripcion } from './mi-suscripcion/operaciones.ts';
import { PLAN_INFO } from './entitlements.ts';

const EN_PLAZO = new Date('2026-12-28T10:00:00Z');
const CUPON = 'cupon_fin_de_ano';
/** De antes de la oferta: solo la tiene si contrata en plazo. */
const NUEVO = { subscription_id: null, owner_auth_user_id: 'u-1', creado_en: '2026-11-02T10:00:00+00:00' };

function adminFalso(filas: { studios?: unknown[]; cadenas?: unknown[]; anteriores?: unknown[]; error?: string }) {
  const consultas: string[] = [];
  const admin = {
    from(tabla: 'studios' | 'cadenas') {
      const pasos: string[] = [tabla];
      let clave: 'studios' | 'cadenas' | 'anteriores' = tabla;
      const q = {
        select() { return q; },
        eq(c: string, v: string) { pasos.push(`${c}=${v}`); return q; },
        not(c: string, op: string, v: unknown) { pasos.push(`${c} not ${op} ${v}`); return q; },
        lt(c: string, v: string) { pasos.push(`${c}<${v}`); clave = 'anteriores'; return q; },
        limit() {
          consultas.push(pasos.join(' '));
          return Promise.resolve(filas.error ? { data: null, error: { message: filas.error } } : { data: filas[clave] ?? [], error: null });
        },
      };
      return q;
    },
  };
  return { admin: admin as never, consultas };
}

test('sin cupón configurado no hay oferta; acaba a las 00:00 del 7 de enero en Madrid', () => {
  assert.equal(cuponOferta(undefined, EN_PLAZO), null);
  assert.equal(cuponOferta('  ', EN_PLAZO), null);
  assert.equal(cuponOferta(CUPON, new Date('2027-01-06T22:59:59Z')), CUPON, 'las 23:59:59 del 6 en Madrid');
  assert.equal(cuponOferta(CUPON, new Date('2027-01-06T23:00:00Z')), null, 'las 00:00 del 7 en Madrid');
});

test('le toca a quien no ha pagado nunca, mirando también sus otros estudios y su cadena', async () => {
  const { admin, consultas } = adminFalso({});
  assert.equal(await ofertaDelEstudio(admin, NUEVO, CUPON, EN_PLAZO), CUPON);
  assert.deepEqual(consultas.sort(), [
    'cadenas owner_auth_user_id=u-1 subscription_id not is null',
    'studios owner_auth_user_id=u-1 subscription_id not is null',
  ]);
});

test('no le toca a quien ya ha pagado: ni con este estudio, ni con otro suyo, ni con su cadena', async () => {
  assert.equal(await ofertaDelEstudio(adminFalso({}).admin, { ...NUEVO, subscription_id: 'sub_vieja' }, CUPON, EN_PLAZO), null);
  assert.equal(await ofertaDelEstudio(adminFalso({ studios: [{ id: 'otro' }] }).admin, NUEVO, CUPON, EN_PLAZO), null);
  assert.equal(await ofertaDelEstudio(adminFalso({ cadenas: [{ id: 'c' }] }).admin, NUEVO, CUPON, EN_PLAZO), null);
  assert.equal(await ofertaDelEstudio(adminFalso({}).admin, { ...NUEVO, owner_auth_user_id: null }, CUPON, EN_PLAZO), null);
});

test('fuera de plazo o sin configurar no lee nada; si la lectura falla, LANZA (no se cobra entero en silencio)', async () => {
  const { admin, consultas } = adminFalso({});
  assert.equal(await ofertaDelEstudio(admin, NUEVO, undefined, EN_PLAZO), null);
  assert.equal(await ofertaDelEstudio(admin, NUEVO, CUPON, new Date('2027-01-08T00:00:00Z')), null);
  assert.deepEqual(consultas, []);
  await assert.rejects(ofertaDelEstudio(adminFalso({ error: 'timeout' }).admin, NUEVO, CUPON, EN_PLAZO), /timeout/);
});

test('quien abre su cuenta durante la oferta la conserva aunque pague meses después; el resto, no', async () => {
  const EN_MARZO = new Date('2027-03-15T10:00:00Z');
  const alta = async (creado_en: string | null, extra: object = {}, filas: Parameters<typeof adminFalso>[0] = {}) =>
    ofertaDelEstudio(adminFalso(filas).admin, { ...NUEVO, creado_en, ...extra }, CUPON, EN_MARZO);
  assert.equal(await alta('2026-12-23T23:00:00+00:00'), CUPON, 'las 00:00 del 24 de diciembre en Madrid');
  assert.equal(await alta('2027-01-06T22:59:59.999+00:00'), CUPON, 'el último instante del 6 de enero en Madrid');
  assert.equal(await alta('2027-01-07T08:30:00.123456+00:00'), CUPON, 'registrada el 6 por la noche, correo confirmado el 7');
  assert.equal(await alta('2026-12-23T22:59:59+00:00'), null, 'un segundo antes de empezar');
  assert.equal(await alta('2027-01-07T23:00:00+00:00'), null, 'las 00:00 del 8 de enero');
  assert.equal(await alta(null), null, 'sin fecha');
  assert.equal(await alta('no es una fecha'), null);
  // Ni para un estudio más (o una sede) de quien ya tenía cuenta antes de la oferta. En plazo sí: ahí basta con contratar.
  assert.equal(await alta('2026-12-28T10:00:00+00:00', {}, { anteriores: [{ id: 'de-octubre' }] }), null);
  assert.equal(await ofertaDelEstudio(adminFalso({ anteriores: [{ id: 'de-octubre' }] }).admin, NUEVO, CUPON, EN_PLAZO), CUPON);
  const fuera = adminFalso({});
  await ofertaDelEstudio(fuera.admin, { ...NUEVO, creado_en: '2026-12-28T10:00:00+00:00' }, CUPON, EN_MARZO);
  assert.ok(fuera.consultas.includes('studios owner_auth_user_id=u-1 creado_en<2026-12-23T23:00:00.000Z'));
  // Lo guardado no es para quien ya ha pagado, ni existe sin cupón.
  assert.equal(await alta('2026-12-28T10:00:00+00:00', { subscription_id: 'sub_vieja' }), null);
  assert.equal(await alta('2026-12-28T10:00:00+00:00', {}, { studios: [{ id: 'otro' }] }), null);
  assert.equal(await ofertaDelEstudio(adminFalso({}).admin, { ...NUEVO, creado_en: '2026-12-28T10:00:00+00:00' }, '  ', EN_MARZO), null);
  await assert.rejects(alta('2026-12-28T10:00:00+00:00', {}, { error: 'timeout' }), /timeout/);
  // Lo que se le dice es lo que se hace.
  assert.ok(CONDICIONES_OFERTA.includes(`Si abres tu cuenta entre el ${OFERTA_FIN_DE_ANO.desde} de 2026 y ese día, lo conservas`));
  // La pantalla también tiene que leer la fecha (el pago, en el test del Checkout): sin ella, nadie la conservaría.
  assert.match(readFileSync(new URL('../../app/api/billing/status/route.ts', import.meta.url), 'utf8'), /owner_auth_user_id, creado_en,/);
});

test('las cifras que se enseñan son las que cobra Stripe', () => {
  assert.equal(precioConOferta(PLAN_INFO.BASE.precioMes), 24.65);
  assert.equal(eurosConOferta(PLAN_INFO.BASE.precioMes), '24,65');
  assert.equal(eurosConOferta(PLAN_INFO.ESTUDIO.precioMes), '67,15');
  assert.equal(eurosConOferta(790), '671,50');
  assert.equal(eurosConOferta(2490), '2.116,50');
  assert.match(CONDICIONES_OFERTA, new RegExp(`${OFERTA_FIN_DE_ANO.porcentaje} %`));
});

test('con la oferta solo se reutiliza un Checkout que ya lleve ese cupón; los demás se caducan', () => {
  const base = { plan: 'ESTUDIO', suscripciones: [], hayDescuentoNuevo: false, oferta: { cupon: CUPON, toca: true } };
  const s = (id: string, cupon?: string) => ({ id, url: `https://pago/${id}`, plan: 'ESTUDIO', conDescuento: Boolean(cupon), cupon });
  assert.deepEqual(decidirCheckoutPrevio({ ...base, sesionesAbiertas: [s('sin')] }), { accion: 'crear', expirar: ['sin'] });
  assert.deepEqual(decidirCheckoutPrevio({ ...base, sesionesAbiertas: [s('rb', 'review_boost')] }), { accion: 'crear', expirar: ['rb'] });
  assert.deepEqual(
    decidirCheckoutPrevio({ ...base, sesionesAbiertas: [s('sin'), s('si', CUPON)] }),
    { accion: 'reutilizar', url: 'https://pago/si', expirar: ['sin'] },
  );
});

test('⚠️ si la oferta ya no le toca, un Checkout abierto con ese cupón no se reutiliza; los de Review Boost, sí', () => {
  const base = { plan: 'ESTUDIO', suscripciones: [], hayDescuentoNuevo: false, oferta: { cupon: CUPON, toca: false } };
  const s = (id: string, cupon?: string) => ({ id, url: `https://pago/${id}`, plan: 'ESTUDIO', conDescuento: Boolean(cupon), cupon });
  assert.deepEqual(decidirCheckoutPrevio({ ...base, sesionesAbiertas: [s('viejo', CUPON)] }), { accion: 'crear', expirar: ['viejo'] });
  assert.deepEqual(decidirCheckoutPrevio({ ...base, sesionesAbiertas: [s('rb', 'review_boost')] }), { accion: 'reutilizar', url: 'https://pago/rb', expirar: [] });
  // Sin oferta configurada, como siempre.
  assert.deepEqual(
    decidirCheckoutPrevio({ ...base, oferta: { cupon: null, toca: false }, sesionesAbiertas: [s('a')] }),
    { accion: 'reutilizar', url: 'https://pago/a', expirar: [] },
  );
});

test('la fecha que se dice es la que se aplica: Reyes entra entero y a las 00:00 del día siguiente se acaba', () => {
  const dia = (ms: number) => new Date(ms).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' });
  assert.equal(dia(OFERTA_FIN_DE_ANO.desdeMs), OFERTA_FIN_DE_ANO.desde);
  assert.equal(dia(OFERTA_FIN_DE_ANO.desdeMs - 1), '23 de diciembre');
  assert.equal(dia(OFERTA_FIN_DE_ANO.finMs - 1), OFERTA_FIN_DE_ANO.hasta);
  assert.equal(dia(OFERTA_FIN_DE_ANO.finMs), '7 de enero');
  assert.equal(cuponOferta(CUPON, new Date('2027-01-06T23:59:59+01:00')), CUPON);
  assert.equal(cuponOferta(CUPON, new Date('2027-01-07T00:00:00+01:00')), null);
  assert.ok(CONDICIONES_OFERTA.includes(`${OFERTA_FIN_DE_ANO.hasta} de 2027 incluido`));
});

test('⚠️ quien vio el precio rebajado nunca acaba pagando el entero sin que se le diga', () => {
  const leer = (r: string) => readFileSync(new URL(`../../${r}`, import.meta.url), 'utf8');
  const ruta = leer('app/api/billing/checkout/route.ts');
  assert.match(ruta, /if \(body\?\.conOferta === true && !oferta && !yaPaga\) \{\s*return NextResponse\.json\(\{ error: MENSAJE_OFERTA_ACABADA, codigo: 'oferta_acabada' \}, \{ status: 409 \}\)/);
  // Las cuatro entradas al pago dicen qué precio han enseñado.
  assert.ok(leer('components/billing/suscripcion-vista.tsx').includes('estado?.ofertaFinDeAno === true, datosFiscales);'));
  assert.ok(leer('components/billing/felicidades-crecimiento.tsx').includes("iniciarSuscripcion('BASE', 'mensual', conOferta, datosFiscales)"));
  const pago = leer('components/billing/reactivar/pago-reactivar.tsx');
  assert.ok(pago.includes('prepararPagoIncrustado(plan, oferta, datosFiscales)') && pago.includes("iniciarSuscripcion(plan, 'mensual', oferta, datosFiscales)"));
  // Y las condiciones se leen también en la de «¡Felicidades!».
  assert.ok(leer('components/billing/felicidades-crecimiento.tsx').includes('<AvisoOferta'));
});

test('«Mi suscripción» enseña lo que se paga de verdad con un descuento para siempre', () => {
  const cupon = (extra: object) => [{ source: { coupon: { duration: 'forever', percent_off: 20, ...extra } } }];
  const sub = {
    status: 'active',
    items: { data: [
      { id: 'si_1', price: { id: 'p1', product: 'prod_plan', unit_amount: 2900 } },
      { id: 'si_2', price: { id: 'p2', product: 'prod_complemento', unit_amount: 1000 } },
    ] },
  };
  assert.equal(leerSuscripcion(sub).importePeriodoCents, 3900);
  assert.equal(leerSuscripcion({ ...sub, discounts: ['di_1'] }).importePeriodoCents, 3900, 'sin expandir no se inventa nada');
  assert.equal(leerSuscripcion({ ...sub, discounts: cupon({ applies_to: { products: ['prod_plan'] } }) }).importePeriodoCents, 3320);
  assert.equal(leerSuscripcion({ ...sub, discounts: cupon({}) }).importePeriodoCents, 3120);
  // El porcentaje del plan, para que «Complementos» diga los totales de verdad.
  assert.equal(leerSuscripcion(sub).rebajaPlanPct, 0);
  assert.equal(leerSuscripcion({ ...sub, discounts: cupon({ applies_to: { products: ['prod_plan'] } }) }).rebajaPlanPct, 20);
  assert.equal(leerSuscripcion({ ...sub, discounts: cupon({ applies_to: { products: ['prod_complemento'] } }) }).rebajaPlanPct, 0);
  assert.equal(leerSuscripcion({ ...sub, discounts: cupon({ duration: 'once' }) }).importePeriodoCents, 3900, 'el de una vez no cambia la cuota');
});

test('⚠️ el Checkout decide la oferta antes que Review Boost y nunca suma las dos', () => {
  const ruta = readFileSync(new URL('../../app/api/billing/checkout/route.ts', import.meta.url), 'utf8');
  const pos = (t: string) => { const i = ruta.indexOf(t); assert.ok(i >= 0, `falta «${t}»`); return i; };
  assert.ok(pos('const oferta = await ofertaDelEstudio(admin, studio, process.env.STRIPE_CUPON_FIN_DE_ANO);')
    < pos('const recompensa = oferta ? null : await leerRecompensaPendiente(admin, studio.id);'));
  assert.ok(ruta.includes('const discounts = oferta ? [{ coupon: oferta }] : recompensa && canjeadaEn ? [{ coupon: recompensa.cupon }] : undefined;'));
  assert.equal(ruta.split('...metadataOferta').length - 1, 2, 'queda escrita en la suscripción, en las dos ramas');
  assert.equal(ruta.split('...(discounts ? { discounts } :').length - 1, 2, 'con descuento no se admite además un código');
  assert.match(ruta, /subscription_status, owner_auth_user_id, creado_en'\)/);
});

test('⚠️ la web solo la anuncia si el cupón está configurado, y las condiciones se leen antes de pagar', () => {
  const franja = readFileSync(new URL('../../components/web/FranjaOferta.tsx', import.meta.url), 'utf8');
  assert.match(franja, /if \(!cuponOferta\(process\.env\.STRIPE_CUPON_FIN_DE_ANO\)\) return null;/);
  const vista = readFileSync(new URL('../../components/billing/suscripcion-vista.tsx', import.meta.url), 'utf8');
  assert.equal(vista.split('<AvisoOferta').length - 1, 1, 'en la elección de plan');
  // Desde el plan gratis («Cambia de plan»): las condiciones, antes de las tarjetas con sus botones, en la página y en la hoja.
  const hoja = readFileSync(new URL('../../components/billing/cambiar-plan.tsx', import.meta.url), 'utf8');
  assert.match(hoja, /\{CONDICIONES_OFERTA\}/);
  assert.equal(hoja.match(/<Condiciones o=\{o\} \/>[\s\S]*?<TarjetaPlan /g)?.length, 2);
  assert.match(readFileSync(new URL('../../components/billing/aviso-oferta.tsx', import.meta.url), 'utf8'), /\{CONDICIONES_OFERTA\}/);
});
