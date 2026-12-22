// Manager móvil apunta sin vender ni cobrar: la cobertura se exige DENTRO de `reservar_plaza`, con los mismos
// parámetros que manda `crearReservaMostrador` (`parametrosCoberturaMostrador`).
// Ver `supabase/tests/rls-invariantes.test.ts` para por qué esto vive aquí.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';
import { parametrosCoberturaMostrador } from '../../lib/reservas/reserva-mostrador.ts';

const admin = clienteAdminLocal();
let n = 0;
const unico = (p: string) => `${p}-${process.pid}-${Date.now()}-${n++}`;
const alta = async (tabla: string, fila: Record<string, unknown>) => {
  const { error } = await admin.from(tabla).insert(fila);
  assert.equal(error, null, error?.message);
  return fila.id as string;
};

async function montar(studioId: string, plan: { tipo: 'BONO' | 'MENSUAL'; saldo: number | null } | null) {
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
      fecha_inicio: new Date().toISOString().slice(0, 10), sesiones_restantes: plan.saldo,
    });
  }
  return { socioId, susId, clase };
}

const reservar = (studioId: string, sesionId: string, socioId: string, reservaId: string, estricto: boolean, susId: string | null) =>
  admin.rpc('reservar_plaza', {
    p_studio_id: studioId, p_sesion_id: sesionId, p_socio_id: socioId, p_reserva_id: reservaId,
    p_saltar_gate_impago: true, ...parametrosCoberturaMostrador(estricto, susId),
  });

const saldo = async (id: string) =>
  (await admin.from('suscripciones').select('sesiones_restantes').eq('id', id).single()).data?.sesiones_restantes;

async function conEstudio(cuerpo: (studioId: string) => Promise<void>) {
  const studio = await crearStudioConPropietaria(admin);
  try { await cuerpo(studio.studioId); } finally { await limpiarFixtures(admin, [studio]); }
}

test('último crédito, dos reservas a la vez: entra una sola y el saldo queda a cero', () => conEstudio(async (studioId) => {
  const { socioId, susId, clase } = await montar(studioId, { tipo: 'BONO', saldo: 1 });
  const [a, b] = [await clase(3), await clase(4)];
  const r = await Promise.all([a, b].map((s) => reservar(studioId, s, socioId, unico('res-m'), true, susId)));
  assert.equal(r.filter((x) => !x.error).length, 1);
  assert.match(r.find((x) => x.error)!.error!.message, /SIN_ENTITLEMENT/);
  assert.equal(await saldo(susId!), 0);
}));

test('bono: aunque la lectura previa no viera ninguno, se elige y se descuenta; reintentar no descuenta más', () => conEstudio(async (studioId) => {
  const { socioId, susId, clase } = await montar(studioId, { tipo: 'BONO', saldo: 2 });
  const sesion = await clase(3);
  const id = unico('res-m');
  const primera = await reservar(studioId, sesion, socioId, id, true, null);
  assert.equal(primera.error, null, primera.error?.message);
  assert.equal(await saldo(susId!), 1);
  const otra = await reservar(studioId, sesion, socioId, id, true, null);
  assert.match(otra.error!.message, /YA_RESERVADA/);
  assert.equal(await saldo(susId!), 1);
}));

test('mensual: entra sin descontar nada', () => conEstudio(async (studioId) => {
  const { socioId, clase } = await montar(studioId, { tipo: 'MENSUAL', saldo: null });
  const r = await reservar(studioId, await clase(3), socioId, unico('res-m'), true, null);
  assert.equal(r.error, null, r.error?.message);
}));

test('sin nada: el móvil no apunta; el mostrador de siempre sí', () => conEstudio(async (studioId) => {
  const { socioId, clase } = await montar(studioId, null);
  const sesion = await clase(3);
  const movil = await reservar(studioId, sesion, socioId, unico('res-m'), true, null);
  assert.match(movil.error!.message, /SIN_ENTITLEMENT/);
  const mostrador = await reservar(studioId, sesion, socioId, unico('res-p'), false, null);
  assert.equal(mostrador.error, null, mostrador.error?.message);
}));
