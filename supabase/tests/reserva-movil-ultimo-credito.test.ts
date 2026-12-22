// Manager móvil apunta sin vender ni cobrar: llama a `reservar_plaza_con_cobertura`, que solo confirma con el pago
// comprobado (crédito descontado, recuperación usada o cuota vigente).
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué esto vive aquí.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
let n = 0;
const unico = (p: string) => `${p}-${process.pid}-${Date.now()}-${n++}`;
const alta = async (tabla: string, fila: Record<string, unknown>) => {
  const { error } = await admin.from(tabla).insert(fila);
  assert.equal(error, null, error?.message);
  return fila.id as string;
};

async function montar(studioId: string, plan: { tipo: 'BONO' | 'MENSUAL'; saldo: number | null; fin?: string } | null) {
  const socioId = await crearSocia(admin, studioId);
  const tipo = await alta('tipos_clase', { id: unico('tipo'), studio_id: studioId, nombre: 'Reformer' });
  const clase = (dias: number) => {
    const inicio = Date.now() + dias * 86_400_000;
    return alta('sesiones', {
      id: unico('ses'), studio_id: studioId, tipo_clase_id: tipo, aforo_maximo: 5,
      inicio: new Date(inicio).toISOString(), fin: new Date(inicio + 3_000_000).toISOString(),
    });
  };
  let susId: string | null = null;
  if (plan) {
    const planId = await alta('planes_tarifa', { id: unico('plan'), studio_id: studioId, nombre: plan.tipo, precio: 10, tipo: plan.tipo, sesiones: plan.saldo });
    susId = await alta('suscripciones', {
      id: unico('sus'), studio_id: studioId, socio_id: socioId, plan_id: planId, estado: 'ACTIVA',
      fecha_inicio: diaMadrid(-30), sesiones_restantes: plan.saldo, fecha_fin: plan.fin ?? null,
    });
  }
  return { socioId, susId, clase };
}

const conCobertura = (studioId: string, sesionId: string, socioId: string, reservaId: string) =>
  admin.rpc('reservar_plaza_con_cobertura', {
    p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_reserva_id: reservaId,
  });

/** El día de Madrid de hoy más `dias`: a las 00:30 de Madrid ya no es el mismo que en UTC. */
const diaMadrid = (dias: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(Date.now() + dias * 86_400_000));

const saldo = async (id: string) =>
  (await admin.from('suscripciones').select('sesiones_restantes').eq('id', id).single()).data?.sesiones_restantes;

async function conEstudio(cuerpo: (studioId: string) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try { await cuerpo(studio.studioId); } finally { await limpiarFixtures(admin, [studio]); }
}

test('último crédito, dos reservas a la vez: entra una sola y el saldo queda a cero', () => conEstudio(async (studioId) => {
  const { socioId, susId, clase } = await montar(studioId, { tipo: 'BONO', saldo: 1 });
  const [a, b] = [await clase(3), await clase(4)];
  const r = await Promise.all([a, b].map((s) => conCobertura(studioId, s, socioId, unico('res-m'))));
  assert.equal(r.filter((x) => !x.error).length, 1);
  assert.match(r.find((x) => x.error)!.error!.message, /SIN_ENTITLEMENT/);
  assert.equal(await saldo(susId!), 0);
}));

test('bono: se elige y se descuenta una vez; reintentar no descuenta más', () => conEstudio(async (studioId) => {
  const { socioId, susId, clase } = await montar(studioId, { tipo: 'BONO', saldo: 2 });
  const sesion = await clase(3);
  const id = unico('res-m');
  const primera = await conCobertura(studioId, sesion, socioId, id);
  assert.equal(primera.error, null, primera.error?.message);
  assert.equal(await saldo(susId!), 1);
  const otra = await conCobertura(studioId, sesion, socioId, id);
  assert.match(otra.error!.message, /YA_RESERVADA/);
  assert.equal(await saldo(susId!), 1);
}));

test('cuota y bono cuentan hasta el último día de Madrid, ni uno más', () => conEstudio(async (studioId) => {
  for (const tipo of ['MENSUAL', 'BONO'] as const) {
    for (const [dias, entra] of [[0, true], [-1, false]] as const) {
      const { socioId, susId, clase } = await montar(studioId, { tipo, saldo: tipo === 'BONO' ? 1 : null, fin: diaMadrid(dias) });
      const r = await conCobertura(studioId, await clase(3), socioId, unico('res-m'));
      if (entra) assert.equal(r.error, null, `${tipo} hoy: ${r.error?.message}`);
      else {
        assert.match(r.error!.message, /SIN_ENTITLEMENT/);
        if (tipo === 'BONO') assert.equal(await saldo(susId!), 1);
      }
    }
  }
}));

test('sin nada: el móvil no apunta ni deja reserva; el mostrador de siempre sí', () => conEstudio(async (studioId) => {
  const { socioId, clase } = await montar(studioId, null);
  const sesion = await clase(3);
  const movil = await conCobertura(studioId, sesion, socioId, unico('res-m'));
  assert.match(movil.error!.message, /SIN_ENTITLEMENT/);
  const { count } = await admin.from('reservas').select('id', { count: 'exact', head: true }).eq('sesion_id', sesion);
  assert.equal(count, 0);
  const mostrador = await admin.rpc('reservar_plaza', {
    p_studio_id: studioId, p_sesion_id: sesion, p_socio_id: socioId, p_reserva_id: unico('res-p'),
    p_saltar_gate_impago: true, p_exigir_entitlement: false, p_suscripcion_id: null,
  });
  assert.equal(mostrador.error, null, mostrador.error?.message);
}));
