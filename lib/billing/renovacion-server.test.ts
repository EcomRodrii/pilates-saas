import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aplicarRenovacionServidor, type EfectosRenovacion } from './renovacion-server.ts';

// El snapshot de la entrega es lo único que permitirá, cuando se devuelva el
// dinero, saber QUÉ habría que deshacer: `suscripciones` no tiene `updated_at`,
// ni triggers, ni histórico de sesiones.
//
// Lo que estos tests fijan, y que no se puede inferir de ningún otro sitio:
//  · `aplicada: false` cuando se evaluó y NO cambió nada — distinto de "no lo
//    sé", que es la ausencia de columna y aquí no se produce nunca.
//  · el DESPUÉS, no solo el antes: es lo que después permitirá detectar que
//    alguien tocó la suscripción entre la entrega y la devolución.

type Fila = Record<string, unknown>;

/** Supabase de mentira: sirve la suscripción y el plan, y guarda los updates.
 *  `rpcSaldo` es lo que devuelve `renovar_bono_idempotente`: el saldo nuevo, o
 *  null cuando este recibo ya había entregado (reintento). */
function fakeAdmin(opts: {
  sus: Fila; plan: Fila; rpcSaldo?: number | null; recibo?: Fila; rpcError?: string; errorAlExtender?: string;
  /** Estado real de la cuota en la base al escribir (por defecto, el leído). Lista: uno por intento. */
  estadosAlEscribir?: Array<string | null>;
  /** Vencimiento real en la base al escribir (por defecto, el leído). Lista: uno por intento. */
  finesAlEscribir?: Array<string | null>;
  /** Errores de lectura de la base, por tabla; `relectura` es la segunda lectura de la cuota. */
  errores?: { recibos?: string; suscripciones?: string; planes_tarifa?: string; studios?: string; relectura?: string };
  /** La relectura no encuentra la cuota (se borró mientras se cobraba). */
  relecturaVacia?: boolean;
  /** La RPC responde que este recibo ya decidió su entrega (otra llamada llegó antes). */
  yaDecidido?: boolean;
  /** La RPC del bono devolvió null SIN haber entregado nunca (cuota borrada, sin sesiones). */
  bonoSinEntregar?: boolean;
  /** La RPC mensual encuentra el recibo ya no cobrado (devuelto a la vez). */
  noCobrado?: boolean;
}) {
  const updates: Record<string, Fila[]> = { recibos: [], suscripciones: [] };
  const rpcs: Array<{ nombre: string; args: Fila }> = [];
  /** Marcas de «entrega pendiente» escritas en el recibo (aparte del snapshot). */
  const marcas: Fila[] = [];
  const filtrosEstado: Array<string | null> = [];
  const filtrosFin: Array<string | null> = [];
  let escrituras = 0;
  let lecturasCuota = 0;
  const en = (lista: Array<string | null> | undefined, porDefecto: unknown, i: number) =>
    (lista ? lista[Math.min(Math.max(i, 0), lista.length - 1)] : (porDefecto ?? null)) as string | null;
  // Lo que hay en la base en la escritura en curso, y lo que ve una relectura (lo de la última).
  const estadoReal = () => en(opts.estadosAlEscribir, opts.sus.estado, escrituras);
  const finReal = () => en(opts.finesAlEscribir, opts.sus.fecha_fin, escrituras);
  const visto = () => ({ estado: en(opts.estadosAlEscribir, opts.sus.estado, escrituras - 1), fecha_fin: en(opts.finesAlEscribir, opts.sus.fecha_fin, escrituras - 1) });
  const err = (m?: string) => (m ? { message: m } : null);
  const api = {
    rpc(nombre: string, args: Fila) {
      // Los créditos (`seguirCreditosAlRecibo`, por defecto) van aparte: sus
      // tests los inyectan. Aquí solo interesa la recarga del bono.
      if (nombre === 'sincronizar_creditos_renovacion' || nombre === 'sincronizar_creditos_compra') return Promise.resolve({ data: [], error: null });
      rpcs.push({ nombre, args });
      if (nombre === 'extender_cuota_por_recibo') {
        // Espejo de la RPC: compara estado y vencimiento leídos con los reales y, si
        // coinciden, extiende y escribe el snapshot en la misma transacción.
        if (opts.errorAlExtender) return Promise.resolve({ data: null, error: { message: opts.errorAlExtender } });
        if (opts.yaDecidido) return Promise.resolve({ data: { resultado: 'YA_DECIDIDO', aplicada: true }, error: null });
        if (opts.noCobrado) return Promise.resolve({ data: { resultado: 'NO_COBRADO', estado_recibo: 'DEVUELTO' }, error: null });
        const coincide = args.p_estado_leido === estadoReal() && args.p_fin_leido === finReal();
        filtrosEstado.push(args.p_estado_leido as string | null);
        filtrosFin.push(args.p_fin_leido as string | null);
        const real = estadoReal();
        escrituras++;
        if (!coincide) return Promise.resolve({ data: { resultado: 'CAMBIO' }, error: null });
        const estado = real === 'PAUSADA' ? 'PAUSADA' : 'ACTIVA';
        updates.suscripciones.push({ fecha_fin: args.p_fin_nuevo, estado, baja_al_vencer: false });
        updates.recibos.push({
          entrega_tipo: 'MENSUAL', entrega_aplicada: true,
          entrega_fecha_fin_antes: args.p_fin_leido, entrega_fecha_fin_despues: args.p_fin_nuevo,
          entrega_estado_antes: args.p_estado_leido, entrega_pendiente_desde: null,
        });
        return Promise.resolve({ data: { resultado: 'APLICADA', estado }, error: null });
      }
      if (opts.rpcError) return Promise.resolve({ data: null, error: { message: opts.rpcError } });
      // La RPC recarga la suscripción por dentro, así que se refleja aquí para
      // que el test siga midiendo "¿se tocó la suscripción?".
      if (opts.rpcSaldo != null) updates.suscripciones.push({ sesiones_restantes: opts.rpcSaldo });
      return Promise.resolve({ data: opts.rpcSaldo ?? null, error: null });
    },
    from(tabla: string) {
      return {
        select() { return this; },
        eq() { return this; },
        is() { return this; },
        maybeSingle() {
          if (tabla === 'recibos') {
            const base = opts.recibo ?? { suscripcion_id: 'sus-1', es_renovacion: true };
            // Tras una recarga del bono que devolvió null, la marca del recibo dice si ya había entregado.
            const bonoLlamado = rpcs.some(x => x.nombre === 'renovar_bono_idempotente');
            const fila = bonoLlamado ? { ...base, entrega_aplicada: !opts.bonoSinEntregar } : base;
            return Promise.resolve({ data: opts.errores?.recibos ? null : fila, error: err(opts.errores?.recibos) });
          }
          if (tabla === 'suscripciones') {
            // La primera lectura es la de la renovación; las siguientes, relecturas.
            const primera = lecturasCuota++ === 0;
            if (primera) return Promise.resolve({ data: opts.errores?.suscripciones ? null : opts.sus, error: err(opts.errores?.suscripciones) });
            if (opts.errores?.relectura) return Promise.resolve({ data: null, error: err(opts.errores.relectura) });
            if (opts.relecturaVacia) return Promise.resolve({ data: null, error: null });
            return Promise.resolve({ data: { ...opts.sus, ...visto() }, error: null });
          }
          if (tabla === 'planes_tarifa') return Promise.resolve({ data: opts.errores?.planes_tarifa ? null : opts.plan, error: err(opts.errores?.planes_tarifa) });
          if (tabla === 'studios') return Promise.resolve({ data: opts.errores?.studios ? null : {}, error: err(opts.errores?.studios) });
          return Promise.resolve({ data: null, error: null });
        },
        update(fila: Fila) {
          if (tabla === 'recibos' && 'entrega_pendiente_desde' in fila) marcas.push(fila);
          else updates[tabla]?.push(fila);
          const cadena = {
            eq() { return cadena; }, is() { return cadena; },
            then: (ok: (v: unknown) => void) => ok({ data: null, error: null }),
          };
          return cadena as never;
        },
      };
    },
  };
  return { admin: api as never, updates, rpcs, marcas, filtrosEstado, filtrosFin };
}

