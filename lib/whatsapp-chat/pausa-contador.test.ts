import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAUSA_HASTA_REANUDAR, refsDeEco } from './pausa.ts';
import { cuentaComoServicio, estadoContador, leerTope, mesFacturacion } from './contador.ts';

test('la respuesta manual del estudio nombra el chat por BSUID y por teléfono; la pausa no caduca', () => {
  assert.deepEqual(refsDeEco({ to: '34600000001', to_user_id: 'ES.abc123' }), ['bsuid:ES.abc123', 'tel:+34600000001']);
  assert.deepEqual(refsDeEco({ to_user_id: 'ES.abc123' }), ['bsuid:ES.abc123']);
  assert.deepEqual(refsDeEco({}), []);
  assert.ok(new Date(PAUSA_HASTA_REANUDAR).getUTCFullYear() === 9999);
});

test('solo gasta cupo un mensaje de servicio entregado', () => {
  const servicio = { category: 'service', type: 'free_customer_service' };
  assert.equal(cuentaComoServicio({ status: 'delivered', pricing: servicio }), true);
  assert.equal(cuentaComoServicio({ status: 'read', pricing: { category: 'service', type: 'regular' } }), true);
  assert.equal(cuentaComoServicio({ status: 'sent', pricing: servicio }), false);
  assert.equal(cuentaComoServicio({ status: 'failed', pricing: servicio }), false);
  assert.equal(cuentaComoServicio({ status: 'delivered', pricing: { category: 'utility', type: 'regular' } }), false);
  assert.equal(cuentaComoServicio({ status: 'delivered', pricing: { category: 'service', type: 'free_entry_point' } }), false);
  assert.equal(cuentaComoServicio({ status: 'delivered' }), false);
});

test('aviso a los 950 y tope configurable', () => {
  assert.deepEqual(estadoContador(949, 1000), { usados: 949, tope: 1000, avisar: false, agotado: false });
  assert.equal(estadoContador(950, 1000).avisar, true);
  assert.equal(estadoContador(1000, 1000).agotado, true);
  assert.equal(estadoContador(950, 5000).avisar, true);
  assert.equal(estadoContador(190, 200).avisar, true);
  assert.equal(estadoContador(0, 0).agotado, true);
  assert.deepEqual([leerTope(undefined), leerTope(''), leerTope('-1'), leerTope('x'), leerTope('0'), leerTope('200'), leerTope('2500')], [995, 995, 995, 995, 0, 200, 995]);
});

test('el mes se corta en la zona de facturación, no en UTC', () => {
  assert.equal(mesFacturacion(new Date('2027-01-31T23:30:00Z')), '2027-02');
  assert.equal(mesFacturacion(new Date('2027-01-31T22:30:00Z')), '2027-01');
});

test('la puerta calla ante cualquier duda: pausado, cupo gastado o lectura fallida', async () => {
  const { puedeContestar } = await import('./pausa-servidor.ts');
  const admin = (porTabla: Record<string, unknown>) => ({
    from(tabla: string) {
      const q: unknown = new Proxy({}, {
        get: (_, k: string) => (k === 'then'
          ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null, ...(porTabla[tabla] as object) }).then(ok)
          : () => q),
      });
      return q;
    },
  }) as never;
  const puede = (t: Record<string, unknown>, tope = 1000) => puedeContestar(admin(t), 'e', ['tel:+34600000001'], '1', tope);
  assert.equal(await puede({}), true);
  assert.equal(await puede({ whatsapp_conversaciones: { data: [{ grupo: 'g', humano_hasta: '9999' }] } }), false);
  assert.equal(await puede({ whatsapp_servicio_entregados: { count: 1000 } }), false);
  assert.equal(await puede({ whatsapp_servicio_entregados: { error: { message: 'x' }, count: null } }), false);
  assert.equal(await puede({ whatsapp_conversaciones: { error: { message: 'x' } } }), false);
});

test('al llegar al tope se despide una vez con el enlace, solo mientras quede cupo de Meta', async () => {
  const { puedeContestar } = await import('./pausa-servidor.ts');
  const despedidas = async (usados: number, tope: number) => {
    let n = 0;
    const admin = {
      from(tabla: string) {
        const q: unknown = new Proxy({}, {
          get: (_, k: string) => (k === 'then'
            ? (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], count: tabla === 'whatsapp_servicio_entregados' ? usados : 0, error: null }).then(ok)
            : () => q),
        });
        return q;
      },
    } as never;
    await puedeContestar(admin, 'e', ['tel:+34600000001'], '1', tope, async () => { n++; });
    return n;
  };
  assert.equal(await despedidas(994, 995), 0);
  assert.equal(await despedidas(995, 995), 1);
  assert.equal(await despedidas(1000, 995), 0);
  assert.equal(await despedidas(0, 0), 0);
});

test('reservar por WhatsApp va con Estudio y Cadena, no con Founding ni con el gratis', async () => {
  const { tieneFeature } = await import('../billing/entitlements.ts');
  const tiene = (plan: string, subscriptionStatus = 'active') => tieneFeature({ plan, subscriptionStatus }, 'chatWhatsapp');
  assert.deepEqual([tiene('BASE'), tiene('ESTUDIO'), tiene('CADENA'), tiene('BASE', 'gratis'), tiene('ESTUDIO', 'canceled')], [false, true, true, false, false]);
});
