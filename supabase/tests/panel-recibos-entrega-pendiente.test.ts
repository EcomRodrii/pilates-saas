// La lectura de recibos del PANEL sigue funcionando con la migración 20261221150000 y
// una entrega pendiente de verdad, contra Postgres (job `calidad-rls`) y con la sesión
// de la propietaria (RLS real). Datos ficticios.
//
// La proyección se toma del código (`COLUMNAS_RECIBO_PANEL`, lib/supabase-data.ts): ese
// módulo usa el alias `@/` y no se puede importar aquí, así que se lee del fichero. Es la
// misma cadena que usan las tres lecturas del panel (arranque, finanzas y relectura tras
// un cobro).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clienteAdminLocal, crearSocia, crearStudioConPropietaria, limpiarFixtures } from '../../lib/db/rls-test-helpers.ts';

const admin = clienteAdminLocal();
const fuente = readFileSync(new URL('../../lib/supabase-data.ts', import.meta.url), 'utf8');
const COLUMNAS_RECIBO_PANEL = /const COLUMNAS_RECIBO_PANEL = '([^']+)'/.exec(fuente)?.[1] ?? '';
const columnas = COLUMNAS_RECIBO_PANEL.split(',').map(c => c.trim());

test('la proyección del panel se puede leer del código y no pide la marca de entrega pendiente', () => {
  assert.ok(columnas.length > 10, 'no se encontró COLUMNAS_RECIBO_PANEL en lib/supabase-data.ts');
  assert.ok(!columnas.includes('entrega_pendiente_desde'),
    'pedirla ataría la carga del panel al orden de despliegue (ver FilaReciboPanel)');
  // El tipo y la proyección no pueden divergir: lo que no se pide, el tipo lo excluye.
  const omit = fuente.slice(fuente.indexOf('export type FilaReciboPanel'), fuente.indexOf('export function mapSocio'));
  assert.match(omit, /'entrega_pendiente_desde'/);
});

test('la propietaria lee con la proyección del panel un recibo cobrado con la entrega pendiente', async () => {
  const studio = await crearStudioConPropietaria(admin);
  try {
    const socioId = await crearSocia(admin, studio.studioId);
    const id = `rec-panel-pendiente-${process.pid}-${Date.now()}`;
    const { error: errIns } = await admin.from('recibos').insert({
      id, studio_id: studio.studioId, socio_id: socioId, concepto: 'Renovación ficticia', importe: 69,
      estado: 'COBRADO', es_renovacion: true, fecha_vencimiento: '2027-01-31', fecha_cobro: new Date().toISOString(),
      entrega_pendiente_desde: new Date().toISOString(),
    });
    assert.ok(!errIns, errIns?.message);

    const { data, error } = await studio.comoPropietaria.from('recibos').select(COLUMNAS_RECIBO_PANEL).eq('id', id);
    assert.ok(!error, `la carga del panel falla: ${error?.message}`);
    assert.equal(data?.length, 1, 'la propietaria ve su recibo');
    const fila = data![0] as unknown as Record<string, unknown>;
    assert.deepEqual(Object.keys(fila).sort(), [...columnas].sort(), 'trae exactamente la proyección');
    assert.equal(fila.estado, 'COBRADO');

    // Y el navegador no puede tocar la marca: la decide y la limpia el servidor.
    const { error: errUpd } = await studio.comoPropietaria.from('recibos')
      .update({ entrega_pendiente_desde: null }).eq('id', id);
    assert.ok(errUpd, 'authenticated no puede escribir entrega_pendiente_desde');
  } finally {
    await limpiarFixtures(admin, [studio]);
  }
});