const BONO = { tipo: 'BONO', sesiones: 10 };
const MENSUAL = { tipo: 'MENSUAL', sesiones: null };
const params = { studioId: 'studio-1', reciboId: 'rec-1' };

/** El snapshot que quedó escrito en el recibo. */
const snapshot = (u: Record<string, Fila[]>) => u.recibos[0];

test('bono agotado: recarga Y deja constancia de que el saldo previo era 0', async () => {
  const { admin, updates, rpcs } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 0, fecha_fin: '2026-09-01', estado: 'EXPIRADA' },
    plan: BONO,
    rpcSaldo: 10, // 0 + 10: desde saldo 0 el resultado es el mismo que siempre
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(rpcs[0]?.nombre, 'renovar_bono_idempotente', 'la recarga va por la RPC idempotente');

  assert.equal(r.aplicada, true);
  assert.equal(r.tipo, 'BONO');
  assert.equal(updates.suscripciones.length, 1, 'tiene que recargar de verdad');

  const s = snapshot(updates);
  assert.equal(s.entrega_aplicada, true);
  assert.equal(s.entrega_sesiones_antes, 0);
  assert.equal(s.entrega_sesiones_despues, 10);
  // El estado previo se guarda porque la renovación lo pisa a ACTIVA sin leerlo:
  // sin esto no se podría restaurar.
  assert.equal(s.entrega_estado_antes, 'EXPIRADA');
  // La rama de bono NO toca fecha_fin: antes y después deben coincidir, o la
  // comprobación de interferencia daría un falso positivo.
  assert.equal(s.entrega_fecha_fin_antes, '2026-09-01');
  assert.equal(s.entrega_fecha_fin_despues, '2026-09-01');
});

test('I-6 · bono con saldo: AHORA sí entrega, sumando en vez de no hacer nada', async () => {
  // Antes esto devolvía `aplicada: false` sin tocar nada: el dinero cobrado y el
  // servicio sin entregar, registrado en una columna que no mira ninguna alerta.
  // El guard `sesiones_restantes !== 0` confundía "ya lo recargué" con "todavía
  // no lo había agotado".
  const { admin, updates, rpcs } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 3, fecha_fin: null, estado: 'ACTIVA' },
    plan: BONO,
    rpcSaldo: 13, // 3 + 10: no pierde las que le quedaban
  });
  const r = await aplicarRenovacionServidor(admin, params);

  assert.equal(r.aplicada, true);
  assert.equal(rpcs[0]?.args.p_sesiones, 10);
  assert.equal(updates.suscripciones.length, 1, 'tiene que entregar lo comprado');
  assert.equal(snapshot(updates).entrega_aplicada, true);
  assert.equal(snapshot(updates).entrega_sesiones_antes, 3);
  assert.equal(snapshot(updates).entrega_sesiones_despues, 13, 'suma, no reemplaza: 3 + 10');
});

test('I-6 · reintento del mismo recibo: la RPC dice null y no se pisa el snapshot bueno', async () => {
  // La idempotencia ya no la da el saldo, la da el recibo. Un segundo webhook
  // sobre el mismo recibo no entrega otra vez.
  const { admin, updates } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 13, fecha_fin: null, estado: 'ACTIVA' },
    plan: BONO,
    rpcSaldo: null, // ya había entregado
  });
  const r = await aplicarRenovacionServidor(admin, params);

  assert.equal(r.aplicada, true, 'ya estaba entregado (lo dice el recibo)');
  assert.equal(r.fallo, undefined);
  assert.equal(updates.suscripciones.length, 0, 'no debe recargar dos veces');
  assert.equal(updates.recibos.length, 0, 'ni reescribir el snapshot de la entrega buena');
});

test('bono: la RPC dice null y el recibo NO consta entregado (cuota borrada): se decide como fallo y se avisa', async () => {
  const { admin, updates, marcas } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 0, fecha_fin: null, estado: 'ACTIVA' },
    plan: BONO, rpcSaldo: null, bonoSinEntregar: true,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, false);
  assert.equal(r.fallo, true, 'no se cierra en silencio un cobro sin entrega');
  assert.equal(snapshot(updates).entrega_aplicada, false);
  assert.equal(marcas.length, 0);
});

test('mensual: el recibo ya no está cobrado al extender (devuelto a la vez): no extiende, queda pendiente', async () => {
  const { admin, updates, marcas } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'ACTIVA' },
    plan: { tipo: 'MENSUAL', sesiones: null, periodicidad_meses: 1 }, noCobrado: true,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.pendiente, true);
  assert.equal(updates.suscripciones.length, 0);
  assert.equal(marcas.length, 1, 'el conciliador la cierra al ver el recibo no cobrado');
});

test('pendiente NO es fallo: el aviso de fallo pide renovar a mano, y eso duplicaría', async () => {
  const { admin } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'ACTIVA' },
    plan: { tipo: 'MENSUAL', sesiones: null, periodicidad_meses: 1 }, errorAlExtender: 'timeout',
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.pendiente, true);
  assert.equal('fallo' in r, false);
});

test('mensual: extiende la fecha y guarda la de antes, que si no se pierde', async () => {
  const { admin, updates } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2026-01-15', estado: 'EXPIRADA' },
    plan: MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);

  assert.equal(r.aplicada, true);
  assert.equal(r.tipo, 'MENSUAL');
  const s = snapshot(updates);
  assert.equal(s.entrega_fecha_fin_antes, '2026-01-15');
  // Ancla al vencimiento, no a "ahora" (bug de auditoría corregido): el
  // resultado es determinista, no depende de cuándo corre el test.
  assert.equal(s.entrega_fecha_fin_despues, '2026-02-15');
  assert.equal(s.entrega_estado_antes, 'EXPIRADA');
});

test('⚠️ un recibo de renovación SIEMPRE suma un ciclo desde el vencimiento, esté donde esté', async () => {
  // Antes esto se llamaba "mensual ya extendido: no vuelve a extender" y
  // esperaba `aplicada: false` para una `fecha_fin` lejana — pero eso solo
  // pasaba por el bug de anclar a "ahora" (una fecha lejana siempre parecía
  // "ya cubierta" frente a un cálculo hecho desde el reloj). Con el ancla
  // correcta (vencimiento, nunca el reloj) un recibo de verdad SIEMPRE suma
  // su ciclo, esté donde esté `fecha_fin` — «ya extendida por otro motivo»
  // no es lo mismo que «esta entrega ya se aplicó», y confundir las dos cosas
  // es precisamente cobrar sin entregar. La idempotencia real (esta MISMA
  // entrega no se repite) la da el snapshot por recibo, no esta comparación
  // — ver los tests B1/B1b más abajo.
  const lejos = new Date();
  lejos.setFullYear(lejos.getFullYear() + 1);
  const finLejano = lejos.toISOString().slice(0, 10);
  const { admin, updates } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: finLejano, estado: 'ACTIVA' },
    plan: MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);

  assert.equal(r.aplicada, true);
  assert.equal(updates.suscripciones.length, 1);
  const s = snapshot(updates);
  assert.equal(s.entrega_fecha_fin_antes, finLejano);
  assert.notEqual(s.entrega_fecha_fin_despues, finLejano, 'tiene que sumar un ciclo, no quedarse igual');
});

// ── B1/B1b (revisión de D-6): idempotencia anclada al RECIBO ────────────────

test('⚠️ B1: un recibo con snapshot ya escrito NO se reescribe ni se toca la suscripción', async () => {
  // La reparación muda del webhook corre en CADA cobro con tarjeta: sin este
  // guard, el no-op MENSUAL pisaba el snapshot bueno (aplicada true→false con
  // el "antes" ya renovado) y toda devolución futura salía OMITIDA_SIN_ENTREGA.
  const { admin, updates } = fakeAdmin({
    recibo: { suscripcion_id: 'sus-1', entrega_tipo: 'MENSUAL', entrega_aplicada: true },
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2026-01-15', estado: 'ACTIVA' },
    plan: MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);

  assert.equal(r.aplicada, true, 'refleja la decisión ya tomada de ESTE recibo');
  assert.equal(r.tipo, 'MENSUAL');
  assert.equal(updates.recibos.length, 0, 'el snapshot bueno no se pisa');
  assert.equal(updates.suscripciones.length, 0, 'B1b: una reentrega tardía no re-extiende fecha_fin de regalo');
});

test('B1: con snapshot previo de no-op, tampoco se re-evalúa (aplicada=false se conserva)', async () => {
  const { admin, updates } = fakeAdmin({
    recibo: { suscripcion_id: 'sus-1', entrega_tipo: 'MENSUAL', entrega_aplicada: false },
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2026-01-15', estado: 'EXPIRADA' },
    plan: MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, false);
  assert.equal(updates.recibos.length, 0);
  assert.equal(updates.suscripciones.length, 0);
});

test('B1: un BONO con snapshot ni siquiera llama a la RPC', async () => {
  const { admin, rpcs } = fakeAdmin({
    recibo: { suscripcion_id: 'sus-1', entrega_tipo: 'BONO', entrega_aplicada: true },
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 3, fecha_fin: null, estado: 'ACTIVA' },
    plan: BONO,
    rpcSaldo: 13,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true);
  assert.equal(rpcs.length, 0, 'la RPC ya tiene su candado, pero no hace falta ni llegar a ella');
});

test('B1: un snapshot de otra familia (ALTA_WEB) también corta, sin mentir el tipo', async () => {
  const { admin, updates } = fakeAdmin({
    recibo: { suscripcion_id: 'sus-1', entrega_tipo: 'ALTA_WEB', entrega_aplicada: true },
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2026-01-15', estado: 'ACTIVA' },
    plan: MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true);
  assert.equal(r.tipo, 'NINGUNA', 'ALTA_WEB no cabe en el union: se degrada honesto, nunca se inventa');
  assert.equal(updates.recibos.length, 0);
  assert.equal(updates.suscripciones.length, 0);
});

test('recibo sin suscripción (una penalización): NINGUNA, no en blanco', async () => {
  // Distinguir "no aplicaba" de "no se llegó a mirar" es lo que evita que
  // después se proponga revertir un cobro que no entregó ningún servicio.
  const api = {
    from() {
      return {
        select() { return this; }, eq() { return this; },
        maybeSingle() { return Promise.resolve({ data: { suscripcion_id: null }, error: null }); },
        update(fila: Fila) { capturado.push(fila); return this; },
      };
    },
  };
  const capturado: Fila[] = [];
  const r = await aplicarRenovacionServidor(api as never, params);

  assert.equal(r.tipo, 'NINGUNA');
  assert.equal(r.aplicada, false);
  assert.equal(capturado[0].entrega_tipo, 'NINGUNA');
  assert.equal(capturado[0].entrega_aplicada, false);
});

// ── Venta inicial vs renovación ──────────────────────────────────────────────

test('⚠️ cobrar la PRIMERA venta de un bono NO regala otra tanda de sesiones', async () => {
  // Recepción asigna un «Bono 10» desde la ficha: `assignPlan` crea la
  // suscripción YA con sus 10 sesiones y un recibo PENDIENTE. Pulsar «Cobrar
  // online» entraba aquí, `renovar_bono_idempotente` SUMA, y la socia acababa
  // con 20 sesiones habiendo pagado una vez.
  //
  // La idempotencia de la RPC es por RECIBO, así que no lo frenaba: para ese
  // recibo era la primera entrega.
  const { admin, updates, rpcs } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 10, fecha_fin: '2026-11-05', estado: 'ACTIVA' },
    plan: BONO,
    rpcSaldo: 20, // lo que habría pasado: 10 + 10
    recibo: { suscripcion_id: 'sus-1', es_renovacion: false },
  });
  const r = await aplicarRenovacionServidor(admin, params);

  assert.equal(rpcs.length, 0, 'no puede ni llamar a la recarga');
  assert.equal(updates.suscripciones.length, 0, 'la suscripción no se toca');
  assert.equal(r.aplicada, false);
  assert.equal(r.tipo, 'NINGUNA');
});

test('una venta inicial de CLASE SUELTA tampoco duplica', async () => {
  // Mismo camino: serían dos clases por el precio de una.
  const { admin, rpcs } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 1, fecha_fin: null, estado: 'ACTIVA' },
    plan: { tipo: 'PUNTUAL', sesiones: 1 },
    rpcSaldo: 2,
    recibo: { suscripcion_id: 'sus-1', es_renovacion: false },
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(rpcs.length, 0);
  assert.equal(r.aplicada, false);
});

test('una venta inicial de MENSUAL no extiende el ciclo por cobrarse', async () => {
  const { admin, updates } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2026-10-06', estado: 'ACTIVA' },
    plan: MENSUAL,
    recibo: { suscripcion_id: 'sus-1', es_renovacion: false },
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(updates.suscripciones.length, 0);
  assert.equal(r.aplicada, false);
});

test('una renovación de verdad SIGUE recargando, aunque queden sesiones vivas', async () => {
  // Esto es lo que no se puede romper al arreglar lo de arriba: renovar por
  // adelantado con saldo > 0 es legítimo, y el guard viejo
  // (`sesiones_restantes !== 0`) se quitó en I-6 justo porque cobraba sin
  // entregar. La distinción es QUÉ ES el recibo, no cuánto saldo queda.
  const { admin, updates, rpcs } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 2, fecha_fin: '2026-10-01', estado: 'ACTIVA' },
    plan: BONO,
    rpcSaldo: 12, // 2 + 10: no pierde lo que le quedaba
    recibo: { suscripcion_id: 'sus-1', es_renovacion: true },
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(rpcs[0]?.nombre, 'renovar_bono_idempotente');
  assert.equal(r.aplicada, true);
  assert.equal(updates.suscripciones.length, 1);
});

// ── Créditos de «Renovar plan» ───────────────────────────────────────────────
// Antes solo los daba el «marcar cobrado» del panel: una renovación cobrada con
// tarjeta guardada, SEPA, Checkout o el datáfono no daba nada, con la regla
// activa y anunciada a la alumna en «Cómo ganar créditos». Ahora cada cobro de
// servidor pide sincronizarlos; QUÉ recibo los da lo decide la base
// (`sincronizar_creditos_renovacion`), porque la recompra del mismo plan
// también cuenta y eso no se ve desde este módulo.

/** Efectos de mentira: apunta qué recibos se pidió sincronizar. */
function efectosEspia(opts: { falla?: boolean } = {}) {
  const pedidos: Array<{ studioId: string; reciboId: string }> = [];
  const efectos: EfectosRenovacion = {
    seguirCreditos: async (_admin, p) => {
      pedidos.push(p);
      if (opts.falla) throw new Error('RPC caída');
    },
  };
  return { efectos, pedidos };
}

const SUS_MENSUAL = { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2026-01-15', estado: 'ACTIVA' };

test('créditos: cobrar una renovación pide sincronizarlos, con el recibo', async () => {
  const { admin } = fakeAdmin({ sus: SUS_MENSUAL, plan: MENSUAL, recibo: { suscripcion_id: 'sus-1', es_renovacion: true } });
  const { efectos, pedidos } = efectosEspia();
  const r = await aplicarRenovacionServidor(admin, params, efectos);
  assert.equal(r.aplicada, true, 'la entrega sigue igual');
  assert.deepEqual(pedidos, [{ studioId: 'studio-1', reciboId: 'rec-1' }]);
});

test('créditos: la primera venta de un plan TAMBIÉN se sincroniza — la recompra del mismo plan la decide la base', async () => {
  // Sin entrega (no es `es_renovacion`), pero puede ser la recompra de un plan
  // que ya tenía: eso solo lo sabe `recibo_es_renovacion_para_creditos`.
  const { admin, updates } = fakeAdmin({
    sus: { ...SUS_MENSUAL, fecha_fin: '2026-10-06' }, plan: MENSUAL, recibo: { suscripcion_id: 'sus-1', es_renovacion: false },
  });
  const { efectos, pedidos } = efectosEspia();
  await aplicarRenovacionServidor(admin, params, efectos);
  assert.equal(updates.suscripciones.length, 0, 'la entrega sigue sin tocar nada');
  assert.equal(pedidos.length, 1);
});

test('créditos: la llamada repetida (webhook tras el cobro síncrono) vuelve a pedirlos sin re-entregar', async () => {
  const { admin, updates } = fakeAdmin({
    sus: SUS_MENSUAL, plan: MENSUAL,
    recibo: { suscripcion_id: 'sus-1', es_renovacion: true, entrega_tipo: 'MENSUAL', entrega_aplicada: true },
  });
  const { efectos, pedidos } = efectosEspia();
  await aplicarRenovacionServidor(admin, params, efectos);
  assert.equal(pedidos.length, 1, 'es el reintento si la primera falló');
  assert.equal(updates.suscripciones.length, 0, 'no re-extiende');
});

test('créditos: una mensual con fecha_fin ya lejana también los pide, y también extiende', async () => {
  // Ver el test de arriba («un recibo de renovación SIEMPRE suma un ciclo»):
  // una `fecha_fin` lejana no es «nada que extender», es una renovación
  // legítima igual que cualquier otra.
  const lejos = new Date();
  lejos.setFullYear(lejos.getFullYear() + 1);
  const { admin, updates } = fakeAdmin({
    sus: { ...SUS_MENSUAL, fecha_fin: lejos.toISOString().slice(0, 10) }, plan: MENSUAL,
    recibo: { suscripcion_id: 'sus-1', es_renovacion: true },
  });
  const { efectos, pedidos } = efectosEspia();
  const r = await aplicarRenovacionServidor(admin, params, efectos);
  assert.equal(r.aplicada, true);
  assert.equal(updates.suscripciones.length, 1);
  assert.equal(pedidos.length, 1);
});

test('⚠️ créditos: si sincronizar falla, NO lanza — tumbaría la factura y el justificante del cobro', async () => {
  // `confirmarCobroRecibo` sella la factura y avisa a la socia DESPUÉS de esta
  // llamada: un throw aquí dejaría un cobro real sin factura ni recibo por email.
  const { admin } = fakeAdmin({ sus: SUS_MENSUAL, plan: MENSUAL, recibo: { suscripcion_id: 'sus-1', es_renovacion: true } });
  const { efectos, pedidos } = efectosEspia({ falla: true });
  const r = await aplicarRenovacionServidor(admin, params, efectos);
  assert.equal(pedidos.length, 1);
  assert.equal(r.aplicada, true, 'la renovación ya hecha se devuelve igual');
  assert.equal(r.tipo, 'MENSUAL');
});

// Los créditos cuelgan de `aplicarRenovacionServidor`: si un camino de cobro
// deja de llamarlo, deja también de dar créditos (y de entregar el ciclo). No se
// pueden importar esos módulos aquí (Stripe, Inngest, cliente admin), así que se
// comprueba sobre el código fuente.
function fuente(ruta: string): string {
  return readFileSync(new URL(ruta, import.meta.url), 'utf8');
}

test('créditos: los tres confirmadores de cobro de servidor pasan por aplicarRenovacionServidor', () => {
  // Desde el dueño único (`confirmarCobro`), la renovación es el primer efecto
  // de un cobro confirmado; los otros dos caminos entran por él.
  assert.match(fuente('./confirmar-cobro.ts'), /renovar: aplicarRenovacionServidor/, 'el dueño único renueva');
  assert.match(fuente('./stripe-cobros.ts'), /await cerrarCobroOffSession\(admin, \{/, 'tarjeta guardada / SEPA síncrono');
  assert.match(fuente('./dunning-server.ts'), /export \{ confirmarCobroExitoso \} from '\.\/confirmar-cobro\.ts'/, 'webhook y dunning');
});

// ── Cuando la entrega NO se pudo: quien cobra a mano tiene que saberlo ────────

test('bono: si la recarga falla, NO se da por entregada y queda pendiente para el conciliador', async () => {
  const { admin, updates, marcas } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 0, fecha_fin: null, estado: 'ACTIVA' },
    plan: BONO, rpcError: 'deadlock detected',
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, false);
  assert.equal(r.fallo, undefined, "pendiente, no fallo: nadie debe renovarla a mano");
  assert.equal(r.pendiente, true);
  assert.equal(updates.recibos.length, 0, 'sin snapshot: decidirlo cerraría la puerta al reintento');
  assert.equal(marcas.length, 1, 'marcada para el conciliador');
});

test('mensual: un error al extender NO se guarda como decidido: queda pendiente, sin snapshot', async () => {
  const { admin, updates, marcas } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2020-01-31', estado: 'ACTIVA' },
    plan: { tipo: 'MENSUAL', sesiones: null, periodicidad_meses: 1 }, errorAlExtender: 'connection reset',
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, false, 'no consta que se entregara');
  assert.equal(r.pendiente, true);
  assert.equal(updates.recibos.length, 0);
  assert.equal(marcas.length, 1);
});

// ── Error de la base ≠ dato que no existe (21-dic-2026) ─────────────────────
// Antes, cualquier lectura fallida se trataba como «no hay»: un error al leer la
// cuota guardaba NINGUNA para siempre en un cobro que sí debía entregar.
const SUS_ACTIVA = { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'ACTIVA' };
const PLAN_M = { tipo: 'MENSUAL', sesiones: null, periodicidad_meses: 1 };

for (const tabla of ['recibos', 'suscripciones', 'planes_tarifa', 'studios'] as const) {
  test(`error al leer ${tabla}: pendiente, sin snapshot ni extensión`, async () => {
    const { admin, updates, marcas, rpcs } = fakeAdmin({ sus: SUS_ACTIVA, plan: PLAN_M, errores: { [tabla]: 'timeout' } });
    const r = await aplicarRenovacionServidor(admin, params);
    assert.equal(r.pendiente, true);
    assert.equal(r.aplicada, false);
    assert.equal(updates.recibos.length, 0, 'no se decide sobre datos vacíos');
    assert.equal(updates.suscripciones.length, 0);
    assert.equal(rpcs.filter(x => x.nombre === 'extender_cuota_por_recibo').length, 0, 'no se calcula con datos nulos');
    assert.equal(marcas.length, 1);
  });
}

test('cuota que NO existe (sin error): se decide sin entrega, no queda pendiente', async () => {
  const { admin, updates, marcas } = fakeAdmin({ sus: null as never, plan: PLAN_M });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.pendiente, undefined);
  assert.equal(snapshot(updates).entrega_tipo, 'NINGUNA');
  assert.equal(marcas.length, 0);
});

test('error al RELEER la cuota tras un cambio: pendiente, sin recalcular con nulos', async () => {
  const { admin, updates, rpcs, marcas } = fakeAdmin({
    sus: SUS_ACTIVA, plan: PLAN_M, estadosAlEscribir: ['PAUSADA'], errores: { relectura: 'connection reset' },
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.pendiente, true);
  assert.equal(rpcs.filter(x => x.nombre === 'extender_cuota_por_recibo').length, 1, 'sin segundo intento con estado y fin nulos');
  assert.equal(updates.suscripciones.length, 0);
  assert.equal(marcas.length, 1);
});

test('la cuota se BORRA mientras se cobra: se decide (fallo, sin pendiente), no se recalcula', async () => {
  const { admin, updates, rpcs, marcas } = fakeAdmin({
    sus: SUS_ACTIVA, plan: PLAN_M, estadosAlEscribir: ['PAUSADA'], relecturaVacia: true,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.fallo, true);
  assert.equal(r.pendiente, undefined, 'reintentarlo no cambiaría nada');
  assert.equal(rpcs.filter(x => x.nombre === 'extender_cuota_por_recibo').length, 1);
  assert.equal(snapshot(updates).entrega_aplicada, false);
  assert.equal(marcas.length, 0);
});

test('otra llamada ya decidió este recibo (la RPC lo dice): no se extiende ni se reescribe', async () => {
  const { admin, updates } = fakeAdmin({ sus: SUS_ACTIVA, plan: PLAN_M, yaDecidido: true });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true, 'refleja lo que decidió la otra');
  assert.equal(updates.suscripciones.length, 0);
  assert.equal(updates.recibos.length, 0);
});

test('lo que se entrega bien no lleva `fallo`', async () => {
  const { admin } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 0, fecha_fin: null, estado: 'ACTIVA' },
    plan: BONO, rpcSaldo: 10,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true);
  assert.equal('fallo' in r, false);
});

// Regresión (16-dic-2026): con `sesiones` vacío la RPC recibía null y la renovación se cobraba sin entregar.
test('clase suelta con las sesiones vacías: renovar entrega UNA clase', async () => {
  const { admin, rpcs } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 0, fecha_fin: null, estado: 'ACTIVA' },
    plan: { tipo: 'PUNTUAL', sesiones: null },
    rpcSaldo: 1,
  });
  await aplicarRenovacionServidor(admin, params);
  assert.equal(rpcs[0]?.args.p_sesiones, 1);
});

// Regresión (21-dic-2026): crear una pausa no anula los recibos de renovación ya
// pendientes. Pagarlo durante la pausa ponía la cuota en ACTIVA con la pausa
// abierta: el cron de renovaciones volvía a facturar la cuota (además del
// mantenimiento) y al reanudar se perdían los días pausados.
const PLAN_MENSUAL = { tipo: 'MENSUAL', sesiones: null, periodicidad_meses: 1 };

test('pausa: cobrar una renovación de una cuota PAUSADA extiende el periodo y la deja PAUSADA', async () => {
  const { admin, updates, filtrosEstado } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'PAUSADA' },
    plan: PLAN_MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true, 'lo cobrado se entrega');
  assert.equal(updates.suscripciones[0].estado, 'PAUSADA', 'la pausa decide cuándo vuelve a estar activa');
  assert.ok(String(updates.suscripciones[0].fecha_fin) > '2027-01-31', 'el periodo pagado sí se suma');
  assert.equal(r.despues?.estado, 'PAUSADA', 'el snapshot dice la verdad');
  assert.deepEqual(filtrosEstado, ['PAUSADA'], 'la escritura va condicionada al estado leído');
});

test('pausa: cobrar un BONO en pausa suma las sesiones y el resultado lo da por PAUSADO, no ACTIVO', async () => {
  const { admin } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: 2, fecha_fin: null, estado: 'PAUSADA' },
    plan: BONO, rpcSaldo: 12,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true, 'lo cobrado se entrega');
  assert.equal(r.despues?.sesionesRestantes, 12);
  assert.equal(r.despues?.estado, 'PAUSADA');
});

test('pausa: si la pausa se activa entre la lectura y la escritura, no se deshace', async () => {
  const { admin, updates, filtrosEstado } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'ACTIVA' },
    plan: PLAN_MENSUAL,
    estadosAlEscribir: ['PAUSADA'],
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.deepEqual(filtrosEstado, ['ACTIVA', 'PAUSADA'], 'primer intento con lo leído; el segundo, con lo releído');
  assert.equal(updates.suscripciones.length, 1, 'una sola escritura efectiva');
  assert.equal(updates.suscripciones[0].estado, 'PAUSADA');
  assert.equal(r.aplicada, true);
});

test('pausa: si el estado no se estabiliza, no se da por entregado y se avisa', async () => {
  const { admin, updates } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'ACTIVA' },
    plan: PLAN_MENSUAL,
    estadosAlEscribir: ['PAUSADA', 'ACTIVA'],
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, false);
  assert.equal(updates.suscripciones.length, 0, 'nada a medias');
  assert.equal(updates.recibos.length, 0, 'sin snapshot: el conciliador lo reintenta');
  assert.equal(r.pendiente, true);
});

test('pausa que TERMINA mientras se cobra: el reintento recalcula y no borra los días sumados', async () => {
  // Leído: PAUSADA hasta 31/1. Al escribir, la pausa ya terminó: ACTIVA y 31 días sumados (3/3).
  const { admin, updates, filtrosEstado, filtrosFin } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'PAUSADA' },
    plan: PLAN_MENSUAL,
    estadosAlEscribir: ['ACTIVA'],
    finesAlEscribir: ['2027-03-03'],
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.deepEqual(filtrosEstado, ['PAUSADA', 'ACTIVA']);
  assert.deepEqual(filtrosFin, ['2027-01-31', '2027-03-03'], 'el segundo intento parte del vencimiento nuevo');
  assert.equal(updates.suscripciones.length, 1);
  assert.ok(String(updates.suscripciones[0].fecha_fin) > '2027-03-03', 'un ciclo más sobre lo ya sumado');
  assert.equal(updates.suscripciones[0].estado, 'ACTIVA');
  assert.equal(r.aplicada, true);
});

test('cuota CANCELADA con un recibo de renovación creado después: se reactiva, como antes', async () => {
  const { admin, updates, filtrosEstado } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'CANCELADA' },
    plan: PLAN_MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true);
  assert.equal(updates.suscripciones[0].estado, 'ACTIVA');
  assert.deepEqual(filtrosEstado, ['CANCELADA']);
});

test('cuota sin estado: la escritura filtra con IS NULL, no con = null', async () => {
  const { admin, updates, filtrosEstado } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: null },
    plan: PLAN_MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true);
  assert.deepEqual(filtrosEstado, [null]);
  assert.equal(updates.suscripciones[0].estado, 'ACTIVA');
});

test('una cuota ACTIVA sigue igual: se extiende y queda ACTIVA', async () => {
  const { admin, updates } = fakeAdmin({
    sus: { id: 'sus-1', plan_id: 'plan-1', sesiones_restantes: null, fecha_fin: '2027-01-31', estado: 'ACTIVA' },
    plan: PLAN_MENSUAL,
  });
  const r = await aplicarRenovacionServidor(admin, params);
  assert.equal(r.aplicada, true);
  assert.equal(updates.suscripciones[0].estado, 'ACTIVA');
});
